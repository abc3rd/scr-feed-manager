import React from 'react';
import { Navigate, useParams, Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { isStaffRole } from '@/lib/roles';
import { Button } from '@/components/ui/button';

// Shelf label (/s/:code): staff go to the count for that spot; everyone
// else gets a real next step, never a dead end.
export default function SpotScan() {
  const { code } = useParams();
  const { user, isLoadingAuth, authChecked } = useAuth();
  if (isLoadingAuth || !authChecked) return <div className="min-h-[60vh] flex items-center justify-center"><div className="w-7 h-7 border-4 border-muted border-t-fuchsia-600 rounded-full animate-spin" /></div>;
  if (isStaffRole(user)) return <Navigate to={`/count?spot=${encodeURIComponent(code || '')}`} replace />;
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6 text-center">
      <div className="space-y-4 max-w-sm w-full">
        <p className="font-heading font-bold text-xl">Sweet Cypress Ranch shelf label</p>
        <p className="text-muted-foreground">Label {code} is for store staff to count stock at LaBelle and Fort Myers. Staff: sign in and scan again to count this spot.</p>
        <div className="grid grid-cols-2 gap-2">
          <Button asChild className="h-11"><Link to={`/login?returnTo=${encodeURIComponent(`/s/${code}`)}`}>Staff sign-in</Link></Button>
          <Button asChild variant="outline" className="h-11"><Link to="/shop">Browse shop</Link></Button>
        </div>
        <Button asChild variant="outline" className="h-11 w-full"><Link to="/talk">Talk to Cowboy</Link></Button>
      </div>
    </div>
  );
}
