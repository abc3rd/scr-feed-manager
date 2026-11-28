import { describe, it, expect, afterEach } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import { useFakeShopify } from './fakes/shopify-admin.js';
import { jsonRequest } from './helpers.js';
import checkout from '../base44/functions/create-checkout-session/entry.ts';
import completePickTicket from '../base44/functions/complete-pick-ticket/entry.ts';
import captureLoadedOrder from '../base44/functions/capture-loaded-order/entry.ts';

// Loaded on the truck = charge the held card for what was loaded.
const pellet = {
  id: 'p_pellet', name: 'Tribute Kalm N EZ', category: 'feed', price: 25,
  unit_of_measure: 'bag', stock_quantity: 0, reserved_quantity: 0, is_active: true,
  track_stock: false, shopify_variant_id: '111',
};
const hay = {
  id: 'p_hay', name: 'Coastal hay', category: 'hay', price: 10,
  unit_of_measure: 'bale', stock_quantity: 0, reserved_quantity: 0, is_active: true,
  track_stock: false, shopify_variant_id: '222',
};
const admin = { id: 'u_admin', role: 'admin', email: 'owner@scr.test' };
const SHOPIFY_ORDER = 'gid://shopify/Order/9001';

const realEnv = globalThis.Deno.env.get;
function setEnv(vars) {
  globalThis.Deno.env.get = (name) => (name in vars ? vars[name] : realEnv(name));
}
afterEach(() => { globalThis.Deno.env.get = realEnv; });

const LIVE = { SHOPIFY_CAPTURE_ENABLED: 'on', SHOPIFY_ADMIN_TOKEN: 'shpat_test' };

// A Customer orders 2 bags + 10 bales ($150), pays in Shopify (card held),
// and a Yard Worker loads `loaded` of each line onto the truck.
async function loadOrder({ loaded = { p_pellet: 2, p_hay: 10 }, taxRate = 0 } = {}) {
  const db = useFakeBase44({ products: [pellet, hay], users: [admin] });
  const placed = await (await checkout(jsonRequest({ items: [
    { product_id: 'p_pellet', quantity: 2 },
    { product_id: 'p_hay', quantity: 10 },
  ] }))).json();
  const authorized = +(150 * (1 + taxRate)).toFixed(2);
  const shopify = useFakeShopify({ orders: [{
    id: SHOPIFY_ORDER, name: '#1003', taxRate, authorized,
    attributes: [{ key: 'SCR order', value: placed.order_number }],
    lines: [{ variant: '111', price: 25, qty: 2 }, { variant: '222', price: 10, qty: 10 }],
  }] });
  db.signIn({ id: 'u_staff', role: 'staff' });
  await completePickTicket(jsonRequest({
    ticket_id: db.tickets()[0].id,
    verified_items: Object.entries(loaded).map(([product_id, verified_quantity]) => ({ product_id, verified_quantity })),
  }));
  db.signIn(admin);
  return { db, shopify, orderId: placed.order_id };
}

const run = async (orderId) => {
  const res = await captureLoadedOrder(jsonRequest({ order_id: orderId }));
  return { status: res.status, body: await res.json() };
};

describe('loaded on the truck charges the held card', () => {
  it('while switched off, logs what it would charge and touches nothing in Shopify', async () => {
    const { db, shopify, orderId } = await loadOrder();
    setEnv({ SHOPIFY_ADMIN_TOKEN: 'shpat_test' });

    const { body } = await run(orderId);

    expect(body.status).toBe('dry_run');
    expect(body.would_capture).toBe(150);
    expect(shopify.writes()).toEqual([]);
    expect(shopify.order(SHOPIFY_ORDER).captured).toBe(0);
    expect(db.captures()).toHaveLength(1);
    expect(db.captures()[0].status).toBe('dry_run');
    expect(db.orders()[0].payment_status).toBe('unpaid');
  });

  it('with no Shopify token set, still logs a dry run and makes no Shopify calls at all', async () => {
    const { db, shopify, orderId } = await loadOrder();

    const { body } = await run(orderId);

    expect(body.status).toBe('dry_run');
    expect(shopify.calls()).toEqual([]);
    expect(db.captures()[0].status).toBe('dry_run');
  });

  it('a full load charges the hold once, tax included, and marks the Shopify order fulfilled', async () => {
    const { db, shopify, orderId } = await loadOrder({ taxRate: 0.065 });
    setEnv(LIVE);

    const { body } = await run(orderId);

    expect(body.status).toBe('captured');
    expect(body.captured_amount).toBe(159.75);
    expect(shopify.order(SHOPIFY_ORDER).captured).toBe(159.75);
    expect(shopify.order(SHOPIFY_ORDER).fulfilled).toBe(true);
    expect(shopify.writes().map((w) => w.name)).toEqual(['Capture', 'Fulfill']);
    expect(db.orders()[0].payment_status).toBe('paid');
    expect(db.orders()[0].shopify_order_name).toBe('#1003');
    expect(db.captures()[0]).toMatchObject({ status: 'captured', captured_amount: 159.75, authorized_amount: 159.75 });
  });

  it('a short pick charges only what was loaded and puts the rest back in Shopify stock', async () => {
    const { db, shopify, orderId } = await loadOrder({ loaded: { p_pellet: 2, p_hay: 7 } });
    setEnv(LIVE);

    const { body } = await run(orderId);

    expect(body.status).toBe('captured');
    expect(body.captured_amount).toBe(120);
    expect(shopify.restocked()).toEqual([{ variant: '222', quantity: 3 }]);
    expect(shopify.order(SHOPIFY_ORDER).captured).toBe(120);
    expect(db.captures()[0].lines.find((l) => l.variant === '222')).toMatchObject({ ordered: 10, loaded: 7 });
  });

  it('never charges the same order twice', async () => {
    const { db, shopify, orderId } = await loadOrder();
    setEnv(LIVE);

    await run(orderId);
    const { body } = await run(orderId);

    expect(body.status).toBe('already_captured');
    expect(shopify.writes().filter((w) => w.name === 'Capture')).toHaveLength(1);
    expect(db.captures()).toHaveLength(1);
  });

  it('a refused charge is logged and emailed to admins, and is not retried on its own', async () => {
    const { db, orderId } = await loadOrder();
    const shopify = useFakeShopify({ failCapture: 'Card declined', orders: [{
      id: SHOPIFY_ORDER, name: '#1003', authorized: 150,
      attributes: [{ key: 'SCR order', value: db.orders()[0].order_number }],
      lines: [{ variant: '111', price: 25, qty: 2 }, { variant: '222', price: 10, qty: 10 }],
    }] });
    setEnv(LIVE);

    const first = await run(orderId);
    const again = await run(orderId);

    expect(first.body).toMatchObject({ status: 'failed', step: 'capture', error: 'Card declined' });
    expect(again.body.status).toBe('failed');
    expect(shopify.writes().filter((w) => w.name === 'Capture')).toHaveLength(1);
    expect(db.captures()[0]).toMatchObject({ status: 'failed', step: 'capture' });
    expect(db.orders()[0].payment_status).toBe('unpaid');
    expect(db.emails()).toHaveLength(1);
    expect(db.emails()[0].to).toBe('owner@scr.test');
    expect(db.emails()[0].subject).toMatch(/NOT charged/);
  });

  it('does nothing until every Pick Ticket on the order is loaded', async () => {
    const db = useFakeBase44({ products: [pellet], users: [admin] });
    const placed = await (await checkout(jsonRequest({ items: [{ product_id: 'p_pellet', quantity: 1 }] }))).json();
    const shopify = useFakeShopify();
    db.signIn(admin);
    setEnv(LIVE);

    const { body } = await run(placed.order_id);

    expect(body.status).toBe('skipped');
    expect(shopify.calls()).toEqual([]);
    expect(db.captures()).toEqual([]);
  });

  it('a loaded order with no matching Shopify hold is flagged, not charged', async () => {
    const { db, orderId } = await loadOrder();
    useFakeShopify({ orders: [] });
    setEnv(LIVE);

    const { body } = await run(orderId);

    expect(body).toMatchObject({ status: 'failed', step: 'find_order' });
    expect(db.emails()).toHaveLength(1);
  });

  it('works with a Shopify app key (client ID and secret) instead of a fixed token', async () => {
    const { shopify, orderId } = await loadOrder();
    setEnv({ SHOPIFY_CAPTURE_ENABLED: 'on', SHOPIFY_CLIENT_ID: 'cid', SHOPIFY_CLIENT_SECRET: 'good-secret' });

    const { body } = await run(orderId);

    expect(body.status).toBe('captured');
    expect(shopify.calls().find((c) => c.name === 'Capture').token).toBe('shpat_minted');
  });

  it('a wrong app key is reported, and nothing is charged', async () => {
    const { db, shopify, orderId } = await loadOrder();
    setEnv({ SHOPIFY_CAPTURE_ENABLED: 'on', SHOPIFY_CLIENT_ID: 'cid', SHOPIFY_CLIENT_SECRET: 'bad' });

    const { body } = await run(orderId);

    expect(body).toMatchObject({ status: 'failed', step: 'shopify_sign_in' });
    expect(shopify.writes()).toEqual([]);
    expect(db.emails()).toHaveLength(1);
  });

  it('only staff can trigger a charge', async () => {
    const { db, shopify, orderId } = await loadOrder();
    db.signIn({ id: 'u_cust', role: 'customer' });
    setEnv(LIVE);

    const { status } = await run(orderId);

    expect(status).toBe(403);
    expect(shopify.calls()).toEqual([]);
  });
});
