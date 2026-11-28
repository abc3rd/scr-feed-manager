import { orderTag } from '@/lib/orderTag';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { Loader2, ArrowLeft, Truck } from 'lucide-react';
import { orderDate, money } from '@/components/ConfirmAction';

export default function FulfillmentDetail() {
  const { ticketId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [verified, setVerified] = useState({});
  const queryClient = useQueryClient();

  const ticketQuery = useQuery({
    queryKey: ['pick-ticket', ticketId],
    queryFn: () => base44.entities.PickTicket.get(ticketId),
    enabled: !!ticketId,
  });
  const ticket = ticketQuery.data;

  const orderQuery = useQuery({
    queryKey: ['order', ticket?.order_id],
    queryFn: () => base44.entities.Order.get(ticket.order_id),
    enabled: !!ticket?.order_id,
  });
  const order = orderQuery.data;

  // Optimistic completion: update the open-ticket list and this ticket's
  // cached status immediately, roll back on error, and keep the existing
  // success toast + navigation. The server stays the source of truth
  // (onSettled re-syncs the queue).
  const completeMutation = useMutation({
    mutationFn: async (vars) => {
      const res = await base44.functions.invoke('complete-pick-ticket', vars);
      return res.data;
    },
    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: ['pick-tickets'] });
      const prevList = queryClient.getQueryData(['pick-tickets', 'open']);
      queryClient.setQueryData(['pick-tickets', 'open'], (old) =>
        (old || []).filter((t) => t.id !== vars.ticket_id)
      );
      const prevDetail = queryClient.getQueryData(['pick-ticket', ticketId]);
      queryClient.setQueryData(['pick-ticket', ticketId], (old) =>
        old ? { ...old, status: 'done' } : old
      );
      return { prevList, prevDetail };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prevList) queryClient.setQueryData(['pick-tickets', 'open'], ctx.prevList);
      if (ctx?.prevDetail) queryClient.setQueryData(['pick-ticket', ticketId], ctx.prevDetail);
      toast({
        title: 'Completion failed',
        description: err.response?.data?.error || err.message,
        variant: 'destructive',
      });
    },
    onSuccess: (data) => {
      const c = data.charge;
      if (c && (c.status === 'captured' || c.status === 'already_captured')) {
        toast({ title: 'Handed over and charged', description: `Card charged ${money(c.captured_amount)}.` });
      } else if (c && c.status === 'dry_run') {
        toast({ title: 'Handed over', description: 'Charging is switched off, so the card was not charged.' });
      } else if (c) {
        toast({
          title: 'Handed over, card NOT charged',
          description: c.error || c.reason || 'The charge did not go through. It is listed at the top of the Pick screen.',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Handed over',
          description: data.order_status === 'completed'
            ? 'Order picked up or loaded.'
            : `Order ${data.order_status}. ${data.open_tickets_remaining} ticket(s) remaining.`,
        });
      }
      navigate('/fulfillment');
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['pick-tickets'] });
    },
  });
  const submitting = completeMutation.isPending;

  useEffect(() => {
    if (ticket) {
      const v = {};
      (ticket.pick_items || []).forEach(item => {
        v[item.product_id] = Number(item.verified_quantity || 0);
      });
      setVerified(v);
    }
  }, [ticket?.id]);

  if (ticketQuery.isLoading) {
    return <div className="text-center py-20 text-muted-foreground">Loading ticket…</div>;
  }
  if (!ticket) {
    return (
      <div className="text-center py-20 space-y-4">
        <p className="text-muted-foreground">Ticket not found.</p>
        <Button onClick={() => navigate('/fulfillment')}>Back to queue</Button>
      </div>
    );
  }

  const handleComplete = () => {
    const verifiedItems = (ticket.pick_items || []).map(item => {
      const qty = Number(verified[item.product_id] || 0);
      const lineStatus = qty >= Number(item.requested_quantity) ? 'verified' : 'short';
      return { product_id: item.product_id, verified_quantity: qty, line_status: lineStatus };
    });
    completeMutation.mutate({ ticket_id: ticket.id, verified_items: verifiedItems });
  };

  const items = ticket.pick_items || [];

  return (
    <div className="space-y-4">
      <button onClick={() => navigate('/fulfillment')} className="inline-flex items-center gap-1 min-h-11 px-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to tickets
      </button>

      <div>
        <h1 className="font-heading font-bold text-xl">{ticket.ticket_number}</h1>
        {order && (
          <p className="text-sm">
            {orderTag(order)}{order.customer_number ? ` · ${order.customer_number}` : ''} · Ordered {orderDate(order)}
            {order.shopify_order_name ? ` · ${order.shopify_order_name}` : ''} · {money(order.total)}
          </p>
        )}
        {order && (
          <button type="button" className="text-sm underline min-h-11" onClick={async () => {
            const { data } = await base44.functions.invoke('order-receipt', { order_id: order.id });
            if (data?.receipt_path) window.open(data.receipt_path, '_blank');
          }}>Open receipt to print</button>
        )}
        <p className="text-sm text-muted-foreground">
          Enter what the customer picks up or what goes on the truck. Their card is charged only for what leaves the yard.
        </p>
      </div>

      <Card className="p-4">
        <div className="divide-y">
          {items.map(item => {
            const qty = Number(verified[item.product_id] || 0);
            const short = qty < Number(item.requested_quantity);
            return (
              <div key={item.product_id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex-1">
                  <p className="font-medium text-sm">{item.name}</p>
                  <p className="text-sm text-muted-foreground">
                    Requested: {item.requested_quantity} {item.unit_of_measure}
                  </p>
                  {qty > 0 && short && (
                    <p className="text-sm text-amber-600 dark:text-amber-400">
                      Short by {item.requested_quantity - qty}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min="0"
                    max={item.requested_quantity}
                    value={qty}
                    aria-label="Verified quantity"
                    onChange={e => setVerified(v => ({ ...v, [item.product_id]: Number(e.target.value) }))}
                    className="w-20 text-right"
                  />
                  <span className="text-sm text-muted-foreground w-12">{item.unit_of_measure}</span>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Button className="w-full" size="lg" onClick={handleComplete} disabled={submitting}>
        {submitting ? (
          <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving…</>
        ) : (
          <><Truck className="h-4 w-4 mr-2" /> Picked up / Loaded</>
        )}
      </Button>
    </div>
  );
}