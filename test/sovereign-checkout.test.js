import { describe, it, expect } from 'vitest';
import { createCheckout, shopifyCartUrl } from '../api/checkout.js';

// Minimal fake Supabase service client: chainable select/eq/ilike/
// maybeSingle + insert/update recording.
function fakeService({ products = [], users = [] } = {}) {
  const inserts = [];
  const tables = { feedmanager_products: products, feedmanager_users: users };
  return {
    inserts,
    from(table) {
      const rows = tables[table] || [];
      let filtered = rows;
      const q = {
        select: () => q,
        eq: (col, val) => { filtered = filtered.filter((r) => String(r[col]) === String(val)); return q; },
        ilike: (col, val) => { filtered = filtered.filter((r) => String(r[col]).toLowerCase() === String(val).toLowerCase()); return q; },
        maybeSingle: async () => ({ data: filtered[0] || null, error: null }),
        insert: async (row) => { inserts.push({ table, row }); return { error: null }; },
        update: () => ({ eq: async () => ({ error: null }) }),
      };
      return q;
    },
  };
}

const pellet = {
  base44_id: 'p1', name: 'Tribute Kalm N EZ', price: '25.59',
  unit_of_measure: 'bag', stock_quantity: '0', reserved_quantity: '0',
  is_active: 'true', track_stock: 'false', shopify_variant_id: '68445086580973',
};

describe('sovereign checkout hands the cart to Shopify', () => {
  it('guest checkout creates order + pick ticket and returns cart URL', async () => {
    const svc = fakeService({ products: [pellet] });
    const out = await createCheckout(svc, { items: [{ product_id: 'p1', quantity: 2 }] }, null);
    expect(out.status).toBe(200);
    const url = new URL(out.body.url);
    expect(url.origin).toBe('https://scrfeed.com');
    expect(url.pathname).toBe('/cart/68445086580973:2');
    expect(url.searchParams.get('attributes[SCR order]')).toBe(out.body.order_number);
    expect(out.body.total).toBe(51.18);
    expect(svc.inserts.map((i) => i.table)).toEqual(['feedmanager_orders', 'feedmanager_pick_tickets']);
  });

  it('uncounted Shopify stock does not block; counted stock does', async () => {
    const svc = fakeService({ products: [pellet] });
    expect((await createCheckout(svc, { items: [{ product_id: 'p1', quantity: 30 }] }, null)).status).toBe(200);
    const counted = { ...pellet, track_stock: 'true', stock_quantity: '3' };
    const out = await createCheckout(fakeService({ products: [counted] }),
      { items: [{ product_id: 'p1', quantity: 4 }] }, null);
    expect(out.status).toBe(400);
    expect(out.body.error).toMatch(/Only 3/);
  });

  it('refuses no-price and non-Shopify products, creates nothing', async () => {
    const svc = fakeService({ products: [{ ...pellet, price: '0' }] });
    expect((await createCheckout(svc, { items: [{ product_id: 'p1', quantity: 1 }] }, null)).status).toBe(400);
    expect(svc.inserts).toHaveLength(0);
    const svc2 = fakeService({ products: [{ ...pellet, shopify_variant_id: null }] });
    expect((await createCheckout(svc2, { items: [{ product_id: 'p1', quantity: 1 }] }, null)).status).toBe(400);
    expect(svc2.inserts).toHaveLength(0);
  });

  it('barn QR order requires the matching signed-in member', async () => {
    const member = { email: 'member@example.com', barn_qr_id: 'BARN1', full_name: 'Member' };
    const svc = fakeService({ products: [pellet], users: [member] });
    const guest = await createCheckout(svc, { items: [{ product_id: 'p1', quantity: 1 }], barn_qr_id: 'BARN1' }, null);
    expect(guest.status).toBe(401);
    const mine = await createCheckout(svc, { items: [{ product_id: 'p1', quantity: 1 }], barn_qr_id: 'BARN1' },
      { id: 'u1', email: 'Member@Example.com' });
    expect(mine.status).toBe(200);
    expect(new URL(mine.body.url).searchParams.get('checkout[email]')).toBe('Member@Example.com');
  });

  it('cart URL merges repeated variants', () => {
    const url = shopifyCartUrl({
      lines: [{ variantId: '1', quantity: 1 }, { variantId: '1', quantity: 2 }],
      orderNumber: 'ORD-X', fulfillment: 'Pickup at the yard',
    });
    expect(new URL(url).pathname).toBe('/cart/1:3');
  });
});
