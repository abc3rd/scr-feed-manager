import React from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, AlertCircle, Printer, ShoppingCart } from 'lucide-react';
import { lastFour } from '@/lib/orderTag';
import OmegaUiCard from '@/components/OmegaUiCard';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const STEP_LABEL = { ordered: 'Ordered', picked_up: 'Picked up', delivered: 'Loaded for delivery', charged: 'Card charged' };

// Receipt: the cloud copy of an Order. Each line carries its Product QR, so the
// Customer can scan it later ("I don't know the name, but scan this") to
// reorder that exact product or share it with a friend.
export default function Receipt() {
  const { token } = useParams();
  const { data: r, isLoading, error } = useQuery({
    queryKey: ['receipt', token],
    queryFn: async () => (await base44.functions.invoke('order-receipt', { token })).data,
    retry: false,
  });

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>;
  }
  if (error || !r) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 px-6 text-center">
        <AlertCircle className="h-10 w-10 text-destructive" />
        <p className="font-medium">This receipt link isn't valid.</p>
      </div>
    );
  }

  const when = r.ordered_at ? new Date(r.ordered_at).toLocaleString() : '';
  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4 print:py-0 print:text-black print:bg-white">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">Sweet Cypress Ranch · Receipt</p>
        <h1 className="font-heading font-bold text-2xl">Order {r.shopify_order_name || r.order_number}</h1>
        <p className="text-sm">{r.customer_name || 'Customer'}{r.customer_number ? ` · Customer ${r.customer_number}` : ''}</p>
        <p className="text-sm text-muted-foreground">
          {when}{r.order_number ? ` · Ref ${r.order_number}` : ''} · {r.fulfillment_type === 'delivery' ? 'Delivery' : 'Pickup'} · {r.payment_status === 'paid' ? 'Paid' : 'Not charged yet'}
        </p>
      </header>

      {r.staff && (
        <Card className="p-3 text-sm space-y-1 border-dashed">
          <p className="font-medium">Yard copy · {r.staff.ticket_numbers.join(', ') || 'no ticket'}</p>
          {r.fulfillment_type === 'delivery' && <p>Deliver to: {r.staff.delivery_address || 'address not on the order'}</p>}
          <p className="text-muted-foreground print:hidden">Only staff see this box. Customers see the receipt without it.</p>
        </Card>
      )}

      {r.timeline?.length > 0 && (
        <ol className="text-sm space-y-0.5">
          {r.timeline.map((t) => (
            <li key={t.step}><span className="font-medium">{STEP_LABEL[t.step] || t.step}:</span> {new Date(t.at).toLocaleString()}</li>
          ))}
        </ol>
      )}

      <p className="text-sm">Scan any code below to order that item again, or share it with a friend.</p>

      <div className="space-y-3">
        {r.lines.map((l, i) => (
          <Card key={i} className="p-3 flex gap-3 items-center break-inside-avoid">
            {l.qr_image ? (
              <a href={l.scan_url} aria-label={`Reorder ${l.name}`} className="shrink-0">
                <img src={l.qr_image} alt={`QR code for ${l.name}`} width={112} height={112} className="rounded bg-white p-1" />
              </a>
            ) : <div className="w-28 shrink-0 text-xs text-muted-foreground">No code: item not linked</div>}
            <div className="min-w-0 flex-1 space-y-1">
              {l.shop_url ? <a href={l.shop_url} className="font-medium hover:underline block">{l.name}</a> : <p className="font-medium">{l.name}</p>}
              <p className="text-sm text-muted-foreground">{l.quantity} {l.unit_of_measure} × {money(l.unit_price)}</p>
              <p className="text-xs text-muted-foreground">Order ••••{lastFour(r.shopify_order_name || r.order_number)}{r.customer_number ? ` · ${r.customer_number}` : ''}</p>
            </div>
            <p className="font-semibold">{money(l.line_total)}</p>
          </Card>
        ))}
      </div>

      <Card className="p-4 space-y-1 text-sm">
        {r.subtotal != null && <div className="flex justify-between"><span>Subtotal</span><span>{money(r.subtotal)}</span></div>}
        {Number(r.discount_amount) > 0 && <div className="flex justify-between"><span>Discount</span><span>-{money(r.discount_amount)}</span></div>}
        <div className="flex justify-between font-semibold text-base"><span>Total</span><span>{money(r.total)}</span></div>
        <p className="text-xs text-muted-foreground">Tax, if any, is on your Shopify order confirmation.</p>
      </Card>

      <div className="flex flex-wrap gap-2 print:hidden">
        {r.reorder_url && (
          <Button asChild><a href={r.reorder_url}><ShoppingCart className="h-4 w-4 mr-1" /> Reorder everything</a></Button>
        )}
        <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" /> Print</Button>
        <Button variant="outline" asChild><a href="https://scrfeed.com/account">Your account and past orders</a></Button>
      </div>

      <OmegaUiCard />
    </div>
  );
}
