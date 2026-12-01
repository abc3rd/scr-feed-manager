import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Video walk (Omega QRAPID): a staff member films a slow walk down the aisles.
// The browser picks the sharp, distinct still frames and uploads them. Then:
//   read  - the AI reads each frame and lists what it can see on the shelves
//           (brand, product, size, label text, a rough visible count). It does
//           not know the catalog and never names a product id.
//   match - the catalog match is deterministic: words on the label are scored
//           against every active product name. Only close calls go back to the
//           AI, which may pick one of at most five catalog candidates or none.
//           Sightings are merged per product and sorted into
//             confirmed  (label clearly read and matched, or matched in 2+ frames)
//             check      (probably there; a person should look at the frame)
//             unlisted   (seen on the shelf, not in the catalog)
//           and saved as a VideoWalk record. Nothing here changes stock.
//   review - staff answer yes / no on the "check" items; saved on the record.
// Sending confirmed items on to a count goes through submit-count from the
// screen, and only when SCR_VIDEO_WALK_SEND is on.

const STAFF = ['staff', 'admin', 'owner'];
const MODEL = 'gemini_3_8_flash';
export const LOCATIONS: Record<string, string> = { fort_myers: 'Fort Myers', labelle: 'LaBelle' };
export const MAX_FRAMES_PER_READ = 6;
const MAX_OBSERVATIONS = 800;
const MAX_ADJUDICATE = 60;

export const companyOf = (me: any) => String(me?.company || 'scr');

// ---------- words ----------
const STOP = new Set(['the', 'and', 'with', 'w', 'for', 'of', 'a', 'an', 'by', 'in', 'to', 'per', 'new', 'size', 'bag', 'each']);
const UNIT: Record<string, string> = {
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', '#': 'lb',
  oz: 'oz', ounce: 'oz', ounces: 'oz', floz: 'oz',
  qt: 'qt', quart: 'qt', quarts: 'qt', gal: 'gal', gallon: 'gal', gallons: 'gal',
  l: 'l', liter: 'l', litre: 'l', liters: 'l', ml: 'ml', g: 'g', gram: 'g', grams: 'g', gm: 'g',
};

const unitOf = (u: string) => { const k = u.replace(/[\s.]/g, ''); return UNIT[k] || UNIT[k.replace(/s$/, '')] || k; };

// "50# bag", "50 lbs", "50lb" -> "50lb"; "16 fl. oz" -> "16oz"; punctuation dropped.
export function tokens(raw: unknown): string[] {
  let s = String(raw ?? '').toLowerCase().replace(/[®™]/g, '');
  s = s.replace(/(\d+(?:\.\d+)?)\s*#/g, ' $1lb ');
  s = s.replace(/(\d+(?:\.\d+)?)\s*(lbs?|pounds?|fl\.?\s?oz|oz|ounces?|qts?|quarts?|gal(?:lons?)?|liters?|litres?|ml|l|grams?|gm|g)(?![a-z])/g,
    (_m, n, u) => ` ${n}${unitOf(u)} `);
  s = s.replace(/[^a-z0-9.%/ -]/g, ' ').replace(/[/-]/g, ' ');
  return s.split(/\s+/).map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !STOP.has(t) && (t.length > 1 || /\d/.test(t)));
}

const sizeTokens = (ts: string[]) => ts.filter((t) => /^\d+(?:\.\d+)?(lb|oz|qt|gal|l|ml|g)$/.test(t));

export type Product = { id: string; name: string; category?: string; unit_of_measure?: string; image_url?: string };
export type Index = { products: { p: Product; ts: string[]; set: Set<string>; sizes: string[] }[]; idf: Map<string, number>; unknown: number };

export function buildIndex(products: Product[]): Index {
  const rows = products.map((p) => { const ts = tokens(p.name); return { p, ts, set: new Set(ts), sizes: sizeTokens(ts) }; });
  const df = new Map<string, number>();
  for (const r of rows) for (const t of r.set) df.set(t, (df.get(t) || 0) + 1);
  const n = Math.max(1, rows.length);
  const idf = new Map<string, number>();
  for (const [t, d] of df) idf.set(t, Math.log(1 + n / d));
  // A word read off the shelf that no product name has (a brand the catalog leaves out,
  // or a different product) counts like a rare word.
  return { products: rows, idf, unknown: Math.log(1 + n / 2) };
}

export const obsText = (o: any) => [o?.brand, o?.product, o?.size, o?.label_text].filter(Boolean).join(' ');

// Score every product against what was read off the shelf. 1.0 = every word of
// the product name was seen. A different size on both sides cuts the score.
export function rankCandidates(index: Index, obs: any, top = 5) {
  const o = new Set(tokens(obsText(obs)));
  if (!o.size) return [];
  const oSizes = sizeTokens([...o]);
  const scored = [];
  for (const r of index.products) {
    let have = 0; let total = 0;
    for (const t of r.set) {
      const w = index.idf.get(t) || 0;
      total += w;
      if (o.has(t)) have += w;
    }
    if (!total || !have) continue;
    let score = have / total;
    // Also reward reading most of the label: avoids "Tribute" alone matching a long name.
    let seen = 0; let seenTotal = 0;
    for (const t of o) { const w = index.idf.get(t) ?? index.unknown; seenTotal += w; if (r.set.has(t)) seen += w; }
    const seenShare = seenTotal ? seen / seenTotal : 0;
    if (seenTotal) score = 0.7 * score + 0.3 * seenShare;
    if (oSizes.length && r.sizes.length && !r.sizes.some((s) => oSizes.includes(s))) score *= 0.55;
    scored.push({ product_id: r.p.id, name: r.p.name, score: Math.round(score * 1000) / 1000, seen: Math.round(seenShare * 1000) / 1000 });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, top);
}

export const STRONG = 0.72;
export const GAP = 0.12;
export const FLOOR = 0.3;
export const FAMILY = 0.45;

// Exact when the best candidate is strong and clearly ahead; none when nothing
// is close; otherwise a close call for the AI to settle among the candidates.
export function decide(cands: { score: number }[]) {
  if (!cands.length || cands[0].score < FLOOR) return 'none';
  if (cands[0].score >= STRONG && (cands.length < 2 || cands[0].score - cands[1].score >= GAP)) return 'exact';
  return 'close';
}

type Sighting = { t: number; frame_url: string | null; legible: string; method: 'exact' | 'ai_high' | 'ai_low' | 'family'; score: number; count: number | null; read: string; alternatives?: string[] };

// One line per product, from every frame it was seen in.
export function mergeSightings(matches: { product_id: string; name: string; sighting: Sighting }[]) {
  const by = new Map<string, any>();
  for (const m of matches) {
    if (!by.has(m.product_id)) by.set(m.product_id, { product_id: m.product_id, name: m.name, sightings: [] as Sighting[] });
    by.get(m.product_id).sightings.push(m.sighting);
  }
  return [...by.values()];
}

const strong = (s: Sighting) => s.method === 'exact' || s.method === 'ai_high';
const distinctTimes = (ss: Sighting[]) => {
  const ts = [...new Set(ss.map((s) => Math.round(s.t)))].sort((a, b) => a - b);
  return ts.filter((t, i) => i === 0 || t - ts[i - 1] >= 1);
};

// Deterministic tiers. The AI never decides "confirmed" by itself: a confirmed
// line needs a clearly read label that matched, or matches in 2+ separate frames.
export function classify(line: { sightings: Sighting[] }) {
  const ss = line.sightings;
  const good = ss.filter(strong);
  const clearGood = good.some((s) => s.legible === 'clear');
  const tier = clearGood || distinctTimes(good).length >= 2 ? 'confirmed' : 'check';
  const best = [...ss].sort((a, b) => Number(strong(b)) - Number(strong(a))
    || Number(b.legible === 'clear') - Number(a.legible === 'clear') || b.score - a.score)[0];
  const counts = ss.map((s) => s.count).filter((c): c is number => Number.isInteger(c) && c >= 0);
  return {
    tier,
    confidence: tier === 'confirmed' ? (clearGood && good.length >= 2 ? 'high' : 'good') : (good.length ? 'fair' : 'low'),
    frames: distinctTimes(ss),
    best_frame_url: best?.frame_url || null,
    best_t: best ? Math.round(best.t) : null,
    // Frames overlap, so the same units are seen more than once: never add, take the largest.
    visible_count: counts.length ? Math.max(...counts) : null,
    read: best?.read || null,
    // The product line was read but not which one (usually the size): a person picks.
    alternatives: [...new Set(ss.flatMap((s) => s.alternatives || []))].slice(0, 4),
  };
}

// ---------- AI prompts ----------
const LEGIBLE = ['clear', 'partial', 'unclear'];

export function buildReadPrompt(n: number, brands: string[]) {
  return [
    `These ${n} photos are still frames, in order, from a video of a person slowly walking the aisles of a farm, feed and tack store.`,
    'For each frame, list every distinct product you can see on the shelves, racks, pallets or floor.',
    'For each product give: brand, product name, size or weight (e.g. 50 lb, 32 oz, gallon), and label_text: the exact words you can read on the package.',
    'legible: "clear" if you can read the brand and product name on the package, "partial" if you can read some words, "unclear" if you can only guess from shape or color.',
    'count: how many units of that product you can see in that frame, only when you can count them; otherwise null.',
    'Write only what is visible. Do not guess names you cannot read. Skip people, signs that are not products, and price tags with no product.',
    brands.length ? `Brands this store carries include: ${brands.join(', ')}.` : '',
  ].filter(Boolean).join('\n');
}

export const READ_SCHEMA = {
  type: 'object',
  properties: {
    frames: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          frame: { type: 'integer' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                brand: { type: ['string', 'null'] },
                product: { type: ['string', 'null'] },
                size: { type: ['string', 'null'] },
                label_text: { type: ['string', 'null'] },
                legible: { type: 'string', enum: LEGIBLE },
                count: { type: ['integer', 'null'] },
              },
              required: ['legible'],
            },
          },
        },
        required: ['frame', 'items'],
      },
    },
  },
  required: ['frames'],
};

const clip = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

// Raw AI answer -> flat observations tied to the frame they came from.
export function normalizeRead(frames: { url: string; t: number }[], raw: any) {
  const out: any[] = [];
  for (const f of Array.isArray(raw?.frames) ? raw.frames : []) {
    const i = Number(f?.frame) - 1;
    const frame = frames[i];
    if (!frame) continue;
    for (const it of (Array.isArray(f.items) ? f.items : []).slice(0, 40)) {
      const o = {
        t: Number(frame.t) || 0, frame_url: frame.url,
        brand: clip(it?.brand, 60), product: clip(it?.product, 120), size: clip(it?.size, 30), label_text: clip(it?.label_text, 200),
        legible: LEGIBLE.includes(it?.legible) ? it.legible : 'unclear',
        count: Number.isInteger(it?.count) && it.count >= 0 && it.count <= 5000 ? it.count : null,
      };
      if (o.brand || o.product || o.label_text) out.push(o);
    }
  }
  return out;
}

export function buildPickPrompt(close: { read: string; cands: { name: string }[] }[]) {
  return [
    'A store worker filmed the shelves. For each item below you get the words read off the package and up to five products from the store catalog.',
    'Pick the catalog product that is the same item (same brand, product and size), or 0 if none of them is that item.',
    'sure is "high" only when the words clearly identify that exact product.',
    '',
    ...close.map((c, i) => `Item ${i + 1}: "${c.read}"\n${c.cands.map((x, j) => `  ${j + 1}. ${x.name}`).join('\n')}`),
  ].join('\n');
}

export const PICK_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: { item: { type: 'integer' }, choice: { type: 'integer' }, sure: { type: 'string', enum: ['high', 'low'] } },
        required: ['item', 'choice', 'sure'],
      },
    },
  },
  required: ['answers'],
};

// Top brands by how many catalog names start with them: helps the reader spell them.
export function topBrands(products: Product[], n = 60) {
  const c = new Map<string, number>();
  for (const p of products) {
    const w = String(p.name || '').replace(/^[\d-]+[a-z]*\s+/i, '').split(/\s+/)[0]?.replace(/[^A-Za-z'-]/g, '');
    if (w && w.length > 2 && /[a-z]/.test(w)) c.set(w, (c.get(w) || 0) + 1);
  }
  return [...c.entries()].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1]).slice(0, n).map(([w]) => w);
}

// ---------- the whole match step, without I/O ----------
export function matchWalk(index: Index, observations: any[], picks: Map<string, { choice: number; sure: string }>) {
  const matches: any[] = [];
  const unlisted = new Map<string, any>();
  const close: { key: string; read: string; cands: any[] }[] = [];
  const seenClose = new Set<string>();
  const plan = observations.map((o) => {
    const read = obsText(o);
    const key = tokens(read).sort().join(' ');
    const cands = rankCandidates(index, o);
    const d = decide(cands);
    if (d === 'close' && !seenClose.has(key)) { seenClose.add(key); close.push({ key, read, cands }); }
    return { o, read, key, cands, d };
  });
  for (const x of plan) {
    const base = { t: x.o.t, frame_url: x.o.frame_url, legible: x.o.legible, count: x.o.count, read: x.read };
    let hit: any = null; let method: Sighting['method'] | null = null;
    if (x.d === 'exact') { hit = x.cands[0]; method = 'exact'; }
    if (x.d === 'close') {
      const p = picks.get(x.key);
      if (p && p.choice >= 1 && x.cands[p.choice - 1]) { hit = x.cands[p.choice - 1]; method = p.sure === 'high' ? 'ai_high' : 'ai_low'; }
      // Brand and product line read, but not which variant: list it as a check with the options.
      // Most of what was read must be in the product name, so a shared brand alone is not enough.
      else if (x.cands[0].score >= FAMILY && x.cands[0].seen >= 0.5 && x.o.legible !== 'unclear') { hit = x.cands[0]; method = 'family'; }
    }
    if (hit && method) {
      const alternatives = method === 'family'
        ? x.cands.filter((c: any) => c.score >= x.cands[0].score * 0.8 && c.seen >= 0.5).slice(0, 4).map((c: any) => c.name) : undefined;
      matches.push({ product_id: hit.product_id, name: hit.name, sighting: { ...base, method, score: hit.score, ...(alternatives ? { alternatives } : {}) } });
    } else if (x.o.legible !== 'unclear' && x.key) {
      if (!unlisted.has(x.key)) unlisted.set(x.key, { read: x.read, frames: [] as number[], frame_url: x.o.frame_url, legible: x.o.legible });
      const u = unlisted.get(x.key);
      if (!u.frames.includes(Math.round(x.o.t))) u.frames.push(Math.round(x.o.t));
      if (x.o.legible === 'clear') u.legible = 'clear';
    }
  }
  const lines = mergeSightings(matches).map((l) => ({ product_id: l.product_id, name: l.name, ...classify(l), human_check: null }));
  const order: Record<string, number> = { confirmed: 0, check: 1 };
  lines.sort((a, b) => order[a.tier] - order[b.tier] || (a.best_t ?? 0) - (b.best_t ?? 0));
  return { lines, unlisted: [...unlisted.values()].slice(0, 100), close };
}

export const summarize = (lines: any[], unlisted: any[]) => ({
  confirmed: lines.filter((l) => l.tier === 'confirmed').length,
  check: lines.filter((l) => l.tier === 'check').length,
  unlisted: unlisted.length,
});

async function loadCatalog(base44: any) {
  const all: Product[] = [];
  for (let skip = 0; skip < 10000; skip += 500) {
    const page = await base44.asServiceRole.entities.Product.list('name', 500, skip);
    all.push(...page);
    if (page.length < 500) break;
  }
  return all.filter((p: any) => p.is_active !== false && p.name)
    .map((p: any) => ({ id: p.id, name: p.name, category: p.category, unit_of_measure: p.unit_of_measure, image_url: p.image_url }));
}

const httpsUrl = (u: unknown) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u) && u.length < 2000;
export const sendEnabled = () => (Deno.env.get('SCR_VIDEO_WALK_SEND') || '').trim() === 'on';

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let me = null;
    try { me = await base44.auth.me(); } catch { /* signed out */ }
    if (!me) return Response.json({ error: 'Sign in first' }, { status: 401 });
    if (!STAFF.includes(me.role)) return Response.json({ error: 'Staff only' }, { status: 403 });
    const company = companyOf(me);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const store = LOCATIONS[body?.store] ? body.store : null;

    if (action === 'read') {
      const frames = (Array.isArray(body?.frames) ? body.frames : [])
        .filter((f: any) => httpsUrl(f?.url)).slice(0, MAX_FRAMES_PER_READ)
        .map((f: any) => ({ url: f.url, t: Math.max(0, Number(f.t) || 0) }));
      if (!frames.length) return Response.json({ error: 'No frames to read' }, { status: 400 });
      const products = await loadCatalog(base44);
      let raw = null; let aiError = null;
      try {
        raw = await base44.asServiceRole.integrations.Core.InvokeLLM({
          prompt: buildReadPrompt(frames.length, topBrands(products)), file_urls: frames.map((f: any) => f.url),
          response_json_schema: READ_SCHEMA, model: MODEL,
        });
      } catch (e) { aiError = (e as Error).message; console.error('shelf-video-check read AI error:', aiError); }
      return Response.json({ observations: normalizeRead(frames, raw), ai_ok: !aiError });
    }

    if (action === 'match') {
      if (!store) return Response.json({ error: 'Pick the store' }, { status: 400 });
      const observations = (Array.isArray(body?.observations) ? body.observations : []).slice(0, MAX_OBSERVATIONS)
        .filter((o: any) => o && (!o.frame_url || httpsUrl(o.frame_url)));
      const products = await loadCatalog(base44);
      const index = buildIndex(products);
      const first = matchWalk(index, observations, new Map());
      const picks = new Map<string, { choice: number; sure: string }>();
      let aiOk = true;
      const close = first.close.slice(0, MAX_ADJUDICATE);
      if (close.length) {
        try {
          const raw = await base44.asServiceRole.integrations.Core.InvokeLLM({
            prompt: buildPickPrompt(close), response_json_schema: PICK_SCHEMA, model: MODEL,
          });
          for (const a of Array.isArray(raw?.answers) ? raw.answers : []) {
            const c = close[Number(a?.item) - 1];
            const choice = Number(a?.choice);
            if (c && Number.isInteger(choice) && choice >= 0 && choice <= c.cands.length) picks.set(c.key, { choice, sure: a?.sure === 'high' ? 'high' : 'low' });
          }
        } catch (e) { aiOk = false; console.error('shelf-video-check pick AI error:', (e as Error).message); }
      }
      const { lines, unlisted } = matchWalk(index, observations, picks);
      const image = new Map(products.map((p) => [p.id, p.image_url || null]));
      const video = body?.video || {};
      const walk = {
        company, location: store, status: 'draft', is_test: body?.is_test === true,
        video_name: clip(video.name, 120), duration_s: Math.max(0, Math.round(Number(video.duration_s) || 0)),
        frames_used: Math.max(0, Math.round(Number(body?.frames_used) || 0)),
        filmed_by: me.email || me.id, checked_at: new Date().toISOString(), model: MODEL,
        lines: lines.map((l) => ({ ...l, image_url: image.get(l.product_id) || null })),
        unlisted, summary: summarize(lines, unlisted),
      };
      const saved = await base44.asServiceRole.entities.VideoWalk.create(walk);
      return Response.json({ walk: saved, ai_ok: aiOk, send_enabled: sendEnabled(), catalog_size: products.length });
    }

    if (action === 'review') {
      const id = String(body?.walk_id || '');
      let walk = null;
      try { walk = await base44.asServiceRole.entities.VideoWalk.get(id); } catch { /* not found */ }
      if (!walk || (walk.company || 'scr') !== company) return Response.json({ error: 'That video walk is not on file' }, { status: 404 });
      const answers = new Map<string, string>();
      for (const d of Array.isArray(body?.decisions) ? body.decisions.slice(0, 500) : []) {
        if (d && ['yes', 'no', null].includes(d.decision)) answers.set(String(d.product_id), d.decision);
      }
      const lines = (walk.lines || []).map((l: any) => (answers.has(l.product_id)
        ? { ...l, human_check: answers.get(l.product_id), checked_by: me.email || me.id } : l));
      const saved = await base44.asServiceRole.entities.VideoWalk.update(id, { lines, status: 'reviewed' });
      return Response.json({ walk: saved, send_enabled: sendEnabled() });
    }

    if (action === 'status') return Response.json({ send_enabled: sendEnabled() });

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    console.error('shelf-video-check error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
