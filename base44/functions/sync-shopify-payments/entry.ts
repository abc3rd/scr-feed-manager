import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from 'base44:runtime';

// sync-shopify-payments — reconcile Shopify payment truth back into the app.
//
// The app only learns about a charge when capture-loaded-order runs. If a card
// is collected by hand in Shopify admin (or an authorization expires, or an
// order is voided there), the feed app never hears about it and the
// Fulfillment queue keeps showing "Handed over, card not charged" forever.
// This function closes that gap: for every Order that is not marked paid but
// has a Shopify link, it reads the Shopify order and:
//   - PAID / PARTIALLY_PAID  -> Order.payment_status = 'paid' + a PaymentCapture
//     record (step 'shopify_admin_sync') so the ledger and the queue agree;
//   - AUTHORIZED but the hold window has passed -> reported as hold_expired
//     (nothing can be captured anymore; collect another way);
//   - everything else -> reported, untouched.
// Safe to run any number of times: already-captured Orders are skipped.
//
// Run it three ways:
//   1. On a schedule (Payment Sync workflow, every 15 min) — token-gated.
//   2. From the Fulfillment screen on load / pull-to-refresh — staff session.
//   3. For one order only — POST { "order_id": "<id>" }.

const API_VERSION = '2025-07';
const env = (name: string) => (Deno.env.get(name) || '').trim();
const shopDomain = () => env('SHOPIFY_SHOP_DOMAIN') || 'mdppwz-j0.myshopify.com';
const numericId = (gid: unknown) => String(gid ?? '').split('/').pop() || '';
const round2 = (n: number) => Math.round(n * 100) / 100;
const SYNC_WINDOW_DAYS = 45;

class ShopifyError extends Error {
  constructor(public step: string, message: string) { super(message); }
}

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

const ORDER_FIELDS = `
  id name test displayFinancialStatus capturable
  totalCapturableSet { shopMoney { amount currencyCode } }
  customAttributes { key value }
  transactions(first: 50) { id kind status amountSet { shopMoney { amount } } authorizationExpiresAt }`;

const Q = {
  byId: `query OrderById($id: ID!) { order(id: $id) { ${ORDER_FIELDS} } }`,
  search: `query OrdersByAttribute($q: String!) { orders(first: 50, query: $q, sortKey: CREATED_AT, reverse: true) { nodes { ${ORDER_FIELDS} } } }`,
};

// Unlike capture-loaded-order, this must find orders in ANY financial state
// (paid, voided, expired) — not just authorized ones.
async function findShopifyOrderAnyState(order: any) {
  if (order.shopify_order_id) {
    const id = String(order.shopify_order_id).startsWith('gid://') ? order.shopify_order_id : `gid://shopify/Order/${order.shopify_order_id}`;
    return (await shopify('find_order', Q.byId, { id })).order;
  }
  const since = new Date(Date.now() - SYNC_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const data = await shopify('find_order', Q.search, { q: `created_at:>=${since}` });
  const matches = (data.orders?.nodes || []).filter((o: any) =>
    (o.customAttributes || []).some((a: any) => a.key === 'SCR order' && a.value === order.order_number));
  if (matches.length > 1) throw new ShopifyError('find_order', `More than one Shopify order carries SCR order ${order.order_number}`);
  return matches[0] || null;
}

const capturedTotal = (shop: any) => round2((shop.transactions || [])
  .filter((t: any) => (t.kind === 'SALE' || t.kind === 'CAPTURE') && t.status === 'SUCCESS')
  .reduce((s: number, t: any) => s + Number(t.amountSet?.shopMoney?.amount || 0), 0));

async function syncOne(db: any, order: any) {
  const label = order.order_number || order.id;
  const shop = await findShopifyOrderAnyState(order);
  if (!shop) return { order: label, result: 'no_shopify_order' };

  const financial = String(shop.displayFinancialStatus || '').toUpperCase();
  const ref = { shopify_order_id: numericId(shop.id), shopify_order_name: shop.name };

  if (financial === 'PAID' || financial === 'PARTIALLY_PAID') {
    const amount = capturedTotal(shop);
    await db.Order.update(order.id, { payment_status: 'paid', ...ref });
    const prior: any = (await db.PaymentCapture.filter({ order_id: order.id }, '-created_date', 1))[0] || null;
    if (prior?.status !== 'captured') {
      const record = {
        order_id: order.id,
        order_number: order.order_number || null,
        status: 'captured',
        mode: 'live',
        step: 'shopify_admin_sync',
        ...ref,
        captured_amount: amount,
        captured_at: new Date().toISOString(),
        attempts: Number(prior?.attempts || 0),
        note: 'Charged inside Shopify (not from the feed app). Synced by sync-shopify-payments.',
        updated_at: new Date().toISOString(),
      };
      if (prior?.id) await db.PaymentCapture.update(prior.id, record);
      else await db.PaymentCapture.create(record);
    }
    return { order: label, result: 'marked_paid', shopify_order: shop.name, amount };
  }

  if (financial === 'AUTHORIZED') {
    const auth = (shop.transactions || []).find((t: any) => t.kind === 'AUTHORIZATION' && t.status === 'SUCCESS');
    const expiresAt = auth?.authorizationExpiresAt ? Date.parse(auth.authorizationExpiresAt) : null;
    if (expiresAt && expiresAt < Date.now()) {
      return { order: label, result: 'hold_expired', shopify_order: shop.name,
        note: 'The card hold lapsed. Nothing can be captured now — collect payment another way.' };
    }
    return { order: label, result: 'still_authorized', shopify_order: shop.name };
  }

  return { order: label, result: 'no_change', shopify_order: shop.name, financial_status: financial };
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const body: any = await req.json().catch(() => ({}));

    // Allow (a) an admin/staff/owner session (Fulfillment screen, dashboard),
    // or (b) the scheduled workflow, which passes a scheduler token verified
    // against an app secret. Direct anonymous HTTP calls have neither and are
    // rejected — same pattern as low-stock-alert.
    let isStaff = false;
    try {
      const user = await base44.auth.me();
      if (user && ['admin', 'staff', 'owner'].includes(user.role)) isStaff = true;
      if (user && !['admin', 'staff', 'owner'].includes(user.role)) {
        return Response.json({ error: 'Only staff can trigger payment sync' }, { status: 403 });
      }
    } catch {
      // No authenticated user — must be a scheduled run; validate token below.
    }
    const expectedToken = secrets.get('SYNC_SHOPIFY_SCHEDULER_TOKEN');
    const isScheduled = !!expectedToken && body?.scheduler_token === expectedToken;
    if (!isStaff && !isScheduled) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!hasShopifyAccess()) {
      return Response.json({ error: 'No Shopify access configured (SHOPIFY_ADMIN_TOKEN or SHOPIFY_CLIENT_ID/SECRET)' }, { status: 500 });
    }

    const db = base44.asServiceRole.entities;

    let orders: any[];
    if (body.order_id) {
      const one: any = await db.Order.get(body.order_id).catch(() => null);
      if (!one) return Response.json({ error: 'Order not found' }, { status: 404 });
      orders = [one];
    } else {
      const recent: any[] = await db.Order.filter({}, '-created_date', 200);
      orders = recent.filter((o) =>
        o.payment_status !== 'paid' && (o.checkout_channel === 'shopify' || o.shopify_order_id));
    }

    const results = [];
    for (const order of orders) {
      try {
        results.push(await syncOne(db, order));
      } catch (e) {
        results.push({ order: order.order_number || order.id, result: 'error', error: (e as Error).message });
      }
    }

    return Response.json({
      checked: orders.length,
      marked_paid: results.filter((r) => r.result === 'marked_paid'),
      hold_expired: results.filter((r) => r.result === 'hold_expired'),
      still_authorized: results.filter((r) => r.result === 'still_authorized').length,
      errors: results.filter((r) => r.result === 'error'),
      results,
    });
  } catch (error) {
    console.error('sync-shopify-payments error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
