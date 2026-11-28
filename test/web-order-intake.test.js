import { describe, it, expect, afterEach } from 'vitest';
import { useFakeBase44, createClientFromRequest } from './fakes/base44-sdk.js';
import intake from '../base44/functions/intake-shopify-order/entry.ts';
import completePickTicket from '../base44/functions/complete-pick-ticket/entry.ts';
import captureLoadedOrder from '../base44/functions/capture-loaded-order/entry.ts';
import { useFakeShopify } from './fakes/shopify-admin.js';
import { jsonRequest } from './helpers.js';

// A Customer who buys on scrfeed.com (not through the app) still gets an
// Order and a Pick Ticket, so the yard can load it and the held card is
// charged the same way.
const knife = {
  id: 'p_knife', name: 'Case knife', category: 'equipment', price: 77.99,
  unit_of_measure: 'each', stock_quantity: 0, reserved_quantity: 0, is_active: true,
  track_stock: false, shopify_variant_id: '68445782769901',
};
const KEY = 'intake-secret';
const realEnv = globalThis.Deno.env.get;
afterEach(() => { globalThis.Deno.env.get = realEnv; });
globalThis.Deno.env.get = (n) => (n === 'SCR_INTAKE_KEY' ? KEY : realEnv(n));

const webOrder = (over = {}) => ({
  id: 19074691825901, name: '#1002', financial_status: 'authorized', fulfillment_status: null,
  source_name: 'web', cancelled_at: null, total_price: '77.99', subtotal_price: '77.99',
  email: 'buyer@example.test', note_attributes: [], shipping_lines: [],
  line_items: [{ variant_id: 68445782769901, quantity: 1, title: 'Case knife', variant_title: null, price: '77.99' }],
  ...over,
});
const post = (body, key = KEY) => intake(new Request('https://scr.test/fn', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-intake-key': key }, body: JSON.stringify(body),
}));
const setKey = () => { globalThis.Deno.env.get = (n) => (n === 'SCR_INTAKE_KEY' ? KEY : realEnv(n)); };

describe('web orders become Pick Tickets', () => {
  it('a card-held web order gets an Order and an open Pick Ticket linked to the Shopify order', async () => {
    setKey();
    const db = useFakeBase44({ products: [knife] });

    const res = await post(webOrder());
    const body = await res.json();

    expect(body.status).toBe('created');
    const order = db.orders()[0];
    expect(order).toMatchObject({ shopify_order_id: '19074691825901', shopify_order_name: '#1002',
      checkout_channel: 'shopify', payment_status: 'unpaid', order_number: 'WEB-1002', total: 77.99 });
    expect(order.items[0]).toMatchObject({ product_id: 'p_knife', quantity: 1, unit_price: 77.99, shopify_variant_id: '68445782769901' });
    expect(db.tickets()[0]).toMatchObject({ order_id: order.id, status: 'open' });
    expect(db.tickets()[0].pick_items[0]).toMatchObject({ product_id: 'p_knife', requested_quantity: 1, line_status: 'pending' });
  });

  it('the same Shopify order arriving twice makes only one Pick Ticket', async () => {
    setKey();
    const db = useFakeBase44({ products: [knife] });

    await post(webOrder());
    const again = await (await post(webOrder())).json();

    expect(again.status).toBe('duplicate');
    expect(db.orders()).toHaveLength(1);
    expect(db.tickets()).toHaveLength(1);
  });

  it('an app order is linked to its Shopify order instead of getting a second ticket', async () => {
    setKey();
    const db = useFakeBase44({ products: [knife] });
    await createClientFromRequest().asServiceRole.entities.Order.create({
      order_number: 'ORD-ABC12345', status: 'ticket_generated', items: [], total: 77.99, checkout_channel: 'shopify',
    });

    const body = await (await post(webOrder({ note_attributes: [{ name: 'SCR order', value: 'ORD-ABC12345' }] }))).json();

    expect(body.status).toBe('linked');
    expect(db.orders()).toHaveLength(1);
    expect(db.orders()[0].shopify_order_id).toBe('19074691825901');
    expect(db.tickets()).toHaveLength(0);
  });

  it('counter sales and orders already paid or cancelled are left alone', async () => {
    setKey();
    const db = useFakeBase44({ products: [knife] });

    const pos = await (await post(webOrder({ source_name: 'pos', financial_status: 'paid', fulfillment_status: 'fulfilled' }))).json();
    const cancelled = await (await post(webOrder({ id: 2, cancelled_at: '2026-11-28T00:00:00Z' }))).json();

    expect(pos.status).toBe('skipped');
    expect(cancelled.status).toBe('skipped');
    expect(db.orders()).toHaveLength(0);
  });

  it('loading a web order on the truck charges its held card', async () => {
    const db = useFakeBase44({ products: [knife], users: [{ id: 'u_admin', role: 'admin', email: 'o@scr.test' }] });
    globalThis.Deno.env.get = (n) => ({ SCR_INTAKE_KEY: KEY, SHOPIFY_CAPTURE_ENABLED: 'on', SHOPIFY_ADMIN_TOKEN: 't' })[n] ?? realEnv(n);
    const shopify = useFakeShopify({ orders: [{ id: 'gid://shopify/Order/19074691825901', name: '#1002', authorized: 77.99,
      lines: [{ variant: '68445782769901', price: 77.99, qty: 1 }] }] });
    await post(webOrder());
    db.signIn({ id: 'u_staff', role: 'staff' });
    await completePickTicket(jsonRequest({ ticket_id: db.tickets()[0].id,
      verified_items: [{ product_id: 'p_knife', verified_quantity: 1 }] }));
    db.signIn({ id: 'u_admin', role: 'admin', email: 'o@scr.test' });

    const body = await (await captureLoadedOrder(jsonRequest({ order_id: db.orders()[0].id }))).json();

    expect(body).toMatchObject({ status: 'captured', captured_amount: 77.99, shopify_order: '#1002' });
    expect(shopify.order('gid://shopify/Order/19074691825901').fulfilled).toBe(true);
  });

  it('refuses a request without the intake key', async () => {
    setKey();
    const db = useFakeBase44({ products: [knife] });

    const res = await post(webOrder(), 'wrong');

    expect(res.status).toBe(403);
    expect(db.orders()).toHaveLength(0);
  });
});
