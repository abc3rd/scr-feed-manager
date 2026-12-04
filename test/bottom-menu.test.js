import { describe, it, expect } from 'vitest';
import { navForRole, roleOf } from '../src/lib/roles.js';

const ROLES = [null, 'customer', 'staff', 'admin', 'owner'];
const allPaths = (nav) => [...nav.main, ...nav.more.flatMap((g) => g.items)].map((i) => i.to);

describe('bottom menu', () => {
  it('keeps at most 4 main tabs (plus More) for every role', () => {
    for (const r of ROLES) {
      const nav = navForRole(r);
      expect(nav.main.length).toBeGreaterThan(0);
      expect(nav.main.length).toBeLessThanOrEqual(4);
    }
  });

  it('gives every tab an icon and a word label', () => {
    for (const r of ROLES) {
      for (const item of [...navForRole(r).main, ...navForRole(r).more.flatMap((g) => g.items)]) {
        expect(item.icon).toBeTruthy();
        expect(typeof item.label).toBe('string');
        expect(item.label.length).toBeGreaterThan(1);
      }
    }
  });

  it('shows no screen twice in one menu', () => {
    for (const r of ROLES) {
      const paths = allPaths(navForRole(r));
      expect(new Set(paths).size).toBe(paths.length);
    }
  });

  it('puts the cart on the main bar for shoppers', () => {
    expect(navForRole(null).main.map((i) => i.to)).toContain('/cart');
    expect(navForRole('customer').main.map((i) => i.to)).toContain('/cart');
  });

  it('keeps every screen the old menus had', () => {
    const old = {
      customer: ['/shop', '/orders', '/calendar', '/stars', '/news', '/talk'],
      staff: ['/fulfillment', '/live', '/inventory', '/calendar', '/count', '/today', '/talk'],
      admin: ['/fulfillment', '/live', '/inventory', '/calendar', '/count', '/today', '/customers', '/stars', '/staff-manage', '/talk'],
      owner: ['/owner-list', '/live', '/approvals', '/loans', '/pad-archive'],
    };
    for (const [role, paths] of Object.entries(old)) {
      const now = allPaths(navForRole(role));
      for (const p of paths) expect(now).toContain(p);
    }
  });

  it('treats new sign-ups (platform role "user") as customers', () => {
    expect(roleOf({ role: 'user' })).toBe('customer');
    expect(roleOf({ role: 'staff' })).toBe('staff');
    expect(roleOf(null)).toBe(null);
  });
});
