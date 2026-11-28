import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Count screen -> n8n. A staff member's count session (scanned items with typed
// or photo-confirmed counts) goes to the "SCR Inventory Count Session"
// workflow, which compares it with Shopify on-hand at the store and waits for
// approval before anything changes. Shopify stays the system of record and the
// count log lives in Supabase.
// When the count came from an aisle walk (Shelf Spot label + photo), a
// ShelfWalk record keeps the photo, the AI's suggestion and what the person
// confirmed, with who and when. Lines with only a status (low / empty) and no
// number are shelf flags: logged, never sent for approval.
// Kept free of app-specific UI so it can move into a standalone QRAPID app.

export const LOCATIONS: Record<string, string> = { fort_myers: 'Fort Myers', labelle: 'LaBelle' };
export const LOCATION = LOCATIONS.fort_myers;
const STAFF = ['staff', 'admin', 'owner'];
const STATUSES = ['in_stock', 'low', 'empty'];

export const companyOf = (me: any) => String(me?.company || 'scr');

// What a scanned code points at: a Product QR link (/q/<id>), a bare product
// id, or a Shopify variant number.
export function parseScan(raw: unknown): { productId?: string; variantId?: string } | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const m = s.match(/\/q\/([^/?#\s]+)/);
  if (m) return { productId: decodeURIComponent(m[1]) };
  if (/^\d{6,}$/.test(s)) return { variantId: s };
  return { productId: s };
}

type Line = { product: any; counted_qty: unknown };

const wholeOrNull = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : undefined;
};

export function buildCountPayload({ counted_by, lines, is_test = false, location = 'fort_myers', spot_code = null, walk = false }:
  { counted_by: string; lines: Line[]; is_test?: boolean; location?: string; spot_code?: string | null; walk?: boolean }) {
  const byVariant = new Map<string, any>();
  for (const l of lines) {
    const p = l.product || {};
    const qty = Number(l.counted_qty);
    const variant = String(p.shopify_variant_id || '').replace(/\D/g, '');
    if (!variant || !Number.isInteger(qty) || qty < 0) continue;
    byVariant.set(variant, { base44_product_id: p.id, shopify_variant_id: variant, name: p.name, sku: p.sku || null, counted_qty: qty });
  }
  return {
    location: LOCATIONS[location] || LOCATION, location_key: LOCATIONS[location] ? location : 'fort_myers',
    counted_by, is_test: is_test === true, spot_code, method: walk ? 'photo_walk' : 'scan',
    lines: [...byVariant.values()],
  };
}

// The audit record of a walk: AI suggestion next to what the person confirmed.
export function buildWalk({ me, company, location, spot, photo_url, is_test, now, lines }:
  { me: any; company: string; location: string; spot: any; photo_url: string | null; is_test: boolean; now: string; lines: any[] }) {
  return {
    company, location, spot_code: spot?.code || null, photo_url: photo_url || null,
    counted_by: me.email || me.id, counted_at: now, is_test, session_code: null,
    lines: lines.map((l) => ({
      product_id: l.product_id, name: l.name, ai_status: l.ai_status ?? null, ai_qty: l.ai_qty ?? null,
      status: l.status, counted_qty: l.counted_qty ?? null,
      changed_from_ai: l.ai_status != null && (l.ai_status !== l.status || (l.counted_qty != null && l.ai_qty !== l.counted_qty)),
    })),
  };
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let me = null;
    try { me = await base44.auth.me(); } catch { /* no session */ }
    if (!me) return Response.json({ error: 'Sign in first' }, { status: 401 });
    if (!STAFF.includes(me.role)) return Response.json({ error: 'Staff only' }, { status: 403 });
    const company = companyOf(me);

    const body = await req.json().catch(() => ({}));
    const location = LOCATIONS[body?.location] ? body.location : 'fort_myers';
    const input = Array.isArray(body?.lines) ? body.lines.slice(0, 500) : [];
    if (!input.length) return Response.json({ error: 'Add at least one item' }, { status: 400 });
    const isTest = body.is_test === true;

    let spot = null;
    if (body?.spot_code) {
      const rows = await base44.asServiceRole.entities.ShelfSpot.filter({ code: String(body.spot_code).toUpperCase() });
      spot = rows.find((r: any) => (r.company || 'scr') === company) || null;
      if (!spot) return Response.json({ error: 'That shelf label is not on file' }, { status: 400 });
    }
    const lowAt = (pid: string) => spot?.products?.find((p: any) => p.product_id === pid)?.low_at ?? null;

    const counted: Line[] = [];
    const walkLines: any[] = [];
    for (const l of input) {
      const qty = wholeOrNull(l.counted_qty);
      if (qty === undefined) continue;
      let product = null;
      try { product = await base44.asServiceRole.entities.Product.get(String(l.product_id)); } catch { /* unknown product: skipped */ }
      if (!product) continue;
      let status = STATUSES.includes(l.status) ? l.status : null;
      if (qty != null) status = qty === 0 ? 'empty' : (status || (lowAt(product.id) != null && qty <= lowAt(product.id) ? 'low' : 'in_stock'));
      if (!status) continue;
      if (qty != null) counted.push({ product, counted_qty: qty });
      walkLines.push({ product_id: product.id, name: product.name, ai_status: l.ai_status ?? null, ai_qty: wholeOrNull(l.ai_qty) ?? null, status, counted_qty: qty });
    }
    if (!walkLines.length) return Response.json({ error: 'None of these items could be counted' }, { status: 400 });

    const isWalk = !!spot || !!body?.photo_url || walkLines.some((l) => l.counted_qty == null || l.ai_status != null);
    const walk = buildWalk({
      me, company, location, spot, photo_url: typeof body?.photo_url === 'string' && /^https:\/\//.test(body.photo_url) ? body.photo_url : null,
      is_test: isTest, now: new Date().toISOString(), lines: walkLines,
    });

    let out: any = { ok: true, session_code: null, matched: 0, waiting: 0 };
    if (counted.length) {
      if (location !== 'fort_myers' && Deno.env.get('SCR_COUNT_LABELLE') !== 'on') {
        return Response.json({ error: 'LaBelle counts are not switched on yet. Nothing was sent; your list is still on screen.' }, { status: 409 });
      }
      const payload = buildCountPayload({ counted_by: me.email || me.id, lines: counted, is_test: isTest, location, spot_code: spot?.code || null, walk: isWalk });
      if (!payload.lines.length) return Response.json({ error: 'None of these items are linked to Shopify' }, { status: 400 });

      const hook = Deno.env.get('SCR_COUNT_WEBHOOK');
      const key = Deno.env.get('SCR_COUNT_KEY');
      if (!hook || !key) return Response.json({ error: 'Counting is not set up yet' }, { status: 503 });

      const res = await fetch(hook, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-scr-count-key': key },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      try { out = JSON.parse(text); } catch { out = null; }
      if (!res.ok || !out?.session_code) {
        console.error('submit-count: workflow answered', res.status, text.slice(0, 300));
        return Response.json({ error: 'The count could not be checked against Shopify right now. Your list is still on screen; try again.' }, { status: 502 });
      }
    }

    const flagged = walkLines.filter((l) => l.counted_qty == null && l.status !== 'in_stock').length;
    if (isWalk) {
      try {
        await base44.asServiceRole.entities.ShelfWalk.create({ ...walk, session_code: out.session_code || null });
      } catch (e) { console.error('submit-count: walk log failed', (e as Error).message); }
    }
    return Response.json({ ...out, flagged });
  } catch (error) {
    console.error('submit-count error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
