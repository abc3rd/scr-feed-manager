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
  it('opens the product on scrfeed.com, or a store search if it has no handle', () => {
    expect(storeProductUrl({ shopify_handle: 'floralta-round-bale' })).toBe('https://scrfeed.com/products/floralta-round-bale');
    expect(storeProductUrl({ name: 'Sweet feed' })).toBe('https://scrfeed.com/search?q=Sweet%20feed');
  });
});
