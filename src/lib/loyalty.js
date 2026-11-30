// Stars Club helpers. Stars are earned (one per dollar on completed orders) and
// never reduce the price of a sale (ADR 0001, syncloudconnect-main).
export const MEMBERSHIP_TIERS = [
  { value: 'free', label: 'Free Member' },
  { value: 'paid', label: 'Paid Member' },
];

const TIER_VALUES = MEMBERSHIP_TIERS.map((t) => t.value);

export function membershipLabel(user) {
  return user?.membership === 'paid' ? 'Paid Member' : 'Free Member';
}

// The tier the Stars page shows. Admins and the owner may preview any tier;
// everyone else always sees their own.
export function shownMembership(user, preview) {
  const own = TIER_VALUES.includes(user?.membership) ? user.membership : 'free';
  const canPreview = user?.role === 'admin' || user?.role === 'owner';
  if (canPreview && TIER_VALUES.includes(preview)) return preview;
  return own;
}
