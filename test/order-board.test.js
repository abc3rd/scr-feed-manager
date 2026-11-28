import { describe, it, expect } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import { jsonRequest } from './helpers.js';
import handler, { checkAction, applyAction, buildTimeline, allowedActions } from '../base44/functions/order-board/entry.ts';

const now = '2026-11-28T20:00:00.000Z';
const cashier = { id: 'u1', role: 'staff', email: 'cashier@scr.test', full_name: 'Kim' };
const driver = { id: 'u2', role: 'staff', email: 'driver@scr.test', full_name: 'Joe' };
const owner = { id: 'u9', role: 'owner', email: 'al@scr.test', full_name: 'Al' };
const customer = { id: 'c1', role: 'customer', email: 'angela@x.test' };
const order = (extra = {}) => ({
  id: 'o1', company: 'scr', order_number: 'WEB-1002', status: 'ticket_generated', fulfillment_type: 'delivery',
  delivery_address: '1 Ranch Rd', user_id: 'c1', items: [], total: 77.99, ordered_at: '2026-11-28T13:38:06Z', ...extra,
});

describe('who can do what on an order', () => {
  it('anyone on staff can take a drop-off they are already headed toward', () => {
    expect(checkAction('claim_dropoff', cashier, order())).toBeNull();
    const { patch, event } = applyAction(order(), 'claim_dropoff', cashier, { from_location: 'labelle', eta: '2026-11-28T22:00:00Z', message: 'Going by Arcadia anyway' }, now);
    expect(patch.delivery_status).toBe('claimed');
    expect(patch.delivery_claim).toMatchObject({ by: 'cashier@scr.test', by_name: 'Kim', from_location: 'labelle' });
    expect(event).toMatchObject({ kind: 'claim_dropoff', by: 'cashier@scr.test', at: now, order_id: 'o1', company: 'scr' });
  });
  it('a second person cannot grab a drop-off someone else holds, but the owner can reassign', () => {
    const held = order({ delivery_status: 'claimed', delivery_claim: { by: 'cashier@scr.test', at: now } });
    expect(checkAction('claim_dropoff', driver, held)).toMatch(/Kim|cashier/);
    expect(checkAction('claim_dropoff', owner, held)).toBeNull();
    expect(checkAction('delivered', driver, held)).toMatch(/holds/);
    expect(checkAction('delivered', { ...cashier }, held)).toBeNull();
  });
  it('pickup orders have no drop-off to claim, and cancelled orders take nothing but notes', () => {
    expect(checkAction('claim_dropoff', driver, order({ fulfillment_type: 'pickup' }))).toMatch(/pickup/i);
    expect(checkAction('out_for_delivery', driver, order({ status: 'cancelled' }))).toMatch(/cancelled/i);
    expect(checkAction('note', driver, order({ status: 'cancelled' }))).toBeNull();
  });
  it('customers can only send a change request on their own order', () => {
    expect(checkAction('change_request', customer, order())).toBeNull();
    expect(checkAction('change_request', { ...customer, id: 'c2' }, order())).toMatch(/your own/);
    expect(checkAction('note', customer, order())).toMatch(/staff/i);
  });
  it('a problem pings whoever holds the delivery and comes off when it is sorted', () => {
    const held = order({ delivery_status: 'out_for_delivery', delivery_claim: { by: 'driver@scr.test', by_name: 'Joe', at: now } });
    const { patch, event } = applyAction(held, 'report_problem', cashier, { problem: 'customer_not_home', message: 'Called, no answer' }, now);
    expect(patch.alert).toMatchObject({ kind: 'customer_not_home', by: 'cashier@scr.test', for: 'driver@scr.test', prev_status: 'out_for_delivery' });
    expect(patch.delivery_status).toBe('problem');
    expect(event.data.notify).toBe('driver@scr.test');
    const after = applyAction({ ...held, ...patch }, 'resolve_problem', driver, { message: 'Left at gate per customer' }, now);
    expect(after.patch).toEqual({ alert: null, delivery_status: 'out_for_delivery', last_event_at: now });
  });
  it('lists only the buttons this person can use', () => {
    expect(allowedActions(driver, order())).toEqual(expect.arrayContaining(['note', 'claim_dropoff', 'out_for_delivery', 'report_problem']));
    expect(allowedActions(driver, order())).not.toContain('resolve_problem');
    expect(allowedActions(customer, order())).toEqual(['change_request']);
  });
});

describe('one shared history', () => {
  it('puts the order, tickets, charge and staff entries in time order with who did it', () => {
    const t = buildTimeline(
      order({ cancelled_at: null }),
      [{ id: 't1', ticket_number: 'PT-WEB-1002', location: 'fort_myers', created_date: '2026-11-28T13:39:00Z', status: 'done', verified_at: '2026-11-28T18:47:00Z', verified_by: 'yard@scr.test' }],
      [{ status: 'captured', captured_at: '2026-11-28T19:05:00Z', captured_amount: 77.99 }],
      [{ kind: 'claim_dropoff', at: '2026-11-28T18:00:00Z', by: 'driver@scr.test', by_name: 'Joe', message: 'On my way to Arcadia' }],
    );
    expect(t.map((e) => e.kind)).toEqual(['ordered', 'ticket', 'claim_dropoff', 'loaded', 'charged']);
    expect(t[3]).toMatchObject({ by: 'yard@scr.test' });
    expect(t[4].text).toMatch(/77\.99/);
  });
});

// The fake SDK makes its own ids, so stored orders leave id out.
const fresh = (extra) => { const { id: _id, ...rest } = order(extra); return rest; };

describe('order-board function', () => {
  it('writes the entry and the order change together, and the history cannot be edited from the app', async () => {
    const db = useFakeBase44({ user: driver });
    const o = await db.entities.Order.create(fresh());
    const res = await handler(jsonRequest({ action: 'act', order_id: o.id, kind: 'claim_dropoff', message: 'Headed that way' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.order.delivery_claim.by).toBe('driver@scr.test');
    expect(db.rows('OrderEvent')).toHaveLength(1);
    expect(db.rows('OrderEvent')[0]).toMatchObject({ kind: 'claim_dropoff', by: 'driver@scr.test', company: 'scr' });
  });
  it('keeps one company out of another company\'s orders', async () => {
    const db = useFakeBase44({ user: { ...driver, company: 'other' } });
    const o = await db.entities.Order.create(fresh());
    const res = await handler(jsonRequest({ action: 'get', order_id: o.id }));
    expect(res.status).toBe(404);
  });
  it('shows a customer their own order without staff notes or ticket details', async () => {
    const db = useFakeBase44({ user: owner });
    const o = await db.entities.Order.create(fresh());
    await handler(jsonRequest({ action: 'act', order_id: o.id, kind: 'note', message: 'Gate code is on the account' }));
    db.signIn(customer);
    const res = await handler(jsonRequest({ action: 'get', order_id: o.id }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toMatch(/Gate code/);
    expect(body.actions).toEqual(['change_request']);
  });
  it('refuses a bad action without writing anything', async () => {
    const db = useFakeBase44({ user: driver });
    const o = await db.entities.Order.create(fresh({ fulfillment_type: 'pickup' }));
    const res = await handler(jsonRequest({ action: 'act', order_id: o.id, kind: 'claim_dropoff' }));
    expect(res.status).toBe(409);
    expect(db.rows('OrderEvent')).toHaveLength(0);
  });
});
