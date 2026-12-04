import { describe, it, expect } from 'vitest';
import { shownMembership, MEMBERSHIP_TIERS } from '../src/lib/loyalty.js';
import { navForRole } from '../src/lib/roles.js';

describe('Stars tier preview', () => {
  it('lists every tier the app has', () => {
    expect(MEMBERSHIP_TIERS.map((t) => t.value)).toEqual(['free', 'paid']);
  });

  it('an admin sees the tier they pick to preview', () => {
    const admin = { role: 'admin', membership: 'free' };
    expect(shownMembership(admin, 'paid')).toBe('paid');
    expect(shownMembership(admin, 'free')).toBe('free');
  });

  it('an owner can preview tiers too', () => {
    expect(shownMembership({ role: 'owner' }, 'paid')).toBe('paid');
  });

  it('a customer always sees their own tier, whatever is asked', () => {
    const customer = { role: 'customer', membership: 'free' };
    expect(shownMembership(customer, 'paid')).toBe('free');
  });

  it('an unknown preview falls back to the user\'s own tier', () => {
    expect(shownMembership({ role: 'admin', membership: 'paid' }, 'gold')).toBe('paid');
    expect(shownMembership({ role: 'admin' }, undefined)).toBe('free');
  });

  it('the admin menu reaches Stars (in More)', () => {
    const nav = navForRole('admin');
    const all = [...nav.main, ...nav.more.flatMap((g) => g.items)].map((i) => i.to);
    expect(all).toContain('/stars');
  });
});
