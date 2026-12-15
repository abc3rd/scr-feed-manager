// Sovereign checkout (ported from the Base44 create-checkout-session
// function, 2026-12-14 repair). Payment happens in the SCR Online Shopify
// checkout; this creates the Order + Pick Ticket here (two-step
// fulfillment, no stock deduction, no charge) and returns a Shopify cart
// permalink with the same variants/quantities. Prices always come from
// the database, never the client. Stars are earned, never a discount.
const STORE_URL = () => (process.env.SHOPIFY_STORE_URL || 'https://scrfeed.com').replace(/\/$/, '');
export const MAX_LINE_QTY = 999;
export const MAX_ORDER_LINES = 100;
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);
const nowIso = () => new Date().toISOString();
const isTrue = (v) => v === true || String(v) === 'true';

export function shopifyCartUrl({ lines, orderNumber, fulfillment, email }) {
  const merged = new Map();
  for (const l of lines) merged.set(l.variantId, (merged.get(l.variantId) || 0) + l.quantity);
  const path = [...merged.entries()].map(([v, q]) => `${v}:${q}`).join(',');
  const params = new URLSearchParams();
  params.set('attributes[SCR order]', orderNumber);
  params.set('attributes[Fulfillment]', fulfillment);
  params.set('note', `SCR Feed app order ${orderNumber} (${fulfillment})`);
  if (email) params.set('checkout[email]', email);
  params.set('ref', 'scr-feed-app');
  return `${STORE_URL()}/cart/${path}?${params.toString()}`;
}

const fail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });

// service: Supabase service-role client. user: verified auth user or null
// (guest checkout allowed; identity only ever from the verified session).
export async function createCheckout(service, payload = {}, user = null) {
  const { items, notes, barn_qr_id, fulfillment_type, delivery_address } = payload;
  if (!Array.isArray(items) || items.length === 0) return fail(400, 'Cart is empty');
  if (items.length > MAX_ORDER_LINES) return fail(400, 'Too many items in cart');

  let member = null;
  if (user?.email) {
    const { data } = await service.from('feedmanager_users').select('*')
      .ilike('email', user.email.toLowerCase()).maybeSingle();
    member = data || null;
  }
  if (barn_qr_id) {
    const { data: barnMember } = await service.from('feedmanager_users').select('*')
      .eq('barn_qr_id', String(barn_qr_id)).maybeSingle();
    if (!barnMember) return fail(404, 'Invalid or unassigned barn code');
    if (!user || String(barnMember.email).toLowerCase() !== user.email.toLowerCase()) {
      return fail(401, 'Sign in to your Stars Club account to order from your barn profile.', { requires_auth: true });
    }
    member = barnMember;
  }
  const userId = user?.id || null;

  const productMap = new Map();
  for (const i of items) {
    if (!i.product_id) return fail(400, 'Cart item missing product_id');
    if (productMap.has(i.product_id)) continue;
    const { data: product } = await service.from('feedmanager_products').select('*')
      .eq('base44_id', String(i.product_id)).maybeSingle();
    if (!product) return fail(400, `Product not found: ${i.product_id}`);
    if (!isTrue(product.is_active)) return fail(400, `Product no longer available: ${product.name}`);
    productMap.set(i.product_id, product);
  }

  const needsPrice = [...productMap.values()].filter((p) => !(Number(p.price) > 0));
  if (needsPrice.length) {
    return fail(400, `Needs a price before it can be sold: ${needsPrice.map((p) => p.name).join(', ')}. Please ask SCR staff.`,
      { needs_price: needsPrice.map((p) => p.base44_id) });
  }
  const notOnline = [...productMap.values()].filter((p) => !p.shopify_variant_id);
  if (notOnline.length) {
    return fail(400, `Not available for online checkout yet: ${notOnline.map((p) => p.name).join(', ')}. Please ask SCR staff.`,
      { not_online: notOnline.map((p) => p.base44_id) });
  }

  const consumed = new Map();
  const verifiedItems = [];
  for (const i of items) {
    const product = productMap.get(i.product_id);
    const quantity = Math.floor(Number(i.quantity) || 0);
    if (quantity <= 0) return fail(400, `Invalid quantity for ${product.name}`);
    if (quantity > MAX_LINE_QTY) return fail(400, `Quantity too large for ${product.name} (max ${MAX_LINE_QTY})`);
    // Shopify-synced items whose stock staff have not counted yet keep
    // selling (yard count at pick time is the check). Counted/tracked
    // items are bounded by on-hand minus reserved.
    if (isTrue(product.track_stock)) {
      const available = Number(product.stock_quantity || 0)
        - Number(product.reserved_quantity || 0) - (consumed.get(i.product_id) || 0);
      if (quantity > available) {
        return fail(400, `Only ${Math.max(0, available)} ${product.unit_of_measure || 'each'} of ${product.name} available`);
      }
    }
    consumed.set(i.product_id, (consumed.get(i.product_id) || 0) + quantity);
    const unitPrice = Number(product.price);
    verifiedItems.push({
      product_id: i.product_id, name: product.name,
      unit_of_measure: product.unit_of_measure, quantity,
      unit_price: unitPrice, line_total: +(unitPrice * quantity).toFixed(2),
      shopify_variant_id: String(product.shopify_variant_id),
    });
  }

  const subtotal = +verifiedItems.reduce((s, i) => s + i.line_total, 0).toFixed(2);
  const fulfillment = fulfillment_type === 'delivery' ? 'delivery' : 'pickup';
  const orderId = newId();
  const orderNumber = 'ORD-' + orderId.slice(-8).toUpperCase();
  const url = shopifyCartUrl({
    lines: verifiedItems.map((i) => ({ variantId: i.shopify_variant_id, quantity: i.quantity })),
    orderNumber,
    fulfillment: fulfillment === 'delivery' ? `Delivery to ${delivery_address || 'address on file'}` : 'Pickup at the yard',
    email: user?.email || null,
  });

  const { error: orderErr } = await service.from('feedmanager_orders').insert({
    base44_id: orderId, company: 'scr', user_id: userId,
    customer_name: member?.full_name || null,
    status: 'pending', payment_status: 'unpaid', fulfillment_type: fulfillment,
    delivery_address: fulfillment === 'delivery' ? (delivery_address || null) : null,
    items: JSON.stringify(verifiedItems), subtotal: String(subtotal),
    discount_amount: '0', total: String(subtotal), points_redeemed: '0',
    notes: notes || null, checkout_channel: 'shopify',
    order_number: orderNumber, checkout_url: url,
    receipt_token: crypto.randomUUID().replace(/-/g, ''),
    created_date: nowIso(), updated_date: nowIso(),
  });
  if (orderErr) throw orderErr;

  const { error: ticketErr } = await service.from('feedmanager_pick_tickets').insert({
    base44_id: newId(), company: 'scr',
    ticket_number: 'PT-' + orderId.slice(-8).toUpperCase(),
    order_id: orderId, user_id: userId, status: 'open',
    pick_items: JSON.stringify(verifiedItems.map((i) => ({
      product_id: i.product_id, name: i.name, unit_of_measure: i.unit_of_measure,
      requested_quantity: i.quantity, verified_quantity: 0, line_status: 'pending',
    }))),
    created_date: nowIso(), updated_date: nowIso(),
  });
  if (ticketErr) throw ticketErr;

  // Soft-reserve counted stock only; deduction happens at pick verification.
  for (const i of verifiedItems) {
    const product = productMap.get(i.product_id);
    if (!isTrue(product.track_stock)) continue;
    await service.from('feedmanager_products')
      .update({ reserved_quantity: String(Number(product.reserved_quantity || 0) + i.quantity), updated_date: nowIso() })
      .eq('base44_id', i.product_id);
  }

  return { status: 200, body: { url, order_id: orderId, order_number: orderNumber, total: subtotal } };
}
