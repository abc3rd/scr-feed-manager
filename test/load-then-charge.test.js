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
});
