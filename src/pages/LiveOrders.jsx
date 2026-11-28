import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { Radio, Truck, AlertTriangle, Store, Loader2 } from 'lucide-react';
import { orderTag } from '@/lib/orderTag';
import { money } from '@/components/ConfirmAction';
import { useLiveOrders, buzz, DELIVERY_LABELS, PROBLEM_LABELS, deliveryState } from '@/lib/liveOrders';
import { cn } from '@/lib/utils';

// The shared live order board: every open order, the same for cashier, yard and
// driver, updating as anyone makes a change.

const FILTERS = { all: 'All', delivery: 'Deliveries', problems: 'Problems', mine: 'Mine' };

export default function LiveOrders() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [filter, setFilter] = useState('all');
  const me = user?.email || user?.id;

  const q = useQuery({
    queryKey: ['order-board'],
    queryFn: async () => (await base44.functions.invoke('order-board', { action: 'list' })).data.orders,
    refetchInterval: 60000,
  });
  useLiveOrders(() => q.refetch(), {
    me,
    onPing: (ev) => { buzz(); toast({ title: 'Your drop-off changed', description: ev.message || 'Open the order to see what changed.' }); },
  });

  const orders = (q.data || []).filter((o) => {
    if (filter === 'delivery') return o.fulfillment_type === 'delivery';
    if (filter === 'problems') return !!o.alert;
    if (filter === 'mine') return o.delivery_claim?.by === me;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Radio className="h-5 w-5 text-green-600" aria-hidden />
        <h2 className="font-heading font-bold text-xl">Live orders</h2>
      </div>
      <div className="grid grid-cols-4 gap-1" role="tablist" aria-label="Filter orders">
        {Object.entries(FILTERS).map(([k, v]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
            className={cn('h-10 rounded-md border text-sm', filter === k ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}>{v}</button>
        ))}
      </div>

      {q.isLoading && <div className="flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}
      {q.isError && <p className="text-sm text-destructive">Could not load orders. Pull down to try again.</p>}
      {!q.isLoading && orders.length === 0 && <p className="text-sm text-muted-foreground text-center py-8">Nothing here right now.</p>}

      <div className="space-y-2">
        {orders.map((o) => {
          const d = deliveryState(o);
          return (
            <Link key={o.id} to={`/live/${o.id}`}>
              <Card className={cn('p-3 space-y-1 hover:bg-accent', o.alert && 'border-destructive')}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium truncate">{orderTag(o)}</p>
                  <span className="text-sm tabular-nums">{money(o.total)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  {d ? <span className="flex items-center gap-1"><Truck className="h-4 w-4" />{DELIVERY_LABELS[d]}</span>
                    : <span className="flex items-center gap-1"><Store className="h-4 w-4" />Pickup</span>}
                  {o.delivery_claim && <span>{o.delivery_claim.by_name || o.delivery_claim.by}</span>}
                  <span>{o.status === 'completed' ? (d ? 'Loaded' : 'Picked up') : o.status.replace(/_/g, ' ')}</span>
                </div>
                {o.alert && (
                  <p className="text-sm text-destructive flex items-center gap-1">
                    <AlertTriangle className="h-4 w-4" />{PROBLEM_LABELS[o.alert.kind] || 'Problem'}: {o.alert.message}
                  </p>
                )}
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
