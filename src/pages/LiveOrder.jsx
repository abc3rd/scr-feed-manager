import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { Truck, AlertTriangle, MapPin, Loader2, MessageSquare, CheckCircle2, Hand, Undo2, Navigation } from 'lucide-react';
import { orderTag } from '@/lib/orderTag';
import { money } from '@/components/ConfirmAction';
import { useLiveOrders, buzz, DELIVERY_LABELS, PROBLEM_LABELS, deliveryState } from '@/lib/liveOrders';
import { STORE_NAMES } from '@/components/StorePicker';

// One order, shared live by cashier, yard and driver. Every button writes one
// history entry (who, when, what); nobody emails anybody.

const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function LiveOrder() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const me = user?.email || user?.id;
  const [panel, setPanel] = useState(null);
  const [text, setText] = useState('');
  const [fromLoc, setFromLoc] = useState('');
  const [eta, setEta] = useState('');
  const [problem, setProblem] = useState('customer_not_home');
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: ['order-board', id],
    queryFn: async () => (await base44.functions.invoke('order-board', { action: 'get', order_id: id })).data,
  });
  useLiveOrders(() => q.refetch(), {
    orderId: id, me,
    onPing: (ev) => { buzz(); toast({ title: 'This drop-off changed', description: ev.message || '' }); },
  });

  const act = async (kind, extra = {}) => {
    setBusy(true);
    try {
      await base44.functions.invoke('order-board', { action: 'act', order_id: id, kind, ...extra });
      setPanel(null); setText(''); setEta(''); setFromLoc('');
      q.refetch();
    } catch (err) {
      toast({ title: 'Not saved', description: err.response?.data?.error || err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  if (q.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (q.isError) return <p className="text-center py-16 text-muted-foreground">Order not found.</p>;
  const { order, timeline, actions } = q.data;
  const can = (k) => actions.includes(k);
  const d = deliveryState(order);
  const staff = actions.some((a) => a !== 'change_request');

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-heading font-bold text-xl">{orderTag(order)}</h2>
        <p className="text-sm text-muted-foreground">{order.order_number} · {money(order.total)} · {order.fulfillment_type === 'delivery' ? 'Delivery' : 'Pickup'}</p>
      </div>

      {order.alert && (
        <Card className="p-3 border-destructive space-y-2">
          <p className="text-sm font-medium text-destructive flex items-center gap-1"><AlertTriangle className="h-4 w-4" />{PROBLEM_LABELS[order.alert.kind] || 'Problem'}</p>
          <p className="text-sm">{order.alert.message}</p>
          <p className="text-sm text-muted-foreground">{order.alert.by} · {when(order.alert.at)}</p>
          {can('resolve_problem') && (panel === 'resolve' ? (
            <div className="space-y-2">
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="What was done (optional)" className="h-11" />
              <Button className="w-full h-11" disabled={busy} onClick={() => act('resolve_problem', { message: text })}>Mark sorted</Button>
            </div>
          ) : <Button variant="outline" className="w-full h-11" onClick={() => setPanel('resolve')}>It's sorted</Button>)}
        </Card>
      )}

      {d && staff && (
        <Card className="p-3 space-y-2">
          <p className="text-sm font-medium flex items-center gap-1"><Truck className="h-4 w-4" />{DELIVERY_LABELS[d]}</p>
          {order.delivery_address && <p className="text-sm flex gap-1"><MapPin className="h-4 w-4 shrink-0 mt-0.5" />{order.delivery_address}</p>}
          {order.delivery_claim && (
            <p className="text-sm text-muted-foreground">
              {order.delivery_claim.by_name || order.delivery_claim.by}
              {order.delivery_claim.from_location ? ` from ${STORE_NAMES[order.delivery_claim.from_location]}` : ''}
              {order.delivery_claim.eta ? `, about ${when(order.delivery_claim.eta)}` : ''}
              {order.delivery_claim.note ? `: ${order.delivery_claim.note}` : ''}
            </p>
          )}

          {panel === 'claim' ? (
            <div className="space-y-2">
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Note, e.g. going by Arcadia anyway" className="h-11" />
              <div className="grid grid-cols-2 gap-2">
                <select value={fromLoc} onChange={(e) => setFromLoc(e.target.value)} className="h-11 rounded-md border bg-background px-2 text-sm" aria-label="Leaving from">
                  <option value="">Leaving from…</option>
                  {Object.entries(STORE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <Input type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} className="h-11" aria-label="Drop-off time" />
              </div>
              <Button className="w-full h-11" disabled={busy} onClick={() => act('claim_dropoff', { message: text, from_location: fromLoc || null, eta: eta ? new Date(eta).toISOString() : null })}>
                I'll take it
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {can('claim_dropoff') && <Button variant={order.delivery_claim ? 'outline' : 'default'} className="h-11" onClick={() => setPanel('claim')}><Hand className="h-4 w-4 mr-1" />{order.delivery_claim ? 'Take over' : "I'm headed that way"}</Button>}
              {can('out_for_delivery') && d !== 'out_for_delivery' && <Button variant="outline" className="h-11" disabled={busy} onClick={() => act('out_for_delivery')}><Navigation className="h-4 w-4 mr-1" />On my way</Button>}
              {can('delivered') && <Button className="h-11" disabled={busy} onClick={() => act('delivered')}><CheckCircle2 className="h-4 w-4 mr-1" />Delivered</Button>}
              {can('release_claim') && <Button variant="ghost" className="h-11" disabled={busy} onClick={() => act('release_claim')}><Undo2 className="h-4 w-4 mr-1" />Let it go</Button>}
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-2 gap-2">
        {can('note') && <Button variant="outline" className="h-11" onClick={() => setPanel(panel === 'note' ? null : 'note')}><MessageSquare className="h-4 w-4 mr-1" />Add note</Button>}
        {can('report_problem') && <Button variant="outline" className="h-11 text-destructive" onClick={() => setPanel(panel === 'problem' ? null : 'problem')}><AlertTriangle className="h-4 w-4 mr-1" />Problem</Button>}
        {!staff && can('change_request') && <Button variant="outline" className="h-11 col-span-2" onClick={() => setPanel('change')}>Ask for a change</Button>}
      </div>
      {(panel === 'note' || panel === 'change') && (
        <div className="space-y-2">
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={panel === 'note' ? 'Note everyone on this order will see' : "e.g. I won't be home, leave it by the gate"} />
          <Button className="w-full h-11" disabled={busy || !text.trim()} onClick={() => act(panel === 'note' ? 'note' : 'change_request', { message: text })}>Save</Button>
        </div>
      )}
      {panel === 'problem' && (
        <div className="space-y-2">
          <select value={problem} onChange={(e) => setProblem(e.target.value)} className="h-11 w-full rounded-md border bg-background px-2 text-sm" aria-label="What went wrong">
            {Object.entries(PROBLEM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="What happened" />
          <Button variant="destructive" className="w-full h-11" disabled={busy} onClick={() => act('report_problem', { problem, message: text })}>Tell the driver</Button>
        </div>
      )}

      <div className="space-y-1">
        <p className="text-sm font-medium">History</p>
        <Card className="divide-y">
          {timeline.map((e, i) => (
            <div key={`${e.at}-${i}`} className="p-3">
              <p className="text-sm">{e.text}</p>
              <p className="text-sm text-muted-foreground">{when(e.at)}{e.by && e.by !== 'system' && e.by !== 'customer' ? ` · ${e.by_name || e.by}` : ''}</p>
            </div>
          ))}
        </Card>
      </div>
      {staff && <Link to={`/orders/${order.id}`} className="text-sm text-primary hover:underline">Order details</Link>}
    </div>
  );
}
