import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import QRCode from 'npm:qrcode@1.5.4';

// Shelf Spot labels. A spot is a fixed record: its QR label says exactly where
// the staff member is standing and which products belong there. Scanning a
// label never guesses: an unknown code answers "unknown".
// Actions: get {code} | list {location?} (staff), save {spot} (admin/owner),
// label {code} -> QR picture of the label link (staff).
// Kept free of SCR-only UI so it can move into a standalone QRAPID app.

const SCAN_BASE = 'https://app.scrfeed.com';
const STAFF = ['staff', 'admin', 'owner'];
const MANAGERS = ['admin', 'owner'];
const LOCATIONS = ['fort_myers', 'labelle'];
const KINDS = ['shelf', 'hay_stack', 'stock_yard', 'receiving'];

export const companyOf = (me: any) => String(me?.company || 'scr');

// A label code, or a scanned label link (/s/<code>). Letters, digits, dashes.
export function normalizeCode(raw: unknown): string | null {
  let s = String(raw ?? '').trim();
  const m = s.match(/\/s\/([^/?#\s]+)/);
  if (m) s = decodeURIComponent(m[1]);
  s = s.toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{1,31}$/.test(s) ? s : null;
}

export const labelUrl = (code: string) => `${SCAN_BASE}/s/${code}`;

const whole = (n: unknown) => {
  const v = Number(n);
  return Number.isInteger(v) && v >= 0 && v <= 100000 ? v : null;
};

async function findSpot(base44: any, company: string, code: string) {
  const rows = await base44.asServiceRole.entities.ShelfSpot.filter({ code });
  return rows.find((r: any) => (r.company || 'scr') === company) || null;
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let me = null;
    try { me = await base44.auth.me(); } catch { /* signed out */ }
    if (!me) return Response.json({ error: 'Sign in first' }, { status: 401 });
    if (!STAFF.includes(me.role)) return Response.json({ error: 'Staff only' }, { status: 403 });
    const company = companyOf(me);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'get');

    if (action === 'get' || action === 'label') {
      const code = normalizeCode(body?.code);
      const spot = code ? await findSpot(base44, company, code) : null;
      if (!spot || spot.active === false) return Response.json({ kind: 'unknown', code }, { status: 404 });
      if (action === 'get') return Response.json({ kind: 'shelf_spot', spot });
      const url = labelUrl(spot.code);
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 600, errorCorrectionLevel: 'M' });
      return Response.json({ code: spot.code, label: spot.label, location: spot.location, url, qr });
    }

    if (action === 'list') {
      const all = await base44.asServiceRole.entities.ShelfSpot.filter({ company }, 'code', 500);
      const loc = LOCATIONS.includes(body?.location) ? body.location : null;
      return Response.json({ spots: all.filter((s: any) => s.active !== false && (!loc || s.location === loc)) });
    }

    if (action === 'save') {
      if (!MANAGERS.includes(me.role)) return Response.json({ error: 'Only the office or the owner can set up labels' }, { status: 403 });
      const s = body?.spot || {};
      const code = normalizeCode(s.code);
      if (!code) return Response.json({ error: 'Label code: letters, numbers and dashes, like FM-HAY-1' }, { status: 400 });
      if (!LOCATIONS.includes(s.location)) return Response.json({ error: 'Pick Fort Myers or LaBelle' }, { status: 400 });
      if (!KINDS.includes(s.kind)) return Response.json({ error: 'Pick what kind of spot this is' }, { status: 400 });
      const label = String(s.label || '').trim().slice(0, 80);
      if (!label) return Response.json({ error: 'Give the spot a name staff will read' }, { status: 400 });

      const products = [];
      for (const p of (Array.isArray(s.products) ? s.products : []).slice(0, 40)) {
        let prod = null;
        try { prod = await base44.asServiceRole.entities.Product.get(String(p.product_id)); } catch { /* unknown */ }
        if (!prod) return Response.json({ error: `Unknown product ${p.product_id}` }, { status: 400 });
        products.push({
          product_id: prod.id, name: prod.name, unit_of_measure: prod.unit_of_measure || 'each',
          full_qty: whole(p.full_qty), low_at: whole(p.low_at),
        });
      }
      const existing = await findSpot(base44, company, code);
      if (existing && s.id !== existing.id) return Response.json({ error: `Label ${code} is already used for ${existing.label}` }, { status: 409 });
      const record = { company, code, location: s.location, label, kind: s.kind, products, active: s.active !== false };
      const spot = existing
        ? await base44.asServiceRole.entities.ShelfSpot.update(existing.id, record)
        : await base44.asServiceRole.entities.ShelfSpot.create(record);
      return Response.json({ spot });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    console.error('shelf-spot error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
