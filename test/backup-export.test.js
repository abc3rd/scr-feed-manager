import { describe, it, expect } from 'vitest';
import { useFakeBase44 } from './fakes/base44-sdk.js';
import handler, { BACKUP_TABLES } from '../base44/functions/backup-export/entry.ts';

// The fake runtime's secrets.get(name) returns `test-${name}`.
const KEY = 'test-SCR_BACKUP_KEY';
const req = (body, headers = {}) => new Request('https://scr.test/backup-export', {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});

describe('backup-export', () => {
  it('refuses a call without the backup key', async () => {
    useFakeBase44({ products: [{ id: 'p1', name: 'Hay' }] });
    const res = await handler(req({ entity: 'Product' }));
    expect(res.status).toBe(401);
  });

  it('refuses a wrong key, even from a signed-in customer', async () => {
    useFakeBase44({ user: { id: 'c1', role: 'customer' }, products: [{ id: 'p1' }] });
    const res = await handler(req({ entity: 'Product' }, { 'x-scr-backup-key': 'nope' }));
    expect(res.status).toBe(401);
  });

  it('refuses a table that is not on the backup list', async () => {
    useFakeBase44();
    const res = await handler(req({ entity: 'Secrets' }, { 'x-scr-backup-key': KEY }));
    expect(res.status).toBe(400);
  });

  it('returns every row of a table, past one page', async () => {
    const products = Array.from({ length: 1203 }, (_, i) => ({ id: `p${i}`, name: `Item ${i}` }));
    useFakeBase44({ products });
    const res = await handler(req({ entity: 'Product' }, { 'x-scr-backup-key': KEY }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.entity).toBe('Product');
    expect(body.count).toBe(1203);
    expect(body.rows[1202].name).toBe('Item 1202');
  });

  it('covers the feed app tables', () => {
    expect(BACKUP_TABLES).toEqual(expect.arrayContaining(['Product', 'Order', 'PickTicket', 'Announcement', 'Reward', 'StarsMember', 'User']));
  });
});
