import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// What can really be promised, from every place stock can come from:
//   on_hand        sellable stock at a store (shelf + stock yard), from Shopify
//   receiving      on the dock, being checked in (StockIncoming)
//   supplier_truck on the next supplier delivery (StockIncoming)
// Another store is just one more location; its stock is ready after the move
// between stores (transferHours). Works the same for a business with one
// location or many. The plan splits a line across sources and says when each
// part is ready and when everything can be brought together.
// Customers only ever see "in stock" or a ready date, never counts.
// Read only: this never holds, moves or changes stock.

const STAFF = ['staff', 'admin', 'owner'];
export const LOCATION_GIDS: Record<string, string> = {
  fort_myers: 'gid://shopify/Location/96752337133',
  labelle: 'gid://shopify/Location/96752304365',
};
const KIND_ORDER: Record<string, number> = { on_hand: 0, receiving: 1, supplier_truck: 2 };
const STALE_TRUCK_HOURS = 12;

export const companyOf = (x: any) => String(x?.company || 'scr');
const H = 3600000;

type Source = { product_id: string; kind: string; location: string; qty: number; eta?: string | null };
type Line = { product_id: string; name?: string; qty: number };

export function planAvailability({ home, now, lines, sources, transferHours = 24, unknown = [] }:
  { home: string; now: string; lines: Line[]; sources: Source[]; transferHours?: number; unknown?: string[] }) {
  const t0 = Date.parse(now);
  const readyAt = (s: Source) => {
    let t = t0;
    if (s.kind !== 'on_hand') {
      const eta = Date.parse(String(s.eta || ''));
      if (Number.isNaN(eta)) return null;
      if (s.kind === 'supplier_truck' && eta < t0 - STALE_TRUCK_HOURS * H) return null; // truck that never came
      t = Math.max(eta, t0);
    }
    if (s.location !== home) t += transferHours * H;
    return t;
  };

  const out = lines.map((l) => {
    const want = Math.max(0, Math.floor(Number(l.qty) || 0));
    if (unknown.includes(l.product_id)) {
      return { product_id: l.product_id, name: l.name, qty: want, parts: [], short: want, ready_at: null, status: 'unknown' };
    }
    const pool = sources
      .filter((s) => s.product_id === l.product_id && Number(s.qty) > 0)
      .map((s) => ({ s, t: readyAt(s) }))
      .filter((x) => x.t != null)
      .sort((a, b) => (a.t! - b.t!) || (KIND_ORDER[a.s.kind] - KIND_ORDER[b.s.kind]) || (a.s.location === home ? -1 : 1));
    let left = want;
    const parts: any[] = [];
    for (const { s, t } of pool) {
      if (left <= 0) break;
      const take = Math.min(left, Math.floor(Number(s.qty)));
      if (take <= 0) continue;
      const part: any = { kind: s.kind, location: s.location, qty: take, ready_at: new Date(t!).toISOString() };
      if (s.location !== home) part.needs_move = true;
      parts.push(part);
      left -= take;
    }
    const ready = parts.length ? parts.reduce((m, p) => (p.ready_at > m ? p.ready_at : m), parts[0].ready_at) : null;
    const status = left > 0 ? 'not_enough' : (Date.parse(ready!) <= t0 ? 'in_stock' : 'arrives');
    return { product_id: l.product_id, name: l.name, qty: want, parts, short: left, ready_at: left > 0 ? null : ready, status };
  });

  // Group the parts into legs: one per place and time, so staff see what has
  // to come from where to put the order together.
  const legsMap = new Map<string, any>();
  for (const l of out) {
    for (const p of l.parts) {
      const key = `${p.kind}|${p.location}|${p.ready_at}`;
      if (!legsMap.has(key)) legsMap.set(key, { kind: p.kind, location: p.location, ...(p.needs_move ? { needs_move: true } : {}), ready_at: p.ready_at, items: [] });
      legsMap.get(key).items.push({ product_id: l.product_id, qty: p.qty });
    }
  }
  const legs = [...legsMap.values()].sort((a, b) => a.ready_at.localeCompare(b.ready_at));
  const orderable = out.length > 0 && out.every((l) => l.short === 0);
  const ready_at = orderable ? out.reduce((m, l) => (l.ready_at! > m ? l.ready_at! : m), out[0].ready_at!) : null;
  return { home, lines: out, legs, split: legs.length > 1, orderable, ready_at };
}

const day = (s: string | null) => (s ? s.slice(0, 10) : null);

export function customerView(plan: any) {
  return {
    orderable: plan.orderable,
    ready_by: plan.orderable && plan.lines.some((l: any) => l.status === 'arrives') ? day(plan.ready_at) : null,
    lines: plan.lines.map((l: any) => ({ product_id: l.product_id, status: l.status, ready_by: l.status === 'arrives' ? day(l.ready_at) : null })),
  };
}

// ---- Shopify store stock (read only) ----
const env = (n: string) => (Deno.env.get(n) || '').trim();
const shopDomain = () => env('SHOPIFY_SHOP_DOMAIN') || 'mdppwz-j0.myshopify.com';
async function shopifyToken() {
  if (env('SHOPIFY_ADMIN_TOKEN')) return env('SHOPIFY_ADMIN_TOKEN');
  if (!env('SHOPIFY_CLIENT_ID') || !env('SHOPIFY_CLIENT_SECRET')) return null;
  const res = await fetch(`https://${shopDomain()}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env('SHOPIFY_CLIENT_ID'), client_secret: env('SHOPIFY_CLIENT_SECRET') }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Shopify refused the app key (HTTP ${res.status})`);
  return json.access_token as string;
}

export async function readStoreStock(products: any[]): Promise<{ status: string; sources: Source[]; unknown: string[] }> {
  const linked = products.filter((p) => /^\d+$/.test(String(p.shopify_variant_id || '')));
  const unlinked = products.filter((p) => !linked.includes(p)).map((p) => p.id);
  let token: string | null = null;
  try { token = await shopifyToken(); } catch (e) { console.error('availability:', (e as Error).message); return { status: 'sign_in_failed', sources: [], unknown: products.map((p) => p.id) }; }
  if (!token) return { status: 'not_set_up', sources: [], unknown: products.map((p) => p.id) };
  if (!linked.length) return { status: 'ok', sources: [], unknown: unlinked };
  const res = await fetch(`https://${shopDomain()}/admin/api/2025-07/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({
      query: 'query($ids:[ID!]!){ nodes(ids:$ids){ ... on ProductVariant { id inventoryItem { inventoryLevels(first:10){ nodes { location { id } quantities(names:["available"]){ name quantity } } } } } } }',
      variables: { ids: linked.map((p) => `gid://shopify/ProductVariant/${p.shopify_variant_id}`) },
    }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json.errors) {
    const msg = JSON.stringify(json.errors || res.status);
    console.error('availability: Shopify read failed', msg.slice(0, 300));
    return { status: /access|scope|denied/i.test(msg) ? 'missing_permission' : 'read_failed', sources: [], unknown: products.map((p) => p.id) };
  }
  const byGid = new Map(Object.entries(LOCATION_GIDS).map(([k, v]) => [v, k]));
  const sources: Source[] = [];
  const unknown = [...unlinked];
  for (const p of linked) {
    const node = (json.data?.nodes || []).find((n: any) => n && n.id === `gid://shopify/ProductVariant/${p.shopify_variant_id}`);
    if (!node) { unknown.push(p.id); continue; }
    for (const lvl of node.inventoryItem?.inventoryLevels?.nodes || []) {
      const loc = byGid.get(lvl.location?.id);
      const q = (lvl.quantities || []).find((x: any) => x.name === 'available');
      if (loc && q) sources.push({ product_id: p.id, kind: 'on_hand', location: loc, qty: Number(q.quantity) });
    }
  }
  return { status: 'ok', sources, unknown };
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let me = null;
    try { me = await base44.auth.me(); } catch { /* shoppers may be signed out */ }
    const staff = !!me && STAFF.includes(me.role);
    const company = companyOf(me);
    const body = await req.json().catch(() => ({}));
    const home = LOCATION_GIDS[body?.location] ? body.location : 'fort_myers';
    const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 50);
    if (!items.length) return Response.json({ error: 'Nothing to check' }, { status: 400 });

    const products: any[] = [];
    const lines: Line[] = [];
    for (const it of items) {
      let p = null;
      try { p = await base44.asServiceRole.entities.Product.get(String(it.product_id)); } catch { /* unknown */ }
      if (!p) continue;
      if (!products.find((x) => x.id === p.id)) products.push(p);
      lines.push({ product_id: p.id, name: p.name, qty: Number(it.quantity) || 1 });
    }
    if (!lines.length) return Response.json({ error: 'Those products are not on file' }, { status: 404 });

    const store = await readStoreStock(products);
    const incoming: Source[] = [];
    for (const p of products) {
      const rows = await base44.asServiceRole.entities.StockIncoming.filter({ product_id: p.id });
      for (const r of rows) {
        if (companyOf(r) !== company || r.status !== 'expected') continue;
        incoming.push({ product_id: p.id, kind: r.kind, location: r.location, qty: Number(r.quantity), eta: r.eta });
      }
    }
    const transferHours = Math.min(168, Math.max(1, Number(env('SCR_TRANSFER_HOURS')) || 24));
    const plan = planAvailability({ home, now: new Date().toISOString(), lines, sources: [...store.sources, ...incoming], transferHours, unknown: store.unknown });
    const view = customerView(plan);
    return Response.json(staff ? { ...view, plan, shopify: store.status } : { ...view, shopify: store.status });
  } catch (error) {
    console.error('availability error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
