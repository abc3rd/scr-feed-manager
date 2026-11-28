import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Aisle walk: a staff member scans a Shelf Spot label and takes a photo. The AI
// looks at the photo and SUGGESTS, for each product that belongs to that spot,
// in stock / low / empty and how many it can see (bales for hay). Nothing is
// stored here and nothing is a count until the staff member confirms it on the
// Count screen (submit-count). Products not on the spot's list are ignored, so
// the AI can never add or rename an item.

const STAFF = ['staff', 'admin', 'owner'];
const MODEL = 'gemini_3_8_flash';
export const STATUSES = ['in_stock', 'low', 'empty', 'cant_see'];

export const companyOf = (me: any) => String(me?.company || 'scr');

export function statusFromCount(count: number, lowAt: number | null | undefined) {
  if (count === 0) return 'empty';
  if (lowAt != null && count <= lowAt) return 'low';
  return 'in_stock';
}

// Raw AI answer -> one suggestion per product on the spot, in the spot's order.
export function normalizeVision(spot: any, raw: any) {
  const items = Array.isArray(raw?.items) ? raw.items : [];
  return (spot.products || []).map((p: any, i: number) => {
    const hit = items.find((it: any) => Number(it?.ref) === i + 1);
    const n = Number(hit?.visible_count);
    const qty = Number.isInteger(n) && n >= 0 && n <= 100000 ? n : null;
    let status = STATUSES.includes(hit?.status) ? hit.status : 'cant_see';
    if (qty != null) status = statusFromCount(qty, p.low_at);
    else if (status === 'empty') return { product_id: p.product_id, name: p.name, ai_status: 'empty', ai_qty: 0 };
    return { product_id: p.product_id, name: p.name, ai_status: qty == null && status !== 'cant_see' ? status : status, ai_qty: qty };
  });
}

export function buildPrompt(spot: any) {
  const hay = spot.kind === 'hay_stack';
  const list = (spot.products || []).map((p: any, i: number) =>
    `${i + 1}. ${p.name}${p.unit_of_measure ? ` (${p.unit_of_measure})` : ''}${p.full_qty ? `, about ${p.full_qty} when full` : ''}`).join('\n');
  return [
    `This photo was taken by a store worker at "${spot.label}" in a farm and feed store.`,
    hay
      ? 'It shows a hay stack. Count the whole bales you can see. Count only bales; do not guess bales hidden behind others unless the stack pattern makes the count certain.'
      : 'It shows a store shelf or stock area.',
    'These are the only products that belong here, numbered:',
    list,
    'For each number, answer status: in_stock, low, empty, or cant_see (if the photo does not show it clearly).',
    'Give visible_count only when you can count the units clearly; otherwise leave it null. Never invent products.',
  ].join('\n');
}

const SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          ref: { type: 'integer' },
          status: { type: 'string', enum: STATUSES },
          visible_count: { type: ['integer', 'null'] },
        },
        required: ['ref', 'status'],
      },
    },
    notes: { type: 'string' },
  },
  required: ['items'],
};

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let me = null;
    try { me = await base44.auth.me(); } catch { /* signed out */ }
    if (!me) return Response.json({ error: 'Sign in first' }, { status: 401 });
    if (!STAFF.includes(me.role)) return Response.json({ error: 'Staff only' }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const code = String(body?.code || '').trim().toUpperCase();
    const photo = String(body?.photo_url || '');
    if (!/^https:\/\/[^\s]+$/.test(photo)) return Response.json({ error: 'Take the photo first' }, { status: 400 });

    const rows = code ? await base44.asServiceRole.entities.ShelfSpot.filter({ code }) : [];
    const spot = rows.find((r: any) => (r.company || 'scr') === companyOf(me) && r.active !== false);
    if (!spot) return Response.json({ kind: 'unknown', error: 'That label is not on file' }, { status: 404 });
    if (!(spot.products || []).length) return Response.json({ error: 'No products are set for this spot yet' }, { status: 400 });

    let raw = null;
    let aiError = null;
    try {
      raw = await base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt: buildPrompt(spot), file_urls: [photo], response_json_schema: SCHEMA, model: MODEL,
      });
    } catch (e) {
      aiError = (e as Error).message;
      console.error('shelf-photo-check AI error:', aiError);
    }
    return Response.json({
      spot: { code: spot.code, label: spot.label, location: spot.location, kind: spot.kind },
      suggestions: normalizeVision(spot, raw),
      notes: typeof raw?.notes === 'string' ? raw.notes.slice(0, 300) : null,
      ai_ok: !aiError,
      model: MODEL,
      confirm_required: true,
    });
  } catch (error) {
    console.error('shelf-photo-check error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
