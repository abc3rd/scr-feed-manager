import { describe, it, expect, afterEach } from 'vitest';
import { useFakeBase44, registerFunction } from './fakes/base44-sdk.js';
import { useFakeShopify } from './fakes/shopify-admin.js';
import { jsonRequest } from './helpers.js';
import intake from '../base44/functions/intake-shopify-order/entry.ts';
import completePickTicket from '../base44/functions/complete-pick-ticket/entry.ts';
import captureLoadedOrder from '../base44/functions/capture-loaded-order/entry.ts';
import cancelOrder from '../base44/functions/cancel-order/entry.ts';

// Picked up / Loaded charges the card in the same tap, and the Yard Worker
// sees the result. Cancel on a ticket releases the hold and closes the order.
registerFunction('capture-loaded-order', captureLoadedOrder);

const knife = {
  id: 'p_knife', name: 'Case knife', category: 'equipment', price: 77.99,
  unit_of_measure: 'each', stock_quantity: 0, reserved_quantity: 0, is_active: true,
  track_stock: false, shopify_variant_id: '555',
};
const SHOP_ID = 'gid://shopify/Order/1002';
const realEnv = globalThis.Deno.env.get;
afterEach(() => { globalThis.Deno.env.get = realEnv; });
const live = () => {
  globalThis.Deno.env.get = (n) => ({ SCR_INTAKE_KEY: 'k', SHOPIFY_CAPTURE_ENABLED: 'on', SHOPIFY_ADMIN_TOKEN: 't' })[n] ?? realEnv(n);
};

async function webOrderTicket() {
  const db = useFakeBase44({ products: [knife], users: [{ id: 'u_admin', role: 'admin', email: 'o@scr.test' }] });
  live();
  const shopify = useFakeShopify({ orders: [{ id: SHOP_ID, name: '#1002', authorized: 77.99,
    lines: [{ variant: '555', price: 77.99, qty: 1 }] }] });
  await intake(new Request('https://scr.test/fn', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-intake-key': 'k' },
    body: JSON.stringify({ id: 1002, name: '#1002', financial_status: 'authorized', source_name: 'web',
      total_price: '77.99', customer: { first_name: 'Angela', last_name: 'Lanier' },
      line_items: [{ variant_id: 555, quantity: 1, title: 'Case knife', price: '77.99' }] }),
  }));
  return { db, shopify, ticket: db.tickets()[0], order: db.orders()[0] };
}

describe('picked up / loaded', () => {
  it('charges the held card in the same tap and tells the Yard Worker', async () => {
    const { db, shopify, ticket } = await webOrderTicket();
    db.signIn({ id: 'u_staff', role: 'staff' });

    const res = await completePickTicket(jsonRequest({ ticket_id: ticket.id,
      verified_items: [{ product_id: 'p_knife', verified_quantity: 1 }] }));
    const body = await res.json();

    expect(body.order_status).toBe('completed');
    expect(body.charge).toMatchObject({ status: 'captured', captured_amount: 77.99 });
    expect(shopify.order(SHOP_ID).captured).toBe(77.99);
    expect(db.orders()[0].payment_status).toBe('paid');
  });

  it('an owner can hand over an order too', async () => {
    const { db, ticket } = await webOrderTicket();
    db.signIn({ id: 'u_owner', role: 'owner' });

    const body = await (await completePickTicket(jsonRequest({ ticket_id: ticket.id,
      verified_items: [{ product_id: 'p_knife', verified_quantity: 1 }] }))).json();

    expect(body.charge.status).toBe('captured');
  });

  it('a failed charge still closes the ticket and says the card was not charged', async () => {
    const { db, ticket } = await webOrderTicket();
    useFakeShopify({ failCapture: 'Card declined', orders: [{ id: SHOP_ID, name: '#1002', authorized: 77.99,
      lines: [{ variant: '555', price: 77.99, qty: 1 }] }] });
    db.signIn({ id: 'u_staff', role: 'staff' });

    const body = await (await completePickTicket(jsonRequest({ ticket_id: ticket.id,
      verified_items: [{ product_id: 'p_knife', verified_quantity: 1 }] }))).json();

    expect(db.tickets()[0].status).toBe('done');
    expect(body.charge).toMatchObject({ status: 'failed', error: 'Card declined' });
    expect(db.orders()[0].payment_status).toBe('unpaid');
  });

  it('web orders carry the customer name for the ticket', async () => {
    const { order } = await webOrderTicket();
    expect(order.customer_name).toBe('Angela Lanier');
  });
});

describe('cancel from the ticket', () => {
  it('releases the Shopify hold, cancels the order and its tickets', async () => {
    const { db, shopify, order } = await webOrderTicket();
    db.signIn({ id: 'u_staff', role: 'staff' });

    const body = await (await cancelOrder(jsonRequest({ order_id: order.id, confirm: true }))).json();

    expect(body).toMatchObject({ status: 'cancelled', shopify: 'hold_released' });
    expect(shopify.order(SHOP_ID).cancelled).toBe(true);
    expect(shopify.order(SHOP_ID).captured).toBe(0);
    expect(db.orders()[0].status).toBe('cancelled');
    expect(db.tickets()[0].status).toBe('cancelled');
  });

  it('does nothing without the on-screen confirm', async () => {
    const { db, shopify, order } = await webOrderTicket();
    db.signIn({ id: 'u_staff', role: 'staff' });

    const res = await cancelOrder(jsonRequest({ order_id: order.id }));

    expect(res.status).toBe(400);
    expect(shopify.writes()).toEqual([]);
    expect(db.orders()[0].status).not.toBe('cancelled');
  });

  it('will not cancel an order that was already handed over', async () => {
    const { db, shopify, order, ticket } = await webOrderTicket();
    db.signIn({ id: 'u_staff', role: 'staff' });
    await completePickTicket(jsonRequest({ ticket_id: ticket.id,
      verified_items: [{ product_id: 'p_knife', verified_quantity: 1 }] }));

    const res = await cancelOrder(jsonRequest({ order_id: order.id, confirm: true }));

    expect(res.status).toBe(409);
    expect(shopify.order(SHOP_ID).cancelled).toBeFalsy();
  });

  it('an app-only test order is cancelled without touching Shopify', async () => {
    const db = useFakeBase44({ products: [knife] });
    live();
    const shopify = useFakeShopify();
    const o = await db.rows && (await import('./fakes/base44-sdk.js')).createClientFromRequest()
      .asServiceRole.entities.Order.create({ order_number: 'ORD-TEST', status: 'ticket_generated', items: [], total: 5 });
    await (await import('./fakes/base44-sdk.js')).createClientFromRequest()
      .asServiceRole.entities.PickTicket.create({ order_id: o.id, status: 'open', pick_items: [] });
    db.signIn({ id: 'u_staff', role: 'staff' });

    const body = await (await cancelOrder(jsonRequest({ order_id: o.id, confirm: true }))).json();

    expect(body).toMatchObject({ status: 'cancelled', shopify: 'none' });
    expect(shopify.calls()).toEqual([]);
    expect(db.tickets()[0].status).toBe('cancelled');
  });

  it('customers cannot cancel from a ticket', async () => {
    const { db, order } = await webOrderTicket();
    db.signIn({ id: 'u_c', role: 'customer' });

    const res = await cancelOrder(jsonRequest({ order_id: order.id, confirm: true }));

    expect(res.status).toBe(403);
  });
});
