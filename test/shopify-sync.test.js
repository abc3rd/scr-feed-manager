import { describe, it, expect } from 'vitest';
import { recordsFromProduct, locationKey, shopifyConfigured } from '../api/shopify-sync.js';

const adminProduct = {
  id: 'gid://shopify/Product/1', title: 'Coastal Square Bale', handle: 'coastal',
  productType: 'Hay', tags: [], description: '<p>Good hay</p>',
  featuredImage: { url: 'https://cdn.example/hay.jpg' },
  variants: { nodes: [{
    id: 'gid://shopify/ProductVariant/9', title: 'Default Title', sku: null,
    price: '12.50', inventoryPolicy: 'DENY', availableForSale: false, image: null,
    inventoryItem: { id: 'gid://shopify/InventoryItem/77', tracked: true,
      inventoryLevels: { nodes: [
        { location: { id: 'gid://shopify/Location/96752304365', name: 'Labelle' },
          quantities: [{ name: 'available', quantity: 3 }, { name: 'on_hand', quantity: 5 }] },
        { location: { id: 'gid://shopify/Location/96752337133', name: 'Ft. Myers Market' },
          quantities: [{ name: 'available', quantity: 0 }, { name: 'on_hand', quantity: 0 }] },
      ] } },
  }] },
};

describe('Shopify two-way sync mapping', () => {
  it('maps admin variant with per-location stock', () => {
    const [r] = recordsFromProduct(adminProduct, { admin: true });
    expect(r.shopify_variant_id).toBe('9');
    expect(r.shopify_inventory_item_id).toBe('77');
    expect(r.category).toBe('hay');
    expect(r.levels.labelle.on_hand).toBe(5);
    expect(r.levels.fort_myers.on_hand).toBe(0);
  });
  it('storefront records carry no stock (never overwrite counts)', () => {
    const sf = structuredClone(adminProduct);
    sf.variants.nodes[0].price = { amount: '12.50' };
    const [r] = recordsFromProduct(sf, { admin: false });
    expect(r.levels).toBeNull();
    expect(r.price).toBe(12.5);
  });
  it('resolves both store locations', () => {
    expect(locationKey('Labelle', '96752304365')).toBe('labelle');
    expect(locationKey('Ft. Myers Market', '96752337133')).toBe('fort_myers');
    expect(locationKey('Elsewhere', '1')).toBeNull();
  });
  it('credential state is env-driven', () => {
    const old = process.env.SHOPIFY_ADMIN_TOKEN;
    delete process.env.SHOPIFY_ADMIN_TOKEN;
    delete process.env.SHOPIFY_CLIENT_ID;
    delete process.env.SHOPIFY_CLIENT_SECRET;
    expect(shopifyConfigured()).toBe(false);
    process.env.SHOPIFY_ADMIN_TOKEN = 'test-only';
    expect(shopifyConfigured()).toBe(true);
    if (old) process.env.SHOPIFY_ADMIN_TOKEN = old; else delete process.env.SHOPIFY_ADMIN_TOKEN;
  });
});
