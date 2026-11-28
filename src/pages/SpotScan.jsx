import React from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { isStaffRole } from '@/lib/roles';

// A scanned shelf label (/s/<code>). Staff go straight to the aisle photo count
// for that spot. Anyone else just learns what the label is; it never opens
// stock information.
export default function SpotScan() {
  const { code } = useParams();
  const { user, isLoadingAuth } = useAuth();
  if (isLoadingAuth) return null;
  if (isStaffRole(user)) return <Navigate to={`/count?spot=${encodeURIComponent(code || '')}`} replace />;
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6 text-center">
      <div className="space-y-2 max-w-sm">
        <p className="font-heading font-bold text-xl">Sweet Cypress Ranch shelf label</p>
        <p className="text-muted-foreground">This label is for store staff to count stock. Looking for a product? Scan the product's own code or visit scrfeed.com.</p>
      </div>
    </div>
  );
}
