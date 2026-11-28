import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Loaded on the truck = charge the held card (count-before-charge).
//
// The Customer's card is only authorized at Shopify checkout. When the last
// Pick Ticket of an Order is marked done ("Loaded on truck"), this charges the
// card for exactly what was loaded:
//   1. find the Shopify order (shopify_order_id, or the "SCR order" attribute
//      the app put on the Shopify cart),
//   2. take any Short Pick lines off the Shopify order with restock, so the
//      Shopify total and Shopify stock match what was loaded,
//   3. capture Shopify's new capturable total (tax included) once,
//   4. mark the Shopify order fulfilled.
// Every run is logged in PaymentCapture, one record per Order. A failure is
// logged and emailed to admins and never retried automatically.
//
// Switched OFF unless SHOPIFY_CAPTURE_ENABLED is "on" AND Shopify access is
// set (see hasShopifyAccess). While off it only logs what it would charge (a dry run) and makes
// no Shopify writes.

const API_VERSION = '2025-07';
const env = (name: string) => (Deno.env.get(name) || '').trim();
const shopDomain = () => env('SHOPIFY_SHOP_DOMAIN') || 'mdppwz-j0.myshopify.com';
const numericId = (gid: unknown) => String(gid ?? '').split('/').pop() || '';
const round2 = (n: number) => Math.round(n * 100) / 100;
const AUTH_WINDOW_DAYS = 10;

class ShopifyError extends Error {
  constructor(public step: string, message: string) { super(message); }
}

// Shopify access: either a fixed Admin API token (SHOPIFY_ADMIN_TOKEN), or a
// Dev Dashboard app's SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET, exchanged for
// a 24-hour token with the client credentials grant.
export const hasShopifyAccess = () =>
  !!env('SHOPIFY_ADMIN_TOKEN') || (!!env('SHOPIFY_CLIENT_ID') && !!env('SHOPIFY_CLIENT_SECRET'));

let minted: { token: string; expiresAt: number; key: string } | null = null;
async function accessToken() {
  if (env('SHOPIFY_ADMIN_TOKEN')) return env('SHOPIFY_ADMIN_TOKEN');
  const key = `${shopDomain()}|${env('SHOPIFY_CLIENT_ID')}|${env('SHOPIFY_CLIENT_SECRET')}`;
  if (minted && minted.key === key && minted.expiresAt > Date.now() + 60000) return minted.token;
  const res = await fetch(`https://${shopDomain()}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env('SHOPIFY_CLIENT_ID'), client_secret: env('SHOPIFY_CLIENT_SECRET') }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new ShopifyError('shopify_sign_in', `Shopify refused the app key (HTTP ${res.status})`);
  minted = { token: json.access_token, expiresAt: Date.now() + Number(json.expires_in || 3600) * 1000, key };
  return minted.token;
}

async function shopify(step: string, query: string, variables: Record<string, unknown>) {
  const res = await fetch(`https://${shopDomain()}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await accessToken() },
    body: JSON.stringify({ query, variables }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json.errors) {
    throw new ShopifyError(step, json.errors?.map((e: any) => e.message).join('; ') || `HTTP ${res.status}`);
  }
  return json.data;
}

const userErrorsOf = (step: string, payload: any) => {
  const errs = payload?.userErrors || [];
  if (errs.length) throw new ShopifyError(step, errs.map((e: any) => e.message).join('; '));
  return payload;
};

const ORDER_FIELDS = `
  id name test displayFinancialStatus capturable
  totalCapturableSet { shopMoney { amount currencyCode } }
  currentTotalPriceSet { shopMoney { amount } }
  customAttributes { key value }
  transactions(first: 20) { id kind status gateway test amountSet { shopMoney { amount } } authorizationExpiresAt }
  lineItems(first: 100) { nodes { id quantity currentQuantity variant { id } } }
  fulfillmentOrders(first: 10) { nodes { id status lineItems(first: 100) { nodes { id remainingQuantity lineItem { id } } } } }`;

const Q = {
  authorized: `query AuthorizedOrders($q: String!) { orders(first: 100, query: $q, sortKey: CREATED_AT, reverse: true) { nodes { ${ORDER_FIELDS} } } }`,
  order: `query OrderForCapture($id: ID!) { order(id: $id) { ${ORDER_FIELDS} } }`,
  begin: `mutation BeginEdit($id: ID!) { orderEditBegin(id: $id) { userErrors { field message } calculatedOrder { id lineItems(first: 100) { nodes { id quantity variant { id } } } } } }`,
  setQty: `mutation SetQuantity($id: ID!, $lineItemId: ID!, $quantity: Int!, $restock: Boolean) { orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: $quantity, restock: $restock) { userErrors { field message } } }`,
  commit: `mutation CommitEdit($id: ID!, $staffNote: String) { orderEditCommit(id: $id, notifyCustomer: false, staffNote: $staffNote) { userErrors { field message } order { id } } }`,
  capture: `mutation Capture($input: OrderCaptureInput!) { orderCapture(input: $input) { userErrors { field message } transaction { id status amountSet { shopMoney { amount } } } } }`,
  fulfill: `mutation Fulfill($fulfillment: FulfillmentInput!) { fulfillmentCreate(fulfillment: $fulfillment) { userErrors { field message } fulfillment { id status } } }`,
};

// What went on the truck, per Shopify variant, from the Order's done Pick Tickets.
export function loadedLines(order: any, tickets: any[]) {
  const byProduct = new Map<string, any>((order.items || []).map((i: any) => [i.product_id, i]));
  const lines = new Map<string, { variant: string; name: string; ordered: number; loaded: number; unit_price: number }>();
  for (const item of order.items || []) {
    const variant = String(item.shopify_variant_id || '');
    const line = lines.get(variant) || { variant, name: item.name, ordered: 0, loaded: 0, unit_price: Number(item.unit_price) };
    line.ordered += Number(item.quantity || 0);
    lines.set(variant, line);
  }
  for (const t of tickets) {
    if (t.status !== 'done') continue;
    for (const p of t.pick_items || []) {
      const variant = String(byProduct.get(p.product_id)?.shopify_variant_id || '');
      const line = lines.get(variant);
      if (line) line.loaded += Number(p.verified_quantity || 0);
    }
  }
  return [...lines.values()].map((l) => ({ ...l, loaded: Math.min(l.loaded, l.ordered) }));
}

const loadedSubtotal = (lines: any[]) => round2(lines.reduce((s, l) => s + l.loaded * l.unit_price, 0));

async function findShopifyOrder(order: any) {
  if (order.shopify_order_id) {
    const id = String(order.shopify_order_id).startsWith('gid://') ? order.shopify_order_id : `gid://shopify/Order/${order.shopify_order_id}`;
    return (await shopify('find_order', Q.order, { id })).order;
  }
  const since = new Date(Date.now() - AUTH_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const data = await shopify('find_order', Q.authorized, { q: `financial_status:authorized created_at:>=${since}` });
  const matches = (data.orders?.nodes || []).filter((o: any) =>
    (o.customAttributes || []).some((a: any) => a.key === 'SCR order' && a.value === order.order_number));
  if (matches.length > 1) throw new ShopifyError('find_order', `More than one Shopify order carries SCR order ${order.order_number}`);
  return matches[0] || null;
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (!['admin', 'staff', 'owner'].includes(user.role)) return Response.json({ error: 'Forbidden' }, { status: 403 });

    const body: any = await req.json().catch(() => ({}));
    // A workflow trigger may pass the order as entity_id.
    const orderId = body.order_id || body.entity_id;
    if (!orderId) return Response.json({ error: 'order_id is required' }, { status: 400 });

    const db = base44.asServiceRole.entities;
    const order: any = await db.Order.get(orderId).catch(() => null);
    if (!order) return Response.json({ error: 'Order not found' }, { status: 404 });
    if (order.status !== 'completed') {
      return Response.json({ status: 'skipped', reason: 'Order is not fully loaded yet', order_status: order.status });
    }
    if (order.checkout_channel !== 'shopify' && !order.shopify_order_id) {
      return Response.json({ status: 'skipped', reason: 'Order was not paid through Shopify' });
    }

    // One PaymentCapture per Order. Never charge twice; never retry a failure
    // unless staff ask for it (retry: true) after looking at it.
    const prior: any = (await db.PaymentCapture.filter({ order_id: orderId }, '-created_date', 1))[0] || null;
    if (prior?.status === 'captured') {
      return Response.json({ status: 'already_captured', captured_amount: prior.captured_amount });
    }
    if (prior?.status === 'failed' && body.retry !== true) {
      return Response.json({ status: 'failed', reason: 'Last attempt failed; staff must retry it on purpose', error: prior.error });
    }
    if (prior?.status === 'in_progress') {
      return Response.json({ status: 'in_progress', reason: 'Another charge attempt is running' });
    }

    const tickets = await db.PickTicket.filter({ order_id: orderId }, '-created_date', 100);
    const lines = loadedLines(order, tickets);
    const subtotal = loadedSubtotal(lines);
    const short = lines.filter((l) => l.loaded < l.ordered);
    const live = env('SHOPIFY_CAPTURE_ENABLED') === 'on' && hasShopifyAccess();

    const base = {
      order_id: orderId,
      order_number: order.order_number || null,
      loaded_subtotal: subtotal,
      lines: lines.map((l) => ({ variant: l.variant, name: l.name, ordered: l.ordered, loaded: l.loaded, unit_price: l.unit_price })),
      attempts: Number(prior?.attempts || 0) + 1,
    };
    let recordId: string | null = prior?.id || null;
    const log = async (patch: Record<string, unknown>) => {
      const full = { ...base, ...patch, updated_at: new Date().toISOString() };
      if (recordId) return db.PaymentCapture.update(recordId, full);
      const created = await db.PaymentCapture.create(full);
      recordId = created.id;
      return created;
    };

    const alert = async (step: string, message: string) => {
      const admins = [
        ...await db.User.filter({ role: 'admin' }, '-created_date', 50).catch(() => []),
        ...await db.User.filter({ role: 'owner' }, '-created_date', 50).catch(() => []),
      ];
      const subject = `Card NOT charged: ${order.order_number || orderId} was loaded but the charge failed`;
      const text = `Order ${order.order_number || orderId} was loaded on the truck, but charging the card failed at step "${step}":\n\n${message}\n\nNothing will retry on its own. Open the order in Shopify and charge or cancel it by hand, or retry from the feed app after fixing the cause.\n\n— SCR Feed Manager`;
      for (const a of admins) {
        if (!a.email) continue;
        await base44.asServiceRole.integrations.Core.SendEmail({ to: a.email, subject, body: text }).catch(() => null);
      }
    };

    if (!live && !hasShopifyAccess()) {
      await log({ status: 'dry_run', mode: 'off', would_capture: subtotal, note: 'Capture is switched off and no Shopify token is set; amount is before tax.' });
      return Response.json({ status: 'dry_run', would_capture: subtotal, short_lines: short.length, shopify_order: null });
    }

    // Read the Shopify order (reads only while switched off).
    let shop: any;
    try {
      shop = await findShopifyOrder(order);
    } catch (e) {
      const err = e as ShopifyError;
      await log({ status: live ? 'failed' : 'dry_run', mode: live ? 'live' : 'off', step: err.step, error: err.message });
      if (live) await alert(err.step, err.message);
      return Response.json({ status: live ? 'failed' : 'dry_run', step: err.step, error: err.message }, { status: live ? 502 : 200 });
    }
    if (!shop) {
      const message = `No authorized Shopify order found for ${order.order_number}.`;
      await log({ status: live ? 'failed' : 'dry_run', mode: live ? 'live' : 'off', step: 'find_order', error: message });
      if (live) await alert('find_order', message);
      return Response.json({ status: live ? 'failed' : 'dry_run', step: 'find_order', error: message }, { status: live ? 404 : 200 });
    }

    const auth = (shop.transactions || []).find((t: any) => t.kind === 'AUTHORIZATION' && t.status === 'SUCCESS');
    const authorized = Number(auth?.amountSet?.shopMoney?.amount || 0);
    const shopRef = { shopify_order_id: numericId(shop.id), shopify_order_name: shop.name, authorized_amount: authorized, test_order: !!shop.test };

    if (!live) {
      await log({ status: 'dry_run', mode: 'off', ...shopRef, would_capture: subtotal,
        note: 'Capture is switched off. Amount is the loaded subtotal; Shopify adds tax on the real charge.' });
      return Response.json({ status: 'dry_run', would_capture: subtotal, short_lines: short.length, shopify_order: shop.name });
    }

    if (!shop.capturable || !auth) {
      const message = `Shopify order ${shop.name} has no card hold left to charge (status ${shop.displayFinancialStatus}).`;
      await log({ status: 'failed', mode: 'live', ...shopRef, step: 'check_hold', error: message });
      await alert('check_hold', message);
      return Response.json({ status: 'failed', step: 'check_hold', error: message }, { status: 409 });
    }
    if (subtotal <= 0) {
      const message = `Nothing on ${order.order_number} was loaded, so nothing was charged. Cancel the Shopify order ${shop.name} to release the hold.`;
      await log({ status: 'failed', mode: 'live', ...shopRef, step: 'nothing_loaded', error: message });
      await alert('nothing_loaded', message);
      return Response.json({ status: 'failed', step: 'nothing_loaded', error: message }, { status: 409 });
    }

    await log({ status: 'in_progress', mode: 'live', ...shopRef, step: 'start' });
    let step = 'edit_short_lines';
    try {
      // 2. Short Pick: take the unloaded units off the Shopify order and restock them.
      if (short.length > 0) {
        const begin = userErrorsOf(step, (await shopify(step, Q.begin, { id: shop.id })).orderEditBegin);
        const editId = begin.calculatedOrder.id;
        const calc = new Map<string, any>(begin.calculatedOrder.lineItems.nodes.map((n: any) => [numericId(n.variant?.id), n]));
        for (const l of short) {
          const cli = calc.get(l.variant);
          if (!cli) throw new ShopifyError(step, `Shopify order ${shop.name} has no line for ${l.name}`);
          userErrorsOf(step, (await shopify(step, Q.setQty, { id: editId, lineItemId: cli.id, quantity: l.loaded, restock: true })).orderEditSetQuantity);
        }
        const note = `Loaded on truck: ${short.map((l) => `${l.name} ${l.loaded} of ${l.ordered}`).join(', ')}`;
        userErrorsOf(step, (await shopify(step, Q.commit, { id: editId, staffNote: note })).orderEditCommit);
        await log({ status: 'in_progress', mode: 'live', ...shopRef, step: 'edited' });
      }

      // Re-read and check Shopify now holds exactly what was loaded.
      step = 'verify';
      const after = (await shopify(step, Q.order, { id: shop.id })).order;
      const qtyByVariant = new Map<string, number>(after.lineItems.nodes.map((n: any) => [numericId(n.variant?.id), Number(n.currentQuantity)]));
      const mismatch = lines.filter((l) => (qtyByVariant.get(l.variant) ?? 0) !== l.loaded);
      if (mismatch.length) {
        throw new ShopifyError(step, `Shopify quantities don't match the truck for ${mismatch.map((l) => l.name).join(', ')}`);
      }
      const amount = round2(Number(after.totalCapturableSet?.shopMoney?.amount || 0));
      if (!(amount > 0) || amount > authorized + 0.001) {
        throw new ShopifyError(step, `Charge amount ${amount} is outside the card hold of ${authorized}`);
      }

      // 3. Capture once, for Shopify's total of what was loaded.
      step = 'capture';
      const cap = userErrorsOf(step, (await shopify(step, Q.capture, { input: {
        id: shop.id, parentTransactionId: auth.id, amount: amount.toFixed(2),
        currency: after.totalCapturableSet.shopMoney.currencyCode, finalCapture: true,
      } })).orderCapture);
      const captured = Number(cap.transaction?.amountSet?.shopMoney?.amount || amount);
      await log({ status: 'captured', mode: 'live', ...shopRef, step: 'captured', captured_amount: captured,
        capture_transaction_id: numericId(cap.transaction?.id), captured_at: new Date().toISOString() });
      await db.Order.update(orderId, { payment_status: 'paid', shopify_order_id: shopRef.shopify_order_id, shopify_order_name: shop.name });

      // 4. Mark the Shopify order fulfilled (stock was already settled above).
      let fulfillError = null;
      try {
        const open = (after.fulfillmentOrders?.nodes || []).filter((f: any) => f.status === 'OPEN' || f.status === 'IN_PROGRESS');
        if (open.length) {
          userErrorsOf('fulfill', (await shopify('fulfill', Q.fulfill, { fulfillment: {
            notifyCustomer: false,
            lineItemsByFulfillmentOrder: open.map((f: any) => ({ fulfillmentOrderId: f.id })),
          } })).fulfillmentCreate);
        }
      } catch (e) {
        fulfillError = (e as Error).message;
        await log({ status: 'captured', mode: 'live', ...shopRef, step: 'captured', captured_amount: captured,
          capture_transaction_id: numericId(cap.transaction?.id), fulfill_error: fulfillError });
        await alert('fulfill', `The card WAS charged $${captured.toFixed(2)}, but marking ${shop.name} fulfilled failed: ${fulfillError}`);
      }

      return Response.json({ status: 'captured', captured_amount: captured, shopify_order: shop.name, short_lines: short.length, fulfill_error: fulfillError });
    } catch (e) {
      const message = (e as Error).message;
      await log({ status: 'failed', mode: 'live', ...shopRef, step, error: message });
      await alert(step, message);
      return Response.json({ status: 'failed', step, error: message }, { status: 502 });
    }
  } catch (error) {
    console.error('capture-loaded-order error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
