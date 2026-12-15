import React, { createContext, useState, useContext, useEffect, useCallback } from 'react';
import { base44, supabase } from '@/api/base44Client';
const AuthContext = createContext();
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const checkUserAuth = useCallback(async () => {
    try { const u = await Promise.race([base44.auth.me(), new Promise((_,rej)=>setTimeout(()=>rej(new Error('auth timeout')),8000))]); setUser(u); setIsAuthenticated(true); }
    catch { setUser(null); setIsAuthenticated(false); }
    setIsLoadingAuth(false); setAuthChecked(true);
  }, []);
  useEffect(() => {
    checkUserAuth();
    // Supabase deadlocks if its own methods are awaited inside the
    // onAuthStateChange callback; defer the profile lookup a tick.
    const { data } = supabase.auth.onAuthStateChange(() => { setTimeout(checkUserAuth, 0); });
    return () => data.subscription.unsubscribe();
  }, [checkUserAuth]);
  const logout = (shouldRedirect = true) => { setUser(null); setIsAuthenticated(false); base44.auth.logout(shouldRedirect ? window.location.href : null); };
  const navigateToLogin = () => base44.auth.redirectToLogin(window.location.href);
  return <AuthContext.Provider value={{ user, isAuthenticated, isLoadingAuth, isLoadingPublicSettings: false, authError: null, appPublicSettings: null, authChecked, logout, navigateToLogin, checkUserAuth, checkAppState: checkUserAuth }}>{children}</AuthContext.Provider>;
};
export const useAuth = () => { const c = useContext(AuthContext); if (!c) throw new Error('useAuth must be used within an AuthProvider'); return c; };
