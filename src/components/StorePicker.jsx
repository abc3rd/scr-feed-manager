import React from 'react';
import { seesAllLocations } from '@/lib/roles';

export const STORE_NAMES = { fort_myers: 'Fort Myers', labelle: 'LaBelle' };

// The store a staff member works in; people who cover both pick each time.
export const defaultStore = (user) => (user?.location === 'labelle' ? 'labelle' : 'fort_myers');
export const canPickStore = (user) => seesAllLocations(user);

export default function StorePicker({ user, value, onChange }) {
  if (!canPickStore(user)) return <span className="text-sm text-muted-foreground">{STORE_NAMES[value]}</span>;
  return (
    <select
      aria-label="Store"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 rounded-md border bg-background px-2 text-sm"
    >
      {Object.entries(STORE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}
