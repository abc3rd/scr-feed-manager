import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Shopify order (scrfeed.com) -> Order + Pick Ticket in the feed app.
//
// Called by n8n's "SCR Shopify Order to HighLevel Contact" workflow on every
// Shopify order-created webhook, with the SCR_INTAKE_KEY secret in the
// x-intake-key header. Orders placed in the app already have their Pick
// Ticket; for those this only links the Shopify order (via the "SCR order"
// cart attribute). Web orders placed straight on scrfeed.com get a new Order
// and an open Pick Ticket, so the yard can load them and the held card is
// charged by capture-loaded-order when the last ticket is marked loaded.
//
// Only card-held (authorized) orders are taken in: counter (POS) sales and
// orders already paid, fulfilled or cancelled are left alone. The payload is
// never trusted for money: capture-loaded-order re-reads the Shopify order.

const num = (v: unknown) => Number(v || 0);

// Receipt link token and customer number (same rules as order-receipt).
const RECEIPT_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newReceiptToken = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => RECEIPT_ALPHABET[b % RECEIPT_ALPHABET.length]).join('');
const customerFields = (o: any) => {
  const id = String(o?.customer?.id ?? '').replace(/\D/g, '');
  return id ? { shopify_customer_id: id, customer_number: `SCR-${id.slice(-6).padStart(6, '0')}` } : {};
};
const round2 = (n: number) => Math.round(n * 100) / 100;
// Cloud receipt link, returned so n8n can save it on the HighLevel contact.
const receiptUrl = (token: unknown) => (token ? `https://app.scrfeed.com/r/${token}` : null);

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const key = Deno.env.get('SCR_INTAKE_KEY');
    let allowed = !!key && req.headers.get('x-intake-key') === key;
    if (!allowed) {
      const user = await base44.auth.me().catch(() => null);
      allowed = !!user && (user.role === 'admin' || user.role === 'staff');
    }
    if (!allowed) return Response.json({ error: 'Not allowed' }, { status: 403 });

    const o: any = await req.json().catch(() => ({}));
    if (!o?.id) return Response.json({ error: 'Shopify order id is required' }, { status: 400 });
    const shopifyId = String(o.id);
    const name = String(o.name || `#${shopifyId}`);
    const db = base44.asServiceRole.entities;

    const attrs = Object.fromEntries((o.note_attributes || []).map((a: any) => [a.name, a.value]));
    const appOrderNumber = attrs['SCR order'];

    // An app order: link it, its Pick Ticket already exists.
    if (appOrderNumber) {
      const found = (await db.Order.filter({ order_number: appOrderNumber }, '-created_date', 1))[0];
      if (!found) return Response.json({ status: 'skipped', reason: `No app order ${appOrderNumber}` });
      const patch: any = {};
      if (found.shopify_order_id !== shopifyId) Object.assign(patch, { shopify_order_id: shopifyId, shopify_order_name: name });
      if (!found.customer_number) Object.assign(patch, customerFields(o));
      if (!found.receipt_token) patch.receipt_token = newReceiptToken();
      if (Object.keys(patch).length) await db.Order.update(found.id, patch);
      return Response.json({ status: 'linked', order_id: found.id, shopify_order: name, receipt_url: receiptUrl(patch.receipt_token || found.receipt_token) });
    }

    if (o.cancelled_at) return Response.json({ status: 'skipped', reason: 'Cancelled' });
    if (String(o.source_name || '') === 'pos') return Response.json({ status: 'skipped', reason: 'Counter sale' });
    if (String(o.financial_status || '') !== 'authorized') {
      return Response.json({ status: 'skipped', reason: `Card not on hold (${o.financial_status || 'unknown'})` });
    }
    if (o.fulfillment_status && o.fulfillment_status !== 'unfulfilled') {
      return Response.json({ status: 'skipped', reason: `Already ${o.fulfillment_status}` });
    }

    const existing = (await db.Order.filter({ shopify_order_id: shopifyId }, '-created_date', 1))[0];
    if (existing) return Response.json({ status: 'duplicate', order_id: existing.id, receipt_url: receiptUrl(existing.receipt_token) });

    // Match each Shopify line to the synced Product by variant id.
    const items = [];
    for (const l of o.line_items || []) {
      const variant = String(l.variant_id || '');
      const quantity = Math.floor(num(l.quantity));
      if (!variant || quantity <= 0) continue;
      const product = (await db.Product.filter({ shopify_variant_id: variant }, '-created_date', 1))[0] || null;
      const title = [l.title, l.variant_title].filter(Boolean).join(' - ');
      const unitPrice = num(l.price);
      items.push({
        product_id: product?.id || `shopify-variant-${variant}`,
        name: product?.name || title,
        unit_of_measure: product?.unit_of_measure || 'each',
        quantity,
        unit_price: unitPrice,
        line_total: round2(unitPrice * quantity),
        shopify_variant_id: variant,
      });
    }
    if (items.length === 0) return Response.json({ status: 'skipped', reason: 'No shippable lines' });

    const delivery = (o.shipping_lines || []).length > 0;
    const a = o.shipping_address || {};
    const c = o.customer || {};
    const customerName = [c.first_name, c.last_name].filter(Boolean).join(' ')
      || [a.first_name, a.last_name].filter(Boolean).join(' ') || a.name || null;
    const order = await db.Order.create({
      order_number: `WEB-${name.replace(/^#/, '')}`,
      status: 'ticket_generated',
      payment_status: 'unpaid',
      checkout_channel: 'shopify',
      shopify_order_id: shopifyId,
      shopify_order_name: name,
      customer_name: customerName,
      ...customerFields(o),
      receipt_token: newReceiptToken(),
      ordered_at: o.created_at || null,
      fulfillment_type: delivery ? 'delivery' : 'pickup',
      delivery_address: delivery ? [a.address1, a.city, a.province_code, a.zip].filter(Boolean).join(', ') || null : null,
      items,
      subtotal: round2(num(o.subtotal_price) || items.reduce((s, i) => s + i.line_total, 0)),
      discount_amount: round2(num(o.total_discounts)),
      total: round2(num(o.total_price)),
      tier_applied: null,
      user_id: null,
      notes: `Web order ${name} from scrfeed.com`,
    });

    const ticket = await db.PickTicket.create({
      ticket_number: `PT-WEB-${name.replace(/^#/, '')}`,
      order_id: order.id,
      user_id: null,
      status: 'open',
      pick_items: items.map((i) => ({
        product_id: i.product_id, name: i.name, unit_of_measure: i.unit_of_measure,
        requested_quantity: i.quantity, verified_quantity: 0, line_status: 'pending',
      })),
    });

    return Response.json({ status: 'created', order_id: order.id, ticket_number: ticket.ticket_number, shopify_order: name, receipt_url: receiptUrl(order.receipt_token) });
  } catch (error) {
    console.error('intake-shopify-order error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
