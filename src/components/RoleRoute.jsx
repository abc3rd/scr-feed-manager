import React from 'react';
import { Navigate, Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { homePathFor } from '@/lib/roles';
import { Button } from '@/components/ui/button';

// Wrap a page element so only the listed roles can view it.
// Loading -> spinner (never bounce a signed-in phone to login while the
// session check runs). Unauthenticated -> login with returnTo.
// Wrong role -> plain explanation + link home, not a silent bounce.
export default function RoleRoute({ allow, children }) {
  const { user, isLoadingAuth, authChecked } = useAuth();
  const location = useLocation();
  if (isLoadingAuth || !authChecked) {
    return <div className="flex items-center justify-center py-20"><div className="w-7 h-7 border-4 border-muted border-t-fuchsia-600 rounded-full animate-spin" /></div>;
  }
  if (!user) return <Navigate to={`/login?returnTo=${encodeURIComponent(location.pathname)}`} replace />;
  if (!allow.includes(user.role)) {
    return (
      <div className="text-center py-16 space-y-4 px-4">
        <h1 className="font-heading font-bold text-xl">This page is for {allow.join(' / ')}</h1>
        <p className="text-muted-foreground">You're signed in as {user.email} ({user.role}). If that role is wrong, an owner or admin can fix it under Staff.</p>
        <Button asChild className="h-11"><Link to={homePathFor(user)}>Go to my home</Link></Button>
      </div>
    );
  }
  return children;
}
