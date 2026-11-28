import { describe, it, expect } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import receipt, { customerNumber, newReceiptToken } from '../base44/functions/order-receipt/entry.ts';
import { jsonRequest } from './helpers.js';

// A Receipt is the cloud copy of an Order a Customer keeps: order number,
// customer number, and for each line the product, its price and its Product QR,
// so scanning a line on an old receipt reorders (or shares) that exact product.
const hay = {
  id: 'p_hay', name: 'Floralta round bale', price: 78.75, unit_of_measure: 'bale',
  shopify_handle: 'floralta-round-bale', shopify_variant_id: '111', is_active: true,
};
const order = (over = {}) => ({
  order_number: 'WEB-1002', status: 'completed', payment_status: 'paid',
  customer_name: 'Angela M Lanier', customer_number: 'SCR-123456', receipt_token: 'TOKEN1234567890ABCDE',
  user_id: 'u_angela', ordered_at: '2026-11-28T13:38:06Z', fulfillment_type: 'pickup',
  delivery_address: '12 Secret Rd', subtotal: 157.5, discount_amount: 0, total: 157.5,
  items: [{ product_id: 'p_hay', name: 'Floralta round bale', quantity: 2, unit_price: 78.75, line_total: 157.5, shopify_variant_id: '111' }],
  ...over,
});

async function withOrders(orders, user = null) {
  const db = useFakeBase44({ user, products: [hay] });
  const { createClientFromRequest } = await import('./fakes/base44-sdk.js');
  const client = createClientFromRequest();
  for (const o of orders) {
    const created = await client.entities.Order.create(o);
    o.id = created.id;
  }
  return db;
}

describe('order-receipt', () => {
  it('opens a receipt by its token with no sign-in, one Product QR per line', async () => {
    await withOrders([order()]);
    const res = await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }));
    expect(res.status).toBe(200);
    const r = await res.json();
    expect(r).toMatchObject({ order_number: 'WEB-1002', customer_number: 'SCR-123456', customer_name: 'Angela M Lanier', total: 157.5 });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ name: 'Floralta round bale', quantity: 2, unit_price: 78.75, line_total: 157.5 });
    expect(r.lines[0].scan_url).toBe('https://savings.syncloudconnect.info/q/scr/p/p_hay?o=WEB-1002');
    expect(r.lines[0].qr_image).toContain('https://savings.syncloudconnect.info/q/scr/p/p_hay?o=WEB-1002');
    expect(r.lines[0].shop_url).toBe('https://scrfeed.com/variants/111');
    expect(r.reorder_url).toBe('https://scrfeed.com/cart/111:2');
  });

  it('never shows the delivery address, email or internal ids on a receipt', async () => {
    await withOrders([order()]);
    const r = await (await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }))).json();
    const text = JSON.stringify(r);
    expect(text).not.toContain('Secret Rd');
    expect(text).not.toContain('u_angela');
    expect(r.receipt_token).toBeUndefined();
  });

  it('refuses a wrong or too-short token', async () => {
    await withOrders([order()]);
    expect((await receipt(jsonRequest({ token: 'WRONGTOKEN0000000000' }))).status).toBe(404);
    expect((await receipt(jsonRequest({ token: '' }))).status).toBe(400);
  });

  it('a line with no matched product still points at that exact Shopify variant, never a search', async () => {
    await withOrders([order({ items: [{ product_id: 'shopify-variant-999', name: 'Odd item', quantity: 1, unit_price: 5, line_total: 5, shopify_variant_id: '999' }] })]);
    const r = await (await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }))).json();
    expect(r.lines[0].scan_url).toBe('https://scrfeed.com/variants/999');
    expect(JSON.stringify(r)).not.toContain('/search');
  });

  it('staff can open any order by id and get its receipt link; a token is made if missing', async () => {
    const db = await withOrders([order({ receipt_token: null })], { id: 's1', role: 'staff' });
    const res = await receipt(jsonRequest({ order_id: db.orders()[0].id }));
    expect(res.status).toBe(200);
    const r = await res.json();
    expect(r.receipt_path).toMatch(/^\/r\/[A-Z0-9]{20}$/);
    expect(db.orders()[0].receipt_token).toBe(r.receipt_path.slice(3));
  });

  it('a customer can open their own order by id, but not someone else\'s', async () => {
    const db = await withOrders([order(), order({ user_id: 'u_other', receipt_token: 'OTHERTOKEN0000000000' })], { id: 'u_angela', role: 'customer' });
    const [mine, theirs] = db.orders();
    expect((await receipt(jsonRequest({ order_id: mine.id }))).status).toBe(200);
    expect((await receipt(jsonRequest({ order_id: theirs.id }))).status).toBe(404);
  });

  it('no sign-in and no token gets nothing', async () => {
    const db = await withOrders([order()]);
    expect((await receipt(jsonRequest({ order_id: db.orders()[0].id }))).status).toBe(401);
  });
});

describe('customer number and receipt token', () => {
  it('customer number is SCR- plus the last six digits of the Shopify customer id', () => {
    expect(customerNumber('8823456123456')).toBe('SCR-123456');
    expect(customerNumber(null)).toBeNull();
  });
  it('receipt tokens are 20 easy-to-read characters and differ each time', () => {
    const a = newReceiptToken();
    expect(a).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{20}$/);
    expect(newReceiptToken()).not.toBe(a);
  });
});

describe('Shopify orders get a customer number and a receipt link', async () => {
  const intake = (await import('../base44/functions/intake-shopify-order/entry.ts')).default;
  const KEY = 'intake-secret';
  const realEnv = globalThis.Deno.env.get;
  const post = (body) => {
    globalThis.Deno.env.get = (n) => (n === 'SCR_INTAKE_KEY' ? KEY : realEnv(n));
    return intake(new Request('https://scr.test/fn', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-intake-key': KEY }, body: JSON.stringify(body),
    })).finally(() => { globalThis.Deno.env.get = realEnv; });
  };
  const webOrder = (over = {}) => ({
    id: 19074691825901, name: '#1002', financial_status: 'authorized', fulfillment_status: null,
    source_name: 'web', cancelled_at: null, total_price: '78.75', subtotal_price: '78.75',
    customer: { id: 8823456123456, first_name: 'Angela', last_name: 'Lanier' }, note_attributes: [], shipping_lines: [],
    line_items: [{ variant_id: 111, quantity: 1, title: 'Floralta round bale', price: '78.75' }],
    ...over,
  });

  it('a web order carries the customer number and a receipt token, and returns the receipt link', async () => {
    const db = useFakeBase44({ products: [hay] });
    const body = await (await post(webOrder())).json();
    expect(body.receipt_url).toBe(`https://app.scrfeed.com/r/${db.orders()[0].receipt_token}`);
    expect(db.orders()[0]).toMatchObject({ customer_number: 'SCR-123456', shopify_customer_id: '8823456123456' });
    expect(db.orders()[0].receipt_token).toMatch(/^[A-Z0-9]{20}$/);
  });

  it('an app order gets them when its Shopify order links up, and keeps them on a resend', async () => {
    const db = useFakeBase44({ products: [hay] });
    const { createClientFromRequest } = await import('./fakes/base44-sdk.js');
    await createClientFromRequest().entities.Order.create(order({ order_number: 'ORD-ABC12345', receipt_token: null, customer_number: null }));
    const shop = webOrder({ note_attributes: [{ name: 'SCR order', value: 'ORD-ABC12345' }] });
    const linked = await (await post(shop)).json();
    const first = db.orders()[0];
    expect(linked.receipt_url).toBe(`https://app.scrfeed.com/r/${first.receipt_token}`);
    expect(first.customer_number).toBe('SCR-123456');
    expect(first.receipt_token).toMatch(/^[A-Z0-9]{20}$/);
    await post(shop);
    expect(db.orders()[0].receipt_token).toBe(first.receipt_token);
  });
});

describe('receipt timestamps and the printed delivery copy', () => {
  async function seeded(user) {
    const db = useFakeBase44({ user, products: [hay] });
    const { createClientFromRequest } = await import('./fakes/base44-sdk.js');
    const c = createClientFromRequest();
    const o = await c.entities.Order.create(order({ fulfillment_type: 'delivery' }));
    await c.entities.PickTicket.create({ order_id: o.id, ticket_number: 'PT-WEB-1002', status: 'done', verified_at: '2026-11-28T18:47:00Z' });
    await c.entities.PaymentCapture.create({ order_id: o.id, status: 'captured', captured_at: '2026-11-28T18:48:00Z' });
    return db;
  }

  it('shows when it was ordered, loaded or picked up, and charged', async () => {
    await seeded(null);
    const r = await (await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }))).json();
    expect(r.timeline).toEqual([
      { step: 'ordered', at: '2026-11-28T13:38:06Z' },
      { step: 'delivered', at: '2026-11-28T18:47:00Z' },
      { step: 'charged', at: '2026-11-28T18:48:00Z' },
    ]);
  });

  it('staff opening the receipt get the delivery address and ticket numbers to print for the truck', async () => {
    await seeded({ id: 's1', role: 'staff' });
    const r = await (await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }))).json();
    expect(r.staff).toEqual({ delivery_address: '12 Secret Rd', ticket_numbers: ['PT-WEB-1002'] });
  });

  it('a customer or anyone with the link never gets the staff copy', async () => {
    await seeded({ id: 'u_x', role: 'customer' });
    const r = await (await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }))).json();
    expect(r.staff).toBeUndefined();
  });
});

describe('receipt QRs through the scan logger', () => {
  it('when the logger is switched on, each line QR goes through it with the order number', async () => {
    const realEnv = globalThis.Deno.env.get;
    globalThis.Deno.env.get = (n) => (n === 'SCAN_LOGGER_BASE' ? 'https://logger.test/' : realEnv(n));
    try {
      const db = useFakeBase44({ products: [hay] });
      const { createClientFromRequest } = await import('./fakes/base44-sdk.js');
      await createClientFromRequest().entities.Order.create(order());
      const r = await (await receipt(jsonRequest({ token: 'TOKEN1234567890ABCDE' }))).json();
      expect(r.lines[0].scan_url).toBe('https://logger.test/q/scr/p/p_hay?o=WEB-1002');
      expect(db.orders()).toHaveLength(1);
    } finally { globalThis.Deno.env.get = realEnv; }
  });
});
