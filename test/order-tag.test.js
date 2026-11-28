import { describe, it, expect } from 'vitest';
import { orderTag, lastFour, storeProductUrl } from '../src/lib/orderTag.js';

describe('order tag', () => {
  it('shows the name and the last four of the Shopify order number', () => {
    expect(orderTag({ customer_name: 'Angela M Lanier', shopify_order_name: '#1002', order_number: 'WEB-1002' }))
      .toBe('Angela M Lanier · ••••1002');
  });
  it('falls back to the app order number, and to a plain label with no name', () => {
    expect(orderTag({ order_number: 'ORD-6B0AF475' })).toBe('No name on order · ••••F475');
    expect(lastFour(null)).toBe('');
  });
});

describe('no-account Product QR', () => {
  it('opens that exact variant on scrfeed.com, then the product page, and never a search', () => {
    expect(storeProductUrl({ shopify_variant_id: '111', shopify_handle: 'floralta-round-bale' })).toBe('https://scrfeed.com/variants/111');
    expect(storeProductUrl({ shopify_handle: 'floralta-round-bale' })).toBe('https://scrfeed.com/products/floralta-round-bale');
    expect(storeProductUrl({ name: 'Sweet feed' })).toBeNull();
  });
});
