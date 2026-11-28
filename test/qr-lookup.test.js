import { describe, it, expect } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import lookup from '../base44/functions/qr-lookup/entry.ts';
import { jsonRequest } from './helpers.js';

// QR dictionary: a Product QR code is the product's id. Looking it up returns
// the one stored record for that id: same code, same answer, for any person or
// AI, with no search, guess or prompt in between.
const hay = { id: 'p_hay', name: 'Floralta round bale', price: 78.75, unit_of_measure: 'bale',
  shopify_variant_id: '111', shopify_handle: 'floralta-round-bale', is_active: true, stock_quantity: 4 };

describe('qr-lookup', () => {
  it('returns the fixed product record for a Product QR code', async () => {
    useFakeBase44({ products: [hay] });
    const r = await (await lookup(jsonRequest({ code: 'p_hay', o: 'WEB-1002' }))).json();
    expect(r).toEqual({
      kind: 'product', code: 'p_hay', name: 'Floralta round bale', price: 78.75, unit_of_measure: 'bale',
      shopify_variant_id: '111', store_url: 'https://scrfeed.com/variants/111', orderable: true, from_order: 'WEB-1002',
    });
  });

  it('gives the same answer every time', async () => {
    useFakeBase44({ products: [hay] });
    const a = await (await lookup(jsonRequest({ code: 'p_hay' }))).json();
    const b = await (await lookup(jsonRequest({ code: 'p_hay' }))).json();
    expect(a).toEqual(b);
  });

  it('an unknown code is a plain not-found, never a best guess', async () => {
    useFakeBase44({ products: [hay] });
    const res = await lookup(jsonRequest({ code: 'Floralta' }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ kind: 'unknown', code: 'Floralta' });
  });
});
