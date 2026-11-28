import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// QR dictionary lookup. A Product QR code is the product's id, so a code
// resolves to exactly one stored record by id: same code, same answer, for any
// person or AI. No search, no fuzzy match, no prompt: an unknown code is a
// plain not-found. Public, read only, and it returns nothing about Customers
// (an order number from a receipt QR is echoed back as given, nothing more).

const STORE = 'https://scrfeed.com';

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const body: any = await req.json().catch(() => ({}));
    const code = String(body.code || '').trim();
    if (!code) return Response.json({ error: 'code is required' }, { status: 400 });

    const p = await base44.asServiceRole.entities.Product.get(code).catch(() => null);
    if (!p) return Response.json({ kind: 'unknown', code }, { status: 404 });

    const store_url = p.shopify_variant_id ? `${STORE}/variants/${p.shopify_variant_id}`
      : p.shopify_handle ? `${STORE}/products/${p.shopify_handle}` : null;
    return Response.json({
      kind: 'product',
      code: p.id,
      name: p.name,
      price: p.price ?? null,
      unit_of_measure: p.unit_of_measure || 'each',
      shopify_variant_id: p.shopify_variant_id || null,
      store_url,
      orderable: p.is_active !== false && Number(p.price) > 0 && !!store_url,
      ...(body.o ? { from_order: String(body.o).slice(0, 40) } : {}),
    });
  } catch (error) {
    console.error('qr-lookup error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
