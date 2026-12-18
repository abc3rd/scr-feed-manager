import React, { useState, useRef, useEffect, Suspense } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Settings, ArrowLeft, Repeat2, LayoutGrid, ShoppingCart } from 'lucide-react';
import CowboyWidget from '@/components/CowboyWidget';
import { useCart } from '@/lib/CartContext';
import { useAuth } from '@/lib/AuthContext';
import { cn } from '@/lib/utils';
import { availableQty } from '@/lib/stock';
import { navForRole, homePathFor } from '@/lib/roles';
import { base44 } from '@/api/base44Client';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useQuery } from '@tanstack/react-query';

export default function AppLayout() {
  const { count, addItem } = useCart();
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [quickReordering, setQuickReordering] = useState(false);
  // Recent orders shown inside the account dialog (lazy: only fetches when opened).
  const recentOrdersQuery = useQuery({
    queryKey: ['recent-orders', user?.id],
    enabled: !!isAuthenticated && !!user?.id && settingsOpen,
    queryFn: () => base44.entities.Order.filter({ user_id: user.id }, '-created_date', 3),
  });
  const recentOrders = recentOrdersQuery.data || [];

  // Track whether in-app navigation history exists so the back button can fall
  // back to a section root on cold deep links (no history to pop).
  const canGoBackRef = useRef(location.key !== 'default');
  useEffect(() => {
    if (location.key !== 'default') canGoBackRef.current = true;
  }, [location.key]);

  // Per-tab navigation stacks: each bottom tab remembers the last screen
  // visited within it so switching tabs restores that screen, and re-tapping
  // the active tab returns to its root. Routes and URLs are unchanged.
  const lastByTab = useRef({});

  const goBack = () => {
    if (canGoBackRef.current) {
      navigate(-1);
    } else {
      const fallback = location.pathname.startsWith('/orders') ? '/orders'
        : location.pathname.startsWith('/fulfillment') ? '/fulfillment'
        : homePathFor(user);
      navigate(fallback);
    }
  };

  // One-tap quick reorder: adds every item from the customer's most recent order
  // back to the cart, skipping anything now out of stock.
  const handleQuickReorder = async () => {
    const lastOrder = recentOrders[0];
    if (!lastOrder || !lastOrder.items?.length) {
      toast({ title: 'No previous order to reorder', variant: 'destructive' });
      return;
    }
    setQuickReordering(true);
    try {
      const ids = [...new Set((lastOrder.items || []).map((i) => i.product_id).filter((id) => /^[a-f0-9]{24}$/i.test(String(id))))];
      const products = ids.length ? await base44.entities.Product.filter({ id: { $in: ids } }, '-created_date', ids.length) : [];
      const byId = {};
      for (const p of products) byId[p.id] = p;
      let added = 0;
      const skipped = [];
      for (const item of lastOrder.items) {
        const product = byId[item.product_id];
        const available = product && product.is_active !== false ? availableQty(product) : 0;
        if (!product || available <= 0) { skipped.push(item.name); continue; }
        addItem({ id: product.id, name: product.name, unit_of_measure: product.unit_of_measure, price: product.price }, Number(item.quantity) || 1);
        added++;
      }
      if (added > 0) {
        toast({ title: `${added} item${added === 1 ? '' : 's'} added to cart`, description: skipped.length ? `Skipped (unavailable): ${skipped.join(', ')}` : undefined });
        setSettingsOpen(false);
        navigate('/cart');
      } else {
        toast({ title: 'Nothing to reorder', description: 'All items from your last order are unavailable.', variant: 'destructive' });
      }
    } catch (err) {
      toast({ title: 'Reorder failed', description: err.message, variant: 'destructive' });
    } finally {
      setQuickReordering(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await base44.functions.invoke('delete-account', {});
      setConfirmOpen(false);
      setSettingsOpen(false);
      toast({ title: 'Account deleted', description: 'Your account and data have been removed. Signing you out…' });
      setTimeout(() => logout(true), 600);
    } catch (err) {
      toast({ title: 'Deletion failed', description: err.response?.data?.error || err.message, variant: 'destructive' });
      setDeleting(false);
    }
  };

  const allNavItems = navForRole(user?.role);
  const navItems = allNavItems.length > 5 ? allNavItems.slice(0, 4) : allNavItems;

  const isActive = (item) =>
    item.exact ? location.pathname === item.to : location.pathname.startsWith(item.to);

  const showBack = location.pathname !== '/' && !navItems.some((item) => item.to === location.pathname);

  const belongsTo = (path, root) => path === root || path.startsWith(root + '/');
  const tabRoots = allNavItems.map((item) => item.to);
  const activeRoot = tabRoots.find((root) => belongsTo(location.pathname, root)) || null;
  useEffect(() => {
    if (activeRoot) lastByTab.current[activeRoot] = location.pathname;
  }, [location.pathname, activeRoot]);

  const handleTabClick = (root) => {
    if (activeRoot === root) {
      if (location.pathname !== root) navigate(root);
    } else {
      navigate(lastByTab.current[root] || root);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur pt-safe">
        <div className="mx-auto max-w-2xl flex items-center justify-between px-safe h-14">
          {showBack ? (
            <button onClick={goBack} className="h-11 w-11 md:h-auto md:w-auto flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Go back">
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <Link to="/" className="flex items-center gap-2 font-heading font-bold text-lg">
              <span className="text-primary">SCR</span> Feed<span className="h-2 w-2 rounded-full bg-fuchsia-500" aria-hidden="true" />
            </Link>
          )}
          <div className="flex items-center gap-3">
            <Link to="/cart" aria-label="Cart" className="relative h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground"><ShoppingCart className="h-5 w-5" />{count > 0 && <span className="absolute top-0 right-0 bg-fuchsia-600 text-white text-[11px] rounded-full h-5 min-w-5 px-1 flex items-center justify-center">{count}</span>}</Link>
            {isAuthenticated && user && (
              <span className="text-xs text-muted-foreground hidden sm:inline">{user.email} · {user.role}</span>
            )}
            {isAuthenticated ? (
              <div className="flex items-center gap-3">
                <button onClick={() => setSettingsOpen(true)} className="h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Settings">
                  <Settings className="h-4 w-4" />
                </button>
                <button onClick={() => logout()} className="h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Sign out">
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link to="/login" className="text-sm text-primary hover:underline">Sign in</Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-2xl px-4 py-4 pb-24 scroll-contain">
        <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="w-7 h-7 border-4 border-muted border-t-primary rounded-full animate-spin" /></div>}>
          <Outlet />
        </Suspense>
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 border-t bg-background/95 backdrop-blur pb-safe">
        <div className="mx-auto max-w-2xl flex items-stretch h-16 px-safe-sm overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => handleTabClick(item.to)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex flex-col items-center justify-center gap-0.5 flex-1 min-w-[64px] shrink-0 px-1 text-[11px] leading-tight min-h-11 snap-start',
                  active ? 'text-fuchsia-600 dark:text-fuchsia-400 font-semibold' : 'text-muted-foreground'
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="whitespace-nowrap">{item.label}</span>
                {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-fuchsia-500" aria-hidden="true" />}
                {item.badge > 0 && (
                  <span className="absolute top-1 right-1/3 bg-primary text-primary-foreground text-sm rounded-full h-5 min-w-5 px-1.5 flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          {allNavItems.length > 5 && (
            <button type="button" onClick={() => setMoreOpen(true)} aria-label="More sections"
              className="relative flex flex-col items-center justify-center gap-0.5 flex-1 min-w-[64px] shrink-0 px-1 text-[11px] leading-tight min-h-11 text-fuchsia-600 dark:text-fuchsia-400 font-semibold">
              <LayoutGrid className="h-5 w-5" /><span>More</span>
            </button>
          )}
        </div>
      </nav>
      <CowboyWidget />
      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>All sections{user?.role ? ` · ${user.role}` : ''}</DialogTitle>
          <DialogDescription>Everything your role can open.</DialogDescription></DialogHeader>
          <div className="grid grid-cols-3 gap-2 py-2">
            {allNavItems.map((item) => { const Icon=item.icon; return (
              <button key={item.to} type="button" onClick={() => { setMoreOpen(false); navigate(item.to); }}
                className="flex flex-col items-center justify-center gap-1 rounded-lg border p-3 min-h-[72px] text-sm font-medium hover:bg-accent">
                <Icon className="h-6 w-6" />{item.label}
              </button>); })}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Account</DialogTitle>
            <DialogDescription>Manage your account settings.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1 py-2">
            <p className="text-sm text-muted-foreground">Signed in as</p>
            <p className="font-medium">{user?.full_name || 'Member'}</p>
            <p className="text-sm text-muted-foreground">{user?.email}</p>
          </div>
          <div className="space-y-2 pt-3 border-t">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Recent Orders</p>
              <Link to="/orders" onClick={() => setSettingsOpen(false)} className="text-sm text-primary hover:underline">View all</Link>
            </div>
            {recentOrders.length > 0 && (
              <Button className="w-full h-11" onClick={handleQuickReorder} disabled={quickReordering}>
                <Repeat2 className="h-4 w-4" /> {quickReordering ? 'Adding…' : 'Quick reorder last order'}
              </Button>
            )}
            {recentOrdersQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : recentOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No orders yet.</p>
            ) : (
              <div className="space-y-1">
                {recentOrders.map(o => (
                  <Link key={o.id} to={`/orders/${o.id}`} onClick={() => setSettingsOpen(false)} className="flex justify-between items-center rounded-md p-2 hover:bg-accent">
                    <div>
                      <p className="text-sm font-medium">{o.order_number}</p>
                      <p className="text-sm text-muted-foreground">{new Date(o.created_date).toLocaleDateString()}</p>
                    </div>
                    <span className="text-sm font-medium">${Number(o.total).toFixed(2)}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <DialogFooter className="pt-2">
            <Button variant="destructive" onClick={() => setConfirmOpen(true)}>Delete Account</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete account?</DialogTitle>
            <DialogDescription>Are you absolutely sure you want to permanently delete your account? This action cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-2 gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeleteAccount} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Yes, delete'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}