import { describe, it, expect } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import { jsonRequest } from './helpers.js';
import handler, {
  tokens, buildIndex, rankCandidates, decide, classify, matchWalk, normalizeRead, topBrands,
} from '../base44/functions/shelf-video-check/entry.ts';
import { pickFrames, sharpness, frameDiff } from '../src/lib/videoFrames.js';

const catalog = [
  { id: 'mh32', name: 'Mosquito Halt - 32 oz' },
  { id: 'mhgal', name: 'Mosquito Halt - Gallon' },
  { id: 'sm2', name: 'Supermask II Fly Mask Horse' },
  { id: 'sm2xl', name: 'Supermask II Fly mask XL size' },
  { id: 'syf', name: '2-1192 Syfrett Bull Feed 50#' },
  { id: 'tri', name: 'Tribute Opti-Ferm Equi-Lix 40# Tub' },
  { id: 'tub4', name: 'Tuff Flex Tubs - 4 Gallon' },
  { id: 'tub16', name: 'Tuff Flex Tubs - 16 Gallon' },
  { id: 'cm', name: 'Cowboy Magic Rosewater Shampoo 32oz' },
];
const staff = { id: 'u1', role: 'staff', email: 'yard@scr.test', location: 'labelle' };
const frame = (t, legible = 'clear') => ({ t, frame_url: `https://files.test/f${t}.jpg`, legible, count: null });

describe('label words', () => {
  it('reads sizes the way stores write them', () => {
    expect(tokens('Syfrett Bull Feed 50#')).toEqual(['syfrett', 'bull', 'feed', '50lb']);
    expect(tokens('50 LBS bag')).toEqual(['50lb']);
    expect(tokens('16 fl. oz')).toEqual(['16oz']);
    expect(tokens('Mosquito Halt - 32 oz')).toEqual(['mosquito', 'halt', '32oz']);
  });
});

describe('catalog match is deterministic', () => {
  const index = buildIndex(catalog);
  it('a clearly read label matches one product', () => {
    const c = rankCandidates(index, { brand: 'Syfrett', product: 'Bull Feed', size: '50 lb' });
    expect(c[0].product_id).toBe('syf');
    expect(decide(c)).toBe('exact');
  });
  it('a missing size between two sizes is a close call, never a guess', () => {
    const c = rankCandidates(index, { brand: 'Mosquito Halt' });
    expect(c.map((x) => x.product_id).slice(0, 2).sort()).toEqual(['mh32', 'mhgal']);
    expect(decide(c)).toBe('close');
  });
  it('the wrong size is not an exact match', () => {
    const c = rankCandidates(index, { brand: 'Tuff Flex', product: 'Tub', size: '7 gallon' });
    expect(decide(c)).not.toBe('exact');
  });
  it('nothing alike is none', () => {
    expect(decide(rankCandidates(index, { product: 'Pink garden gnome' }))).toBe('none');
  });
  it('lists brands the store carries', () => {
    expect(topBrands(catalog)).toEqual(expect.arrayContaining(['Mosquito', 'Supermask', 'Tuff']));
  });
});

describe('tiers', () => {
  const s = (t, legible, method) => ({ ...frame(t, legible), method, score: 0.9, read: 'x' });
  it('confirmed needs a clear read that matched', () => {
    expect(classify({ sightings: [s(3, 'clear', 'exact')] }).tier).toBe('confirmed');
  });
  it('or a match in two separate frames', () => {
    expect(classify({ sightings: [s(3, 'partial', 'exact'), s(9, 'partial', 'ai_high')] }).tier).toBe('confirmed');
    expect(classify({ sightings: [s(3, 'partial', 'exact'), s(3.2, 'partial', 'exact')] }).tier).toBe('check');
  });
  it('an unsure AI pick is only ever a check', () => {
    expect(classify({ sightings: [s(1, 'clear', 'ai_low'), s(8, 'clear', 'ai_low')] }).tier).toBe('check');
  });
  it('overlapping frames never add up a count', () => {
    const r = classify({ sightings: [{ ...s(1, 'clear', 'exact'), count: 4 }, { ...s(2, 'clear', 'exact'), count: 6 }] });
    expect(r.visible_count).toBe(6);
  });
});

describe('whole walk', () => {
  const index = buildIndex(catalog);
  it('merges frames, uses AI picks only among candidates, and keeps unknowns apart', () => {
    const obs = [
      { ...frame(2), brand: 'Syfrett', product: 'Bull Feed', size: '50 lb' },
      { ...frame(5), brand: 'Syfrett', product: 'Bull Feed', size: '50 lb' },
      { ...frame(7, 'partial'), brand: 'Mosquito Halt' },
      { ...frame(9), brand: 'Acme', product: 'Rocket Skates' },
      { ...frame(9, 'unclear'), product: 'blue jug' },
    ];
    const first = matchWalk(index, obs, new Map());
    expect(first.close).toHaveLength(1);
    const key = first.close[0].key;
    const choice = first.close[0].cands.findIndex((c) => c.product_id === 'mhgal') + 1;
    const { lines, unlisted } = matchWalk(index, obs, new Map([[key, { choice, sure: 'low' }]]));
    expect(lines.find((l) => l.product_id === 'syf')).toMatchObject({ tier: 'confirmed', frames: [2, 5] });
    expect(lines.find((l) => l.product_id === 'mhgal')).toMatchObject({ tier: 'check' });
    expect(unlisted.map((u) => u.read)).toEqual(['Acme Rocket Skates']);
  });
  it('a product line read without its size becomes a check with the options, not "not in catalog"', () => {
    const { lines, unlisted } = matchWalk(index, [{ ...frame(2), brand: 'Farnam', product: 'SuperMask II' }], new Map());
    expect(unlisted).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(lines[0].tier).toBe('check');
    expect(lines[0].alternatives.sort()).toEqual(['Supermask II Fly Mask Horse', 'Supermask II Fly mask XL size']);
  });
  it('a shared brand alone is not a match', () => {
    const idx = buildIndex([...catalog, { id: 'mpg', name: 'Manna Pro Goat Mineral' }]);
    const { lines, unlisted } = matchWalk(idx, [{ ...frame(2), brand: 'Manna Pro', product: 'Horse Treats Nuggets' }], new Map());
    expect(lines).toEqual([]);
    expect(unlisted).toHaveLength(1);
  });
  it('ignores AI items for frames that were not sent', () => {
    const out = normalizeRead([{ url: 'https://f/1.jpg', t: 0 }], { frames: [{ frame: 2, items: [{ brand: 'X', legible: 'clear' }] }] });
    expect(out).toEqual([]);
  });
});

describe('shelf-video-check function', () => {
  it('is staff only', async () => {
    useFakeBase44({ user: { id: 'c1', role: 'customer' } });
    expect((await handler(jsonRequest({ action: 'status' }))).status).toBe(403);
  });
  it('reads frames, matches, saves a walk and never touches stock', async () => {
    const db = useFakeBase44({ user: staff, products: catalog.map((p) => ({ ...p, stock_quantity: 3, is_active: true })) });
    db.integrations.Core.InvokeLLM = async ({ file_urls, response_json_schema }) => {
      if (file_urls) return { frames: [{ frame: 1, items: [{ brand: 'Cowboy Magic', product: 'Rosewater Shampoo', size: '32 oz', legible: 'clear', count: 3 }] }] };
      expect(response_json_schema.properties.answers).toBeTruthy();
      return { answers: [] };
    };
    const read = await (await handler(jsonRequest({ action: 'read', frames: [{ url: 'https://files.test/a.jpg', t: 4 }] }))).json();
    expect(read.observations).toHaveLength(1);
    const res = await handler(jsonRequest({ action: 'match', store: 'labelle', observations: read.observations, video: { name: 'walk.mp4', duration_s: 40 }, frames_used: 1 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.send_enabled).toBe(false);
    expect(body.walk.summary).toEqual({ confirmed: 1, check: 0, unlisted: 0 });
    expect(body.walk.lines[0]).toMatchObject({ product_id: 'cm', tier: 'confirmed', visible_count: 3, best_t: 4 });
    expect(db.rows('VideoWalk')).toHaveLength(1);
    expect(db.product('cm').stock_quantity).toBe(3);

    const rev = await (await handler(jsonRequest({ action: 'review', walk_id: body.walk.id, decisions: [{ product_id: 'cm', decision: 'yes' }] }))).json();
    expect(rev.walk.lines[0].human_check).toBe('yes');
  });
});

describe('frame picking (browser side)', () => {
  it('scores a sharp edge above a flat image', () => {
    const w = 8; const h = 8;
    const flat = new Uint8ClampedArray(w * h).fill(120);
    const edge = new Uint8ClampedArray(w * h).map((_, i) => ((i % w) < 4 ? 0 : 255));
    expect(sharpness(edge, w, h)).toBeGreaterThan(sharpness(flat, w, h));
    expect(frameDiff(flat, flat)).toBe(0);
  });
  it('keeps the sharpest frame per second, drops blur and repeats, and caps the total', () => {
    const thumb = (v) => new Uint8ClampedArray(16).fill(v);
    const cands = [
      { t: 0, sharp: 50, thumb: thumb(10) }, { t: 0.5, sharp: 90, thumb: thumb(12) },
      { t: 1, sharp: 80, thumb: thumb(13) }, // nearly the same picture as t=0.5
      { t: 2, sharp: 5, thumb: thumb(90) }, // blurred
      { t: 3, sharp: 70, thumb: thumb(150) }, { t: 4, sharp: 75, thumb: thumb(220) },
    ];
    expect(pickFrames(cands, { max: 10, minDiff: 8 }).map((c) => c.t)).toEqual([0.5, 3, 4]);
    expect(pickFrames(cands, { max: 2, minDiff: 8 })).toHaveLength(2);
  });
});
