import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// Read-only check that the feed app can reach the Shopify store with the
// SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET app key (or SHOPIFY_ADMIN_TOKEN):
// gets a token, lists the app's granted scopes, and reads one order.
// Never writes anything to Shopify. Staff session or x-intake-key.

const env = (n: string) => (Deno.env.get(n) || '').trim();
const shop = () => env('SHOPIFY_SHOP_DOMAIN') || 'mdppwz-j0.myshopify.com';
const NEEDED = ['read_orders', 'write_orders', 'write_order_edits', 'read_merchant_managed_fulfillment_orders', 'write_merchant_managed_fulfillment_orders'];

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let allowed = !!env('SCR_INTAKE_KEY') && req.headers.get('x-intake-key') === env('SCR_INTAKE_KEY');
    if (!allowed) {
      const user = await base44.auth.me().catch(() => null);
      allowed = !!user && (user.role === 'admin' || user.role === 'staff');
    }
    if (!allowed) return Response.json({ error: 'Not allowed' }, { status: 403 });
    const { order_id } = await req.json().catch(() => ({}));

    let token = env('SHOPIFY_ADMIN_TOKEN');
    if (!token) {
      if (!env('SHOPIFY_CLIENT_ID') || !env('SHOPIFY_CLIENT_SECRET')) return Response.json({ ok: false, step: 'secrets', error: 'Shopify key not set' });
      const t = await fetch(`https://${shop()}/admin/oauth/access_token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env('SHOPIFY_CLIENT_ID'), client_secret: env('SHOPIFY_CLIENT_SECRET') }),
      });
      const raw = await t.text();
      let tj: any = {};
      try { tj = JSON.parse(raw); } catch { /* not JSON */ }
      if (!t.ok || !tj.access_token) {
        const id = env('SHOPIFY_CLIENT_ID');
        const rawId = Deno.env.get('SHOPIFY_CLIENT_ID') || '';
        const rawSecret = Deno.env.get('SHOPIFY_CLIENT_SECRET') || '';
        return Response.json({ ok: false, step: 'token', http: t.status, shopify_said: raw.slice(0, 300),
          client_id_start: id.slice(0, 8), client_id_length: id.length, client_id_had_spaces: rawId !== id,
          secret_length: env('SHOPIFY_CLIENT_SECRET').length, secret_had_spaces: rawSecret !== rawSecret.trim(),
          secret_starts_shpss: env('SHOPIFY_CLIENT_SECRET').startsWith('shpss_'),
          secret_same_as_client_id: env('SHOPIFY_CLIENT_SECRET') === id,
          secret_is_hex: /^[0-9a-f]+$/i.test(env('SHOPIFY_CLIENT_SECRET')) });
      }
      token = tj.access_token;
    }
    const query = `query Check($id: ID!) { currentAppInstallation { accessScopes { handle } } order(id: $id) { name displayFinancialStatus displayFulfillmentStatus capturable totalCapturableSet { shopMoney { amount } } } }`;
    const r = await fetch(`https://${shop()}/admin/api/2025-07/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query, variables: { id: `gid://shopify/Order/${order_id || '0'}` } }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || j.errors) return Response.json({ ok: false, step: 'read', http: r.status, error: j.errors });
    const scopes = (j.data?.currentAppInstallation?.accessScopes || []).map((s: any) => s.handle);
    const missing = NEEDED.filter((s) => !scopes.includes(s));
    return Response.json({ ok: missing.length === 0, scopes, missing, order: j.data?.order || null });
  } catch (error) {
    return Response.json({ ok: false, error: (error as Error).message }, { status: 500 });
  }
}
