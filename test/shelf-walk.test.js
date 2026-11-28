import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import { jsonRequest } from './helpers.js';
import spotHandler, { normalizeCode, labelUrl } from '../base44/functions/shelf-spot/entry.ts';
import photoHandler, { normalizeVision, statusFromCount } from '../base44/functions/shelf-photo-check/entry.ts';
import countHandler, { buildWalk } from '../base44/functions/submit-count/entry.ts';

const staff = { id: 'u1', role: 'staff', email: 'yard@scr.test', location: 'fort_myers' };
const owner = { id: 'u9', role: 'owner', email: 'al@scr.test', location: 'both' };
const hay = { id: 'hay1', name: 'Coastal Premium 2S', shopify_variant_id: '111111111', unit_of_measure: 'bale' };
const spray = { id: 'fly1', name: 'Fly spray 32oz', shopify_variant_id: '222222222', unit_of_measure: 'each' };
const spotHay = {
  id: 'spot_h', company: 'scr', code: 'FM-HAY-1', location: 'fort_myers', label: 'Hay barn stack 1', kind: 'hay_stack', active: true,
  products: [{ product_id: 'hay1', name: 'Coastal Premium 2S', unit_of_measure: 'bale', full_qty: 120, low_at: 20 }],
};
const spotShelf = {
  id: 'spot_s', company: 'scr', code: 'FM-A3-S2', location: 'fort_myers', label: 'Aisle 3 shelf 2', kind: 'shelf', active: true,
  products: [{ product_id: 'fly1', name: 'Fly spray 32oz', full_qty: 24, low_at: 4 }],
};

function seed(db) {
  // The fake only knows a few tables; add the new ones as rows through create.
  return db;
}

describe('shelf spot codes are fixed records', () => {
  it('accepts a label code or a scanned label link, and nothing else', () => {
    expect(normalizeCode('fm-hay-1')).toBe('FM-HAY-1');
    expect(normalizeCode('https://app.scrfeed.com/s/FM-A3-S2')).toBe('FM-A3-S2');
    expect(normalizeCode('hello world')).toBeNull();
    expect(normalizeCode('')).toBeNull();
  });
  it('prints the label as a fixed link', () => {
    expect(labelUrl('FM-HAY-1')).toBe('https://app.scrfeed.com/s/FM-HAY-1');
  });
});

describe('shelf-spot function', () => {
  it('returns where you are and what belongs there, staff only', async () => {
    const db = useFakeBase44({ user: { id: 'c1', role: 'customer' } });
    await db.entities.ShelfSpot.create(spotHay);
    expect((await spotHandler(jsonRequest({ action: 'get', code: 'FM-HAY-1' }))).status).toBe(403);
    db.signIn(staff);
    const res = await spotHandler(jsonRequest({ action: 'get', code: 'fm-hay-1' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.spot).toMatchObject({ code: 'FM-HAY-1', location: 'fort_myers', kind: 'hay_stack' });
    expect(body.spot.products[0].product_id).toBe('hay1');
  });
  it('answers unknown for a code that is not on file, never a guess', async () => {
    useFakeBase44({ user: staff });
    const res = await spotHandler(jsonRequest({ action: 'get', code: 'FM-NOPE-9' }));
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ kind: 'unknown' });
  });
  it('lets only admin or owner save a spot, and refuses a code that is taken', async () => {
    const db = useFakeBase44({ user: staff, products: [hay] });
    const save = (spot) => spotHandler(jsonRequest({ action: 'save', spot }));
    expect((await save({ code: 'FM-HAY-1', location: 'fort_myers', label: 'x', kind: 'hay_stack', products: [] })).status).toBe(403);
    db.signIn(owner);
    const ok = await save({ code: 'FM-HAY-1', location: 'fort_myers', label: 'Hay barn stack 1', kind: 'hay_stack', products: [{ product_id: 'hay1', full_qty: 120, low_at: 20 }] });
    expect(ok.status).toBe(200);
    const saved = (await ok.json()).spot;
    expect(saved.products[0]).toMatchObject({ product_id: 'hay1', name: 'Coastal Premium 2S', unit_of_measure: 'bale' });
    const dup = await save({ code: 'FM-HAY-1', location: 'fort_myers', label: 'other', kind: 'shelf', products: [] });
    expect(dup.status).toBe(409);
  });
});

describe('photo check: AI only suggests, numbers decide', () => {
  it('works the status out from the count when there is one', () => {
    expect(statusFromCount(0, 20)).toBe('empty');
    expect(statusFromCount(20, 20)).toBe('low');
    expect(statusFromCount(42, 20)).toBe('in_stock');
  });
  it('keeps only the products that belong to the spot and cleans bad answers', () => {
    const out = normalizeVision(spotShelf, {
      items: [
        { ref: 1, status: 'in_stock', visible_count: 3 },
        { ref: 7, status: 'in_stock', visible_count: 99 }, // not on this shelf: dropped
      ],
    });
    expect(out).toEqual([{ product_id: 'fly1', name: 'Fly spray 32oz', ai_status: 'low', ai_qty: 3 }]);
    const unsure = normalizeVision(spotShelf, { items: [{ ref: 1, status: 'banana', visible_count: -2.5 }] });
    expect(unsure[0]).toMatchObject({ ai_status: 'cant_see', ai_qty: null });
    expect(normalizeVision(spotShelf, null)[0]).toMatchObject({ ai_status: 'cant_see', ai_qty: null });
  });
  it('sends the photo and the spot list to the AI and stores nothing', async () => {
    const db = useFakeBase44({ user: staff });
    await db.entities.ShelfSpot.create(spotHay);
    const llm = vi.fn(async () => ({ items: [{ ref: 1, status: 'in_stock', visible_count: 42 }], notes: 'stack is neat' }));
    db.integrations.Core.InvokeLLM = llm;
    const res = await photoHandler(jsonRequest({ code: 'FM-HAY-1', photo_url: 'https://files.test/hay.jpg' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.suggestions).toEqual([{ product_id: 'hay1', name: 'Coastal Premium 2S', ai_status: 'in_stock', ai_qty: 42 }]);
    expect(body.confirm_required).toBe(true);
    const call = llm.mock.calls[0][0];
    expect(call.file_urls).toEqual(['https://files.test/hay.jpg']);
    expect(call.prompt).toMatch(/bales/i);
    expect(db.rows('ShelfWalk')).toHaveLength(0);
  });
  it('refuses a photo that is not an uploaded file link', async () => {
    const db = useFakeBase44({ user: staff });
    await db.entities.ShelfSpot.create(spotHay);
    const res = await photoHandler(jsonRequest({ code: 'FM-HAY-1', photo_url: 'javascript:alert(1)' }));
    expect(res.status).toBe(400);
  });
});

describe('confirmed walk becomes a count', () => {
  it('records AI vs confirmed for every line and marks what staff changed', () => {
    const walk = buildWalk({
      me: staff, company: 'scr', location: 'fort_myers', spot: spotHay, photo_url: 'https://files.test/h.jpg', is_test: false, now: '2026-11-28T20:00:00Z',
      lines: [{ product_id: 'hay1', name: 'Coastal Premium 2S', ai_status: 'in_stock', ai_qty: 42, status: 'in_stock', counted_qty: 40 }],
    });
    expect(walk).toMatchObject({ spot_code: 'FM-HAY-1', counted_by: 'yard@scr.test', counted_at: '2026-11-28T20:00:00Z' });
    expect(walk.lines[0]).toMatchObject({ counted_qty: 40, ai_qty: 42, changed_from_ai: true });
  });

  beforeEach(() => {
    globalThis.Deno = { env: { get: (n) => ({ SCR_COUNT_KEY: 'k', SCR_COUNT_WEBHOOK: 'https://n8n.test/hook' }[n]) } };
  });

  it('sends confirmed numbers for approval, keeps status-only lines as shelf flags, and logs the walk', async () => {
    const db = useFakeBase44({ user: staff, products: [hay, spray] });
    await db.entities.ShelfSpot.create(spotHay);
    const fetchSpy = vi.fn(async () => Response.json({ ok: true, session_code: 'CNT-9', matched: 0, waiting: 1 }));
    globalThis.fetch = fetchSpy;
    const res = await countHandler(jsonRequest({
      location: 'fort_myers', spot_code: 'FM-HAY-1', photo_url: 'https://files.test/h.jpg',
      lines: [
        { product_id: 'hay1', counted_qty: 40, ai_qty: 42, ai_status: 'in_stock', status: 'in_stock' },
        { product_id: 'fly1', counted_qty: null, ai_status: 'empty', status: 'empty' },
      ],
    }));
    expect(res.status).toBe(200);
    const sent = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(sent.location_key).toBe('fort_myers');
    expect(sent.lines).toEqual([expect.objectContaining({ shopify_variant_id: '111111111', counted_qty: 40 })]);
    const walks = db.rows('ShelfWalk');
    expect(walks).toHaveLength(1);
    expect(walks[0]).toMatchObject({ session_code: 'CNT-9', spot_code: 'FM-HAY-1', counted_by: 'yard@scr.test' });
    expect(walks[0].lines.find((l) => l.product_id === 'fly1')).toMatchObject({ status: 'empty', counted_qty: null });
  });

  it('logs a walk with only shelf flags without bothering the approver', async () => {
    const db = useFakeBase44({ user: staff, products: [spray] });
    globalThis.fetch = vi.fn();
    const res = await countHandler(jsonRequest({ location: 'fort_myers', lines: [{ product_id: 'fly1', counted_qty: null, status: 'low' }] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ session_code: null, flagged: 1 });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(db.rows('ShelfWalk')).toHaveLength(1);
  });

  it('holds LaBelle counts until the approval workflow can read LaBelle stock', async () => {
    useFakeBase44({ user: owner, products: [hay] });
    globalThis.fetch = vi.fn();
    const res = await countHandler(jsonRequest({ location: 'labelle', lines: [{ product_id: 'hay1', counted_qty: 5 }] }));
    expect(res.status).toBe(409);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('lets the owner count too', async () => {
    useFakeBase44({ user: owner, products: [hay] });
    globalThis.fetch = vi.fn(async () => Response.json({ ok: true, session_code: 'CNT-2', matched: 1, waiting: 0 }));
    const res = await countHandler(jsonRequest({ lines: [{ product_id: 'hay1', counted_qty: 5 }] }));
    expect(res.status).toBe(200);
  });
});
