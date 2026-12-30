import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { cn } from '@/lib/utils';
import ProductCard from '@/components/ProductCard';
import TrendingNow from '@/components/TrendingNow';
import LoyaltyBadge from '@/components/LoyaltyBadge';
import LoyaltyProgress from '@/components/LoyaltyProgress';
import AnnouncementBanner from '@/components/AnnouncementBanner';
import PullToRefresh from '@/components/PullToRefresh';
import { RotateCw, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';

const CATEGORIES = ['all', 'hay', 'feed', 'grain', 'supplements', 'bedding', 'equipment', 'other'];
const PAGE_SIZE = 60;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default function Shop() {
  const { user, isAuthenticated } = useAuth();
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // The catalog is the full Shopify store (well over a thousand items), so
  // category and search are applied on the server.
  const productsQuery = useQuery({
    queryKey: ['products', 'active', category, term],
    queryFn: () => {
      const q = { is_active: true };
      if (category !== 'all') q.category = category;
      if (term) q.name = { $regex: escapeRegex(term), $options: 'i' };
      return base44.entities.Product.filter(q, 'name', PAGE_SIZE);
    },
  });
  const announcementsQuery = useQuery({
    queryKey: ['announcements', 'active'],
    queryFn: () => base44.entities.Announcement.filter({ is_active: true }, '-created_date', 5),
    staleTime: 60 * 1000,
  });
  const trendingQuery = useQuery({
    queryKey: ['trending-products'],
    queryFn: async () => (await base44.functions.invoke('trending-products', {})).data,
    staleTime: 5 * 60 * 1000,
  });

  const products = productsQuery.data || [];
  const announcements = announcementsQuery.data || [];
  const loading = productsQuery.isLoading;
  const refreshing = productsQuery.isFetching || announcementsQuery.isFetching;

  const refresh = () => Promise.all([productsQuery.refetch(), announcementsQuery.refetch(), trendingQuery.refetch()]);

  const filtered = products;
  const catalogError = /** @type {{ status?: number, response?: { status?: number } } | null} */ (productsQuery.error);
  const status = catalogError?.status || catalogError?.response?.status;
  const signInRequired = status === 401 || status === 403;

  return (
    <PullToRefresh onRefresh={refresh}>
    <div className="space-y-4">
      {isAuthenticated && user && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Welcome back</p>
              <p className="font-medium">{user.full_name || user.email}</p>
            </div>
            <LoyaltyBadge user={user} />
          </div>
          <LoyaltyProgress user={user} />
        </div>
      )}

      {announcements.length > 0 && (
        <div className="space-y-2">
          {announcements.map(a => <AnnouncementBanner key={a.id} announcement={a} />)}
        </div>
      )}

      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-heading font-bold text-xl mb-1">Feed &amp; Supplies</h2>
          <p className="text-sm text-muted-foreground">Fresh stock from the yard. Browse below or scan a QR code in the barn.</p>
        </div>
        <button onClick={refresh} className="h-11 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground" aria-label="Refresh products">
          <RotateCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
        </button>
      </div>

      <TrendingNow products={products} trending={trendingQuery.data?.trending} />

      <div className="relative">
        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search feed, hay, supplies"
          className="h-11 pl-9"
          aria-label="Search products"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4">
        {CATEGORIES.map(c => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={cn(
              'px-3 py-2 min-h-11 rounded-full text-sm whitespace-nowrap capitalize border',
              category === c
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-background border-border text-muted-foreground'
            )}
          >
            {c}
          </button>
        ))}
      </div>

      {productsQuery.isError ? (
        <div role="alert" className="rounded-lg border border-border p-6 text-center space-y-3">
          <p>{signInRequired ? 'Sign in to view the product catalog.' : 'Products could not be loaded. Please try again.'}</p>
          {signInRequired ? (
            <Link to="/login?returnTo=%2Fshop" className="inline-block rounded-lg bg-primary px-4 py-3 text-primary-foreground">Sign in</Link>
          ) : (
            <button onClick={refresh} className="rounded-lg bg-primary px-4 py-3 text-primary-foreground">Try again</button>
          )}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="aspect-[3/4] rounded-lg bg-muted animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-center text-muted-foreground py-12">{term ? `Nothing matches "${term}".` : 'Fresh count in progress — products appear here as staff count them in. Check back soon, or ask us in store.'}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {filtered.map(p => <ProductCard key={p.id} product={p} />)}
          </div>
          {filtered.length >= PAGE_SIZE && (
            <p className="text-center text-sm text-muted-foreground">Showing the first {PAGE_SIZE}. Search or pick a category to find more.</p>
          )}
        </>
      )}
    </div>
    </PullToRefresh>
  );
}