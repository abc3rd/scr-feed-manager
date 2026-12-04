import React, { useState, useRef, useEffect, Suspense } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Settings, ArrowLeft, Repeat2, MoreHorizontal, LifeBuoy, UserCircle } from 'lucide-react';
import { motion } from 'framer-motion';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { useCart } from '@/lib/CartContext';
import { useAuth } from '@/lib/AuthContext';
import { cn } from '@/lib/utils';
import { availableQty } from '@/lib/stock';
import { navForRole, homePathFor, roleOf } from '@/lib/roles';

// Omega Helpdesk: every app keeps a magenta Support link one tap away.
const SUPPORT_URL = 'https://omega-helpdesk-edce1792.base44.app/Support';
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
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [quickReordering, setQuickReordering] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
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

  const { main: navItems, more: moreGroups } = navForRole(isAuthenticated && user ? roleOf(user) : null);
  const moreItems = moreGroups.flatMap((g) => g.items);

  const belongsTo = (path, root) => path === root || path.startsWith(root + '/');
  const isActive = (item) => belongsTo(location.pathname, item.to);
  const moreActive = !navItems.some(isActive) && moreItems.some(isActive);

  const showBack = location.pathname !== '/' && !navItems.some((item) => item.to === location.pathname);

  const tabRoots = navItems.map((item) => item.to);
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
              <span className="text-primary">SCR</span> Feed
            </Link>
          )}
          <div className="flex items-center gap-3">
            {isAuthenticated && user && (
              <span className="text-xs text-muted-foreground hidden sm:inline">{user.email}</span>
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
          {/* Only the page content fades in; the header and bottom menu stay still. */}
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15, ease: 'easeOut' }}>
            <Outlet />
          </motion.div>
        </Suspense>
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 border-t bg-background/95 backdrop-blur pb-safe">
        <div className="mx-auto max-w-2xl grid grid-flow-col auto-cols-fr h-16 px-safe-sm">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            const badge = item.cart ? count : 0;
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => handleTabClick(item.to)}
                aria-current={active ? 'page' : undefined}
                aria-label={badge > 0 ? `${item.label}, ${badge} item${badge === 1 ? '' : 's'}` : item.label}
                className={cn(
                  'relative flex flex-col items-center justify-center gap-1 min-h-11 min-w-0 transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {active && <span className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-primary" aria-hidden="true" />}
                <span className="relative">
                  <Icon className="h-6 w-6" strokeWidth={active ? 2.4 : 1.8} />
                  {badge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 bg-primary text-primary-foreground text-[11px] font-semibold rounded-full h-[18px] min-w-[18px] px-1 flex items-center justify-center">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </span>
                <span className={cn('text-xs leading-none truncate max-w-full', active && 'font-semibold')}>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className={cn(
              'relative flex flex-col items-center justify-center gap-1 min-h-11 min-w-0 transition-colors',
              moreActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {moreActive && <span className="absolute top-0 inset-x-5 h-0.5 rounded-full bg-primary" aria-hidden="true" />}
            <MoreHorizontal className="h-6 w-6" strokeWidth={moreActive ? 2.4 : 1.8} />
            <span className={cn('text-xs leading-none', moreActive && 'font-semibold')}>More</span>
          </button>
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl max-h-[85vh] overflow-y-auto pb-safe px-4">
          <SheetHeader className="text-left">
            <SheetTitle>More</SheetTitle>
            <SheetDescription>Everything else in the app, in one place.</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-5">
            {moreGroups.map((group) => (
              <section key={group.title}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{group.title}</h3>
                <div className="grid grid-cols-1 gap-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = isActive(item);
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setMoreOpen(false)}
                        aria-current={active ? 'page' : undefined}
                        className={cn('flex items-center gap-3 rounded-xl px-3 min-h-12 py-2 hover:bg-accent', active && 'bg-accent')}
                      >
                        <span className="h-10 w-10 shrink-0 rounded-lg bg-muted flex items-center justify-center">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium">{item.label}</span>
                          {item.hint && <span className="block text-sm text-muted-foreground truncate">{item.hint}</span>}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            ))}

            <section className="border-t pt-4 space-y-1">
              <a
                href={SUPPORT_URL}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-xl px-3 min-h-12 py-2 hover:bg-accent"
              >
                <span className="h-10 w-10 shrink-0 rounded-lg flex items-center justify-center text-white" style={{ backgroundColor: '#ea00ea' }}>
                  <LifeBuoy className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-medium" style={{ color: '#ea00ea' }}>Support</span>
                  <span className="block text-sm text-muted-foreground">Report a problem with the app</span>
                </span>
              </a>
              {isAuthenticated && (
                <>
                  <button type="button" onClick={() => { setMoreOpen(false); setSettingsOpen(true); }} className="w-full flex items-center gap-3 rounded-xl px-3 min-h-12 py-2 hover:bg-accent text-left">
                    <span className="h-10 w-10 shrink-0 rounded-lg bg-muted flex items-center justify-center"><UserCircle className="h-5 w-5" /></span>
                    <span className="font-medium">Account</span>
                  </button>
                  <button type="button" onClick={() => { setMoreOpen(false); logout(); }} className="w-full flex items-center gap-3 rounded-xl px-3 min-h-12 py-2 hover:bg-accent text-left">
                    <span className="h-10 w-10 shrink-0 rounded-lg bg-muted flex items-center justify-center"><LogOut className="h-5 w-5" /></span>
                    <span className="font-medium">Sign out</span>
                  </button>
                </>
              )}
            </section>
          </div>
        </SheetContent>
      </Sheet>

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