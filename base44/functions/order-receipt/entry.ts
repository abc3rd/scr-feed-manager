import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import QRCode from 'npm:qrcode@1.5.4';

// Receipt: the cloud copy of an Order that the Customer keeps. It shows the
// order number, the customer number and, for every line, the product, its
// price and its Product QR. Scanning a line's QR on an old receipt opens that
// exact product again, to reorder it or to share it with a friend.
//
// Open by { token } (the unguessable part of the receipt link, no sign-in), or
// by { order_id } when signed in as staff/admin/owner or as the order's own
// Customer; that also issues the token if the order has none yet.
//
// A receipt never carries the delivery address, email or internal ids.

const STORE = 'https://scrfeed.com';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L: easy to read out
const STAFF = ['staff', 'admin', 'owner'];

export function newReceiptToken(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return Array.from(random(20), (b) => ALPHABET[b % ALPHABET.length]).join('');
}

// Customer number: "SCR-" + last six digits of the Shopify customer id, the
// one customer record every order shares (Shopify takes every payment).
export function customerNumber(shopifyCustomerId: unknown) {
  const digits = String(shopifyCustomerId ?? '').replace(/\D/g, '');
  return digits ? `SCR-${digits.slice(-6).padStart(6, '0')}` : null;
}

const scanBase = () => (Deno.env.get('SCAN_BASE_URL') || 'https://app.scrfeed.com').replace(/\/+$/, '');
// Receipt QRs go through the QRAPID savings tracker first: it saves a
// timestamped scan, then sends the scanner on to app.scrfeed.com/q/<id>.
// Setting SCAN_LOGGER_BASE=off sends them straight to the app instead.
const loggerBase = () => {
  const v = (Deno.env.get('SCAN_LOGGER_BASE') || 'https://savings.syncloudconnect.info').replace(/\/+$/, '');
  return v === 'off' ? '' : v;
};
const productScanUrl = (id: string, orderNumber: string) => {
  const o = encodeURIComponent(orderNumber || '');
  return loggerBase() ? `${loggerBase()}/q/scr/p/${id}?o=${o}` : `${scanBase()}/q/${id}?o=${o}`;
};

async function line(db: any, item: any, orderNumber: string) {
  const product = item.product_id && !String(item.product_id).startsWith('shopify-variant-')
    ? await db.Product.get(item.product_id).catch(() => null)
    : null;
  // Exact Shopify variant first, never a search: the same line always opens the same item.
  const variant = item.shopify_variant_id || product?.shopify_variant_id;
  const store = variant ? `${STORE}/variants/${variant}`
    : product?.shopify_handle ? `${STORE}/products/${product.shopify_handle}` : null;
  const scan_url = product ? productScanUrl(product.id, orderNumber) : store;
  return {
    name: item.name,
    quantity: item.quantity,
    unit_of_measure: item.unit_of_measure || product?.unit_of_measure || 'each',
    unit_price: item.unit_price,
    line_total: item.line_total,
    image_url: product?.image_url || null,
    shop_url: store,
    scan_url,
    qr_image: scan_url ? await QRCode.toDataURL(scan_url, { width: 240, margin: 1, errorCorrectionLevel: 'M' }) : null,
  };
}

// When it was ordered, picked up or loaded (last ticket verified), and charged.
async function timeline(db: any, o: any, tickets: any[]) {
  const steps = [];
  const ordered = o.ordered_at || o.created_date;
  if (ordered) steps.push({ step: 'ordered', at: ordered });
  const done = tickets.filter((t) => t.status === 'done');
  if (tickets.length && done.length === tickets.length) {
    const at = done.map((t) => t.verified_at).filter(Boolean).sort().pop();
    if (at) steps.push({ step: o.fulfillment_type === 'delivery' ? 'delivered' : 'picked_up', at });
  }
  const captures = await db.PaymentCapture.filter({ order_id: o.id }).catch(() => []);
  const charged = captures.find((c: any) => c.status === 'captured' && c.captured_at);
  if (charged) steps.push({ step: 'charged', at: charged.captured_at });
  return steps;
}

async function toReceipt(db: any, o: any, viewer: any = null) {
  const tickets = await db.PickTicket.filter({ order_id: o.id }).catch(() => []);
  const lines = [];
  for (const item of o.items || []) lines.push(await line(db, item, o.order_number));
  const variants = (o.items || []).map((i: any) => (i.shopify_variant_id ? `${i.shopify_variant_id}:${i.quantity}` : null));
  return {
    order_number: o.order_number,
    shopify_order_name: o.shopify_order_name || null,
    ordered_at: o.ordered_at || o.created_date || null,
    status: o.status,
    payment_status: o.payment_status,
    fulfillment_type: o.fulfillment_type,
    customer_name: o.customer_name || null,
    customer_number: o.customer_number || null,
    lines,
    subtotal: o.subtotal ?? null,
    discount_amount: o.discount_amount ?? 0,
    total: o.total,
    reorder_url: variants.length && variants.every(Boolean) ? `${STORE}/cart/${variants.join(',')}` : null,
    receipt_path: o.receipt_token ? `/r/${o.receipt_token}` : null,
    timeline: await timeline(db, o, tickets),
    // The printed copy the yard sends with a delivery: staff only.
    ...(viewer && STAFF.includes(viewer.role)
      ? { staff: { delivery_address: o.delivery_address || null, ticket_numbers: tickets.map((t: any) => t.ticket_number) } }
      : {}),
  };
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const db = base44.asServiceRole.entities;
    const body: any = await req.json().catch(() => ({}));

    if (body.token !== undefined) {
      const token = String(body.token || '').toUpperCase();
      if (!/^[A-Z0-9]{20}$/.test(token)) return Response.json({ error: 'Receipt link is not valid' }, { status: 400 });
      const o = (await db.Order.filter({ receipt_token: token }, '-created_date', 1))[0];
      if (!o) return Response.json({ error: 'Receipt not found' }, { status: 404 });
      const viewer = await base44.auth.me().catch(() => null);
      return Response.json(await toReceipt(db, o, viewer));
    }

    if (!body.order_id) return Response.json({ error: 'token or order_id is required' }, { status: 400 });
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Sign in to open this receipt' }, { status: 401 });
    let o = await db.Order.get(String(body.order_id)).catch(() => null);
    const allowed = o && (STAFF.includes(user.role) || (o.user_id && o.user_id === user.id));
    if (!allowed) return Response.json({ error: 'Receipt not found' }, { status: 404 });
    if (!o.receipt_token) o = await db.Order.update(o.id, { receipt_token: newReceiptToken() });
    return Response.json(await toReceipt(db, o, user));
  } catch (error) {
    console.error('order-receipt error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
