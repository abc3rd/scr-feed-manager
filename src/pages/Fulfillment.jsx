import { orderTag } from '@/lib/orderTag';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { ClipboardCheck, Check, MapPin, User, CalendarClock, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import PullToRefresh from '@/components/PullToRefresh';
import ConfirmAction, { orderDate, money } from '@/components/ConfirmAction';
import { LOCATION_LABELS, ticketMatchesLocation, seesAllLocations } from '@/lib/roles';

export default function Fulfillment() {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isStaff = user && (user.role === 'admin' || user.role === 'staff' || user.role === 'owner');

  const ticketsQuery = useQuery({
    queryKey: ['pick-tickets', 'open'],
    queryFn: async () => {
      const all = await base44.entities.PickTicket.filter({}, '-created_date', 100);
      return all
        .filter(t => t.status === 'open' || t.status === 'in_progress')
        .filter(t => ticketMatchesLocation(t, user));
    },
    enabled: !!isStaff,
  });

  // Orders behind the tickets: customer name, order date, and orders that were
  // handed over but whose card was not charged.
  const ordersQuery = useQuery({
    queryKey: ['orders', 'for-fulfillment'],
    queryFn: () => base44.entities.Order.filter({}, '-created_date', 200),
    enabled: !!isStaff,
  });
  const orderById = new Map((ordersQuery.data || []).map(o => [o.id, o]));
  const notCharged = (ordersQuery.data || []).filter(o =>
    o.status === 'completed' && o.payment_status !== 'paid' && (o.checkout_channel === 'shopify' || o.shopify_order_id));

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['pick-tickets'] });
    queryClient.invalidateQueries({ queryKey: ['orders'] });
  };

  const cancelMutation = useMutation({
    mutationFn: async (orderId) => (await base44.functions.invoke('cancel-order', { order_id: orderId, confirm: true })).data,
    onSuccess: (data) => { toast({ title: 'Order cancelled', description: data.note }); refresh(); },
    onError: (err) => toast({ title: 'Not cancelled', description: err.response?.data?.error || err.message, variant: 'destructive' }),
  });

  const chargeMutation = useMutation({
    mutationFn: async (orderId) => (await base44.functions.invoke('capture-loaded-order', { order_id: orderId, retry: true })).data,
    onSuccess: (data) => {
      if (data.status === 'captured' || data.status === 'already_captured') {
        toast({ title: 'Card charged', description: `${money(data.captured_amount)} charged.` });
      } else {
        toast({ title: 'Card NOT charged', description: data.error || data.reason || data.status, variant: 'destructive' });
      }
      refresh();
    },
    onError: (err) => toast({ title: 'Card NOT charged', description: err.response?.data?.error || err.message, variant: 'destructive' }),
  });

  const tickets = ticketsQuery.data || [];
  const loading = ticketsQuery.isLoading;

  if (!isAuthenticated) {
    return <div className="text-center py-20 text-muted-foreground">Sign in to access the fulfillment dashboard.</div>;
  }
  if (!isStaff) {
    return <div className="text-center py-20 text-muted-foreground">Staff access required.</div>;
  }
  if (loading) {
    return <div className="text-center py-20 text-muted-foreground">Loading tickets…</div>;
  }

  return (
    <PullToRefresh onRefresh={() => { ticketsQuery.refetch(); ordersQuery.refetch(); }}>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5" />
          <h2 className="font-heading font-bold text-xl">Fulfillment Queue</h2>
        </div>
        {user?.location && (
          <p className="text-sm text-muted-foreground flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" />
            {seesAllLocations(user)
              ? 'All locations'
              : `Showing ${LOCATION_LABELS[user.location] || user.location}`}
          </p>
        )}

        {notCharged.length > 0 && (
          <Card className="p-4 border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 space-y-3">
            <p className="font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> Handed over, card not charged
            </p>
            {notCharged.map(o => (
              <div key={o.id} className="flex items-center justify-between gap-3">
                <div className="text-sm">
                  <p className="font-medium">{o.shopify_order_name || o.order_number} · {money(o.total)}</p>
                  <p className="text-muted-foreground">{o.customer_name || 'No name'} · {orderDate(o)}</p>
                </div>
                <ConfirmAction
                  label={`Charge ${money(o.total)}`}
                  variant="default"
                  busy={chargeMutation.isPending && chargeMutation.variables === o.id}
                  title={`Charge ${o.customer_name || 'this customer'}'s card now?`}
                  description={`This charges the card held for ${o.shopify_order_name || o.order_number} for what was picked up or loaded (up to ${money(o.total)} plus any tax). It can only be undone with a refund in Shopify.`}
                  confirmLabel="Charge card"
                  onConfirm={() => chargeMutation.mutate(o.id)}
                />
              </div>
            ))}
          </Card>
        )}

        {tickets.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <Check className="h-10 w-10 mx-auto mb-2 text-green-500" />
            No open pick tickets. All caught up!
          </div>
        ) : (
          <div className="space-y-2">
            {tickets.map(ticket => {
              const order = orderById.get(ticket.order_id);
              return (
                <Card
                  key={ticket.id}
                  className="p-4 cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => navigate(`/fulfillment/${ticket.id}`)}
                >
                  <div className="flex justify-between items-start gap-3">
                    <div className="min-w-0">
                      <p className="font-medium">{ticket.ticket_number}</p>
                      <p className="text-sm flex items-center gap-1">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        {order ? orderTag(order) : 'No name on order'}
                      </p>
                      {order && (
                        <p className="text-sm text-muted-foreground flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          Ordered {orderDate(order)}{order.total ? ` · ${money(order.total)}` : ''}
                        </p>
                      )}
                      <p className="text-sm text-muted-foreground">
                        {ticket.pick_items?.length || 0} item(s) to verify
                      </p>
                      {ticket.location && (
                        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {LOCATION_LABELS[ticket.location] || ticket.location}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <span className={cn(
                        'text-sm px-2 py-0.5 rounded-full font-medium',
                        ticket.status === 'in_progress'
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      )}>
                        {ticket.status === 'in_progress' ? 'In Progress' : 'Open'}
                      </span>
                      {order && (
                        <ConfirmAction
                          label="Cancel"
                          busy={cancelMutation.isPending && cancelMutation.variables === order.id}
                          title={`Cancel ${order.shopify_order_name || order.order_number || ticket.ticket_number}?`}
                          description={order.shopify_order_id
                            ? `This cancels the order for ${order.customer_name || 'this customer'} in Shopify too. The hold on their card is released and nothing is charged. Shopify does not email them, so let them know. This can't be undone.`
                            : `This cancels the order and its pick ticket in the feed app. Nothing in Shopify is touched. This can't be undone.`}
                          confirmLabel="Cancel order"
                          onConfirm={() => cancelMutation.mutate(order.id)}
                        />
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </PullToRefresh>
  );
}
