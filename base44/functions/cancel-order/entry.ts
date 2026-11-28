import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Cancel an Order from its Pick Ticket (staff, admin, owner).
//
// Only before hand-over: an Order that is completed or paid is refused (that
// would need a refund, which staff do in Shopify). The ticket screen must
// send confirm: true after an on-screen "are you sure".
//
// If the Order holds a card in Shopify, the Shopify order is cancelled too:
// Shopify releases the card hold and puts the stock back. The customer is not
// emailed by Shopify; staff tell them. App-only Orders (tests, counter) are
// cancelled in the app alone.

const env = (n: string) => (Deno.env.get(n) || '').trim();
const shop = () => env('SHOPIFY_SHOP_DOMAIN') || 'mdppwz-j0.myshopify.com';

async function shopifyToken() {
  if (env('SHOPIFY_ADMIN_TOKEN')) return env('SHOPIFY_ADMIN_TOKEN');
  if (!env('SHOPIFY_CLIENT_ID') || !env('SHOPIFY_CLIENT_SECRET')) return null;
  const res = await fetch(`https://${shop()}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env('SHOPIFY_CLIENT_ID'), client_secret: env('SHOPIFY_CLIENT_SECRET') }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Shopify refused the app key (HTTP ${res.status})`);
  return json.access_token as string;
}

const CANCEL = `mutation CancelOrder($orderId: ID!, $reason: OrderCancelReason!, $restock: Boolean!, $notifyCustomer: Boolean, $staffNote: String) {
  orderCancel(orderId: $orderId, reason: $reason, restock: $restock, notifyCustomer: $notifyCustomer, staffNote: $staffNote) {
    orderCancelUserErrors { field message code } job { id }
  }
}`;

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!['admin', 'staff', 'owner'].includes(user.role)) return Response.json({ error: 'Forbidden' }, { status: 403 });

    const { order_id, confirm } = await req.json().catch(() => ({}));
    if (!order_id) return Response.json({ error: 'order_id is required' }, { status: 400 });
    if (confirm !== true) return Response.json({ error: 'Cancelling needs the on-screen confirm' }, { status: 400 });

    const db = base44.asServiceRole.entities;
    const order: any = await db.Order.get(order_id).catch(() => null);
    if (!order) return Response.json({ error: 'Order not found' }, { status: 404 });
    if (order.status === 'cancelled') return Response.json({ status: 'already_cancelled' });
    if (order.status === 'completed' || order.payment_status === 'paid') {
      return Response.json({ error: 'This order was already handed over and charged. Refund it in Shopify instead.' }, { status: 409 });
    }

    // Release the card hold in Shopify first; if that fails, change nothing here.
    let shopifyResult = 'none';
    if (order.shopify_order_id) {
      const token = await shopifyToken();
      if (!token) return Response.json({ error: 'Shopify key is not set, so the card hold cannot be released' }, { status: 503 });
      const res = await fetch(`https://${shop()}/admin/api/2025-07/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query: CANCEL, variables: {
          orderId: `gid://shopify/Order/${order.shopify_order_id}`, reason: 'CUSTOMER', restock: true,
          notifyCustomer: false, staffNote: `Cancelled from the SCR feed app by ${user.full_name || user.email || 'staff'}`,
        } }),
      });
      const json: any = await res.json().catch(() => ({}));
      const errs = json?.data?.orderCancel?.orderCancelUserErrors || [];
      if (!res.ok || json.errors || errs.length) {
        const message = (json.errors || errs).map((e: any) => e.message).join('; ') || `HTTP ${res.status}`;
        return Response.json({ error: `Shopify did not cancel ${order.shopify_order_name || 'the order'}: ${message}` }, { status: 502 });
      }
      shopifyResult = 'hold_released';
    }

    const now = new Date().toISOString();
    const tickets = await db.PickTicket.filter({ order_id }, '-created_date', 100);
    for (const t of tickets) {
      if (t.status !== 'done' && t.status !== 'cancelled') {
        await db.PickTicket.update(t.id, { status: 'cancelled', notes: [t.notes, `Cancelled ${now.slice(0, 10)}`].filter(Boolean).join(' | ') });
      }
    }
    // Release soft-reserved stock for tracked products.
    for (const i of order.items || []) {
      const p: any = await db.Product.get(i.product_id).catch(() => null);
      if (p && p.track_stock !== false && Number(p.reserved_quantity || 0) > 0) {
        await db.Product.update(p.id, { reserved_quantity: Math.max(0, Number(p.reserved_quantity) - Number(i.quantity || 0)) });
      }
    }
    const note = shopifyResult === 'hold_released'
      ? `Shopify order ${order.shopify_order_name} cancelled; card hold released, stock put back.`
      : 'Cancelled in the feed app (no Shopify order).';
    await db.Order.update(order_id, { status: 'cancelled', cancelled_at: now, cancel_note: note });

    return Response.json({ status: 'cancelled', shopify: shopifyResult, note });
  } catch (error) {
    console.error('cancel-order error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
