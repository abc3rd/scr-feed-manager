import { describe, it, expect, vi } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import { jsonRequest } from './helpers.js';
import handler, { planAvailability, customerView } from '../base44/functions/availability/entry.ts';

const now = '2026-11-28T15:00:00.000Z';
const hours = (h) => new Date(Date.parse(now) + h * 3600000).toISOString();

describe('planAvailability works for one store or many', () => {
  it('one store: shelf first, then the dock, then the next truck, split with when each part is ready', () => {
    const plan = planAvailability({
      home: 'fort_myers', now, transferHours: 24,
      lines: [{ product_id: 'fly', name: 'Fly spray', qty: 10 }],
      sources: [
        { product_id: 'fly', kind: 'supplier_truck', location: 'fort_myers', qty: 24, eta: hours(72) },
        { product_id: 'fly', kind: 'on_hand', location: 'fort_myers', qty: 3 },
        { product_id: 'fly', kind: 'receiving', location: 'fort_myers', qty: 4, eta: hours(2) },
      ],
    });
    const line = plan.lines[0];
    expect(line.parts.map((p) => [p.kind, p.qty])).toEqual([['on_hand', 3], ['receiving', 4], ['supplier_truck', 3]]);
    expect(line.short).toBe(0);
    expect(line.ready_at).toBe(hours(72));
    expect(plan.orderable).toBe(true);
    expect(plan.split).toBe(true);
  });

  it('two stores: the other store is one more source, counted after the move between stores', () => {
    const plan = planAvailability({
      home: 'fort_myers', now, transferHours: 24,
      lines: [{ product_id: 'fly', qty: 2 }],
      sources: [
        { product_id: 'fly', kind: 'on_hand', location: 'labelle', qty: 5 },
        { product_id: 'fly', kind: 'supplier_truck', location: 'fort_myers', qty: 24, eta: hours(96) },
      ],
    });
    expect(plan.lines[0].parts).toEqual([{ kind: 'on_hand', location: 'labelle', qty: 2, ready_at: hours(24), needs_move: true }]);
    expect(plan.legs).toEqual([{ kind: 'on_hand', location: 'labelle', needs_move: true, ready_at: hours(24), items: [{ product_id: 'fly', qty: 2 }] }]);
  });

  it('never promises more than is really coming', () => {
    const plan = planAvailability({
      home: 'labelle', now, lines: [{ product_id: 'hay', qty: 50 }],
      sources: [{ product_id: 'hay', kind: 'on_hand', location: 'labelle', qty: 20 }],
    });
    expect(plan.lines[0]).toMatchObject({ short: 30, status: 'not_enough' });
    expect(plan.orderable).toBe(false);
  });

  it('ignores stock that is negative, cancelled or already overdue on a truck that never came', () => {
    const plan = planAvailability({
      home: 'fort_myers', now, lines: [{ product_id: 'x', qty: 1 }],
      sources: [
        { product_id: 'x', kind: 'on_hand', location: 'fort_myers', qty: -4 },
        { product_id: 'x', kind: 'supplier_truck', location: 'fort_myers', qty: 5, eta: hours(-48) },
      ],
    });
    expect(plan.lines[0].status).toBe('not_enough');
  });

  it('says it cannot tell when the store stock could not be read, instead of guessing', () => {
    const plan = planAvailability({ home: 'fort_myers', now, lines: [{ product_id: 'x', qty: 1 }], sources: [], unknown: ['x'] });
    expect(plan.lines[0].status).toBe('unknown');
    expect(plan.orderable).toBe(false);
  });
});

describe('what a customer sees', () => {
  it('shows in stock or a ready date, never a count', () => {
    const plan = planAvailability({
      home: 'fort_myers', now,
      lines: [{ product_id: 'a', qty: 1 }, { product_id: 'b', qty: 2 }],
      sources: [
        { product_id: 'a', kind: 'on_hand', location: 'fort_myers', qty: 9 },
        { product_id: 'b', kind: 'supplier_truck', location: 'fort_myers', qty: 30, eta: '2026-12-01T14:00:00.000Z' },
      ],
    });
    const view = customerView(plan);
    expect(view.lines).toEqual([
      { product_id: 'a', status: 'in_stock', ready_by: null },
      { product_id: 'b', status: 'arrives', ready_by: '2026-12-01' },
    ]);
    expect(JSON.stringify(view)).not.toMatch(/"qty"|30|9/);
    expect(view.ready_by).toBe('2026-12-01');
  });
});

describe('availability function', () => {
  it('counts incoming stock entered by staff and gives signed-out shoppers only the customer view', async () => {
    const db = useFakeBase44({ products: [{ id: 'fly', name: 'Fly spray', shopify_variant_id: '222' }] });
    await db.entities.StockIncoming.create({ company: 'scr', product_id: 'fly', location: 'fort_myers', kind: 'supplier_truck', quantity: 12, eta: '2099-01-02T12:00:00Z', status: 'expected' });
    globalThis.Deno = { env: { get: () => undefined } };
    globalThis.fetch = vi.fn();
    const res = await handler(jsonRequest({ location: 'fort_myers', items: [{ product_id: 'fly', quantity: 2 }] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.lines[0]).toEqual({ product_id: 'fly', status: 'unknown', ready_by: null });
    expect(body.shopify).toBe('not_set_up');
    expect(body.plan).toBeUndefined();
  });

  it('gives staff the full plan from Shopify store stock plus incoming', async () => {
    const db = useFakeBase44({ user: { id: 'u1', role: 'staff', email: 'y@scr.test' }, products: [{ id: 'fly', name: 'Fly spray', shopify_variant_id: '222' }] });
    await db.entities.StockIncoming.create({ company: 'scr', product_id: 'fly', location: 'fort_myers', kind: 'receiving', quantity: 4, eta: '2099-01-01T12:00:00Z', status: 'expected' });
    globalThis.Deno = { env: { get: (n) => ({ SHOPIFY_ADMIN_TOKEN: 'tok' }[n]) } };
    globalThis.fetch = vi.fn(async () => Response.json({ data: { nodes: [{ id: 'gid://shopify/ProductVariant/222', inventoryItem: { inventoryLevels: { nodes: [
      { location: { id: 'gid://shopify/Location/96752337133' }, quantities: [{ name: 'available', quantity: 1 }] },
      { location: { id: 'gid://shopify/Location/96752304365' }, quantities: [{ name: 'available', quantity: 6 }] },
    ] } } }] } }));
    const res = await handler(jsonRequest({ location: 'fort_myers', items: [{ product_id: 'fly', quantity: 3 }] }));
    const body = await res.json();
    expect(body.shopify).toBe('ok');
    expect(body.plan.lines[0].parts.map((p) => [p.kind, p.location, p.qty])).toEqual([
      ['on_hand', 'fort_myers', 1], ['on_hand', 'labelle', 2],
    ]);
  });
});
