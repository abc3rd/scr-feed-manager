import React from 'react';

// "Powered by Omega UI" mark plus a way for other business owners to reach
// Omega UI (inventory tracking, e-commerce to store bridging). Shown on
// receipts and Stars pages: every SCR touchpoint also advertises Omega UI.
const OMEGA_EMAIL = 'ucp@syncloudconnect.com';
const OMEGA_SITE = 'https://nexus.syncloudconnect.store';

export default function OmegaUiCard({ compact = false }) {
  const subject = encodeURIComponent('Business owner: inventory and e-commerce help');
  return (
    <div className="rounded-lg border p-3 text-sm space-y-1 break-inside-avoid" style={{ borderColor: '#ea00ea55' }}>
      <a href={OMEGA_SITE} className="flex items-center gap-2 font-semibold hover:underline">
        <img src="/omega-ui-symbol.png" alt="Omega UI logo" width={36} height={36} className="rounded" />
        <span>Powered by <span style={{ color: '#ea00ea' }}>OMEGA UI</span></span>
      </a>
      {!compact && (
        <p className="text-muted-foreground">
          Own a business? If your online store and your shop shelves don't match, or you just need to track
          inventory of any kind, Omega UI builds this for you.
        </p>
      )}
      <p>
        <a href={`mailto:${OMEGA_EMAIL}?subject=${subject}`} className="font-medium underline">Talk to Omega UI</a>
        <span className="text-muted-foreground"> · {OMEGA_EMAIL}</span>
      </p>
    </div>
  );
}
