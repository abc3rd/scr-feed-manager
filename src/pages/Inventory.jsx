import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Boxes, Search, MapPin, AlertTriangle, Plus, QrCode, Tags, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import QrLabel from '@/components/QrLabel';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { LOCATION_LABELS, matchesLocation, seesAllLocations } from '@/lib/roles';
import { cn } from '@/lib/utils';

const CATEGORIES = ['hay', 'feed', 'grain', 'supplements', 'bedding', 'equipment', 'other'];

export default function Inventory() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [locFilter, setLocFilter] = useState('all');
  const showLocFilter = seesAllLocations(user);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [qrProduct, setQrProduct] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', sku: '', category: 'feed', location: 'labelle', price: '', stock_quantity: '0', unit_of_measure: 'each' });
  const addItem = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await base44.entities.Product.create({
        name: form.name.trim(), sku: form.sku.trim(), category: form.category,
        location: form.location, price: form.price === '' ? null : Number(form.price),
        stock_quantity: Number(form.stock_quantity) || 0, reserved_quantity: 0,
        unit_of_measure: form.unit_of_measure || 'each', is_active: true, track_stock: true,
      });
      toast({ title: 'Item added', description: `${form.name.trim()} is now in inventory.` });
      setForm({ name: '', sku: '', category: 'feed', location: form.location, price: '', stock_quantity: '0', unit_of_measure: 'each' });
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ['inventory-products'] });
    } catch (err) {
      toast({ title: 'Could not add item', description: err.message, variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const productsQuery = useQuery({
    queryKey: ['inventory-products'],
    queryFn: async () => {
      const all = await base44.entities.Product.filter({ is_active: true }, '-name', 1000);
      return all.filter((p) => matchesLocation(p, user));
    },
  });

  const products = productsQuery.data || [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (locFilter !== 'all' && p.location !== locFilter) return false;
      if (!q) return true;
      return (
        p.name?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q)
      );
    });
  }, [products, search, category, locFilter]);

  const grouped = useMemo(() => {
    const byCat = {};
    for (const p of filtered) {
      const c = p.category || 'other';
      (byCat[c] ||= []).push(p);
    }
    const known = CATEGORIES.filter((c) => byCat[c]?.length).map((c) => ({ category: c, items: byCat[c] }));
    const other = Object.keys(byCat).filter((c) => !CATEGORIES.includes(c)).flatMap((c) => byCat[c]);
    if (other.length) known.push({ category: 'other', items: other });
    return known;
  }, [filtered]);

  const isAdmin = user && (user.role === 'admin' || user.role === 'owner');
  const [syncing, setSyncing] = useState(false);
  const syncQuery = useQuery({
    queryKey: ['shopify-sync-status'],
    queryFn: async () => (await base44.functions.invoke('shopify-sync-status', {})).data,
  });
  const syncNow = async () => {
    setSyncing(true);
    try {
      const res = await base44.functions.invoke('shopify-sync-now', {});
      const pull = res.data?.pull;
      toast({ title: 'Shopify sync done', description: pull ? `${pull.variants} items, LaBelle ${pull.stock_totals?.labelle ?? '—'}, Fort Myers ${pull.stock_totals?.fort_myers ?? '—'}.` : 'Counts pushed.' });
      queryClient.invalidateQueries({ queryKey: ['inventory-products'] });
      queryClient.invalidateQueries({ queryKey: ['shopify-sync-status'] });
    } catch (err) {
      toast({ title: 'Shopify sync failed', description: err.message, variant: 'destructive' });
    } finally { setSyncing(false); }
  };
  const sync = syncQuery.data;

  const lowStockCount = filtered.filter(
    (p) => p.track_stock && p.reorder_threshold > 0 && p.stock_quantity <= p.reorder_threshold
  ).length;

  return (
    <div className="space-y-4 pb-6">
      <div className="flex items-center gap-2">
        <Boxes className="h-5 w-5" />
        <h1 className="font-heading font-bold text-xl flex-1">Inventory</h1>
        <Button onClick={() => setShowAdd((v) => !v)} className="h-11 bg-fuchsia-600 hover:bg-fuchsia-700 text-white">
          <Plus className="h-4 w-4" /> Add item
        </Button>
      </div>
      {showAdd && (
        <form onSubmit={addItem} className="grid grid-cols-2 gap-2 rounded-lg border p-3">
          <Input className="col-span-2" placeholder="Item name (required)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Input placeholder="SKU (optional)" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
          <Input placeholder="Price (blank = needs price)" inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          <Input placeholder="Counted quantity" inputMode="numeric" value={form.stock_quantity} onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })} />
          <Input placeholder="Unit (bag, bale, each…)" value={form.unit_of_measure} onChange={(e) => setForm({ ...form, unit_of_measure: e.target.value })} />
          <select className="h-11 rounded-md border border-input bg-transparent px-3 text-sm capitalize" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="h-11 rounded-md border border-input bg-transparent px-3 text-sm" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })}>
            <option value="labelle">LaBelle</option>
            <option value="fort_myers">Fort Myers</option>
          </select>
          <Button type="submit" disabled={saving} className="col-span-2 h-11 bg-fuchsia-600 hover:bg-fuchsia-700 text-white">{saving ? 'Saving…' : 'Save item'}</Button>
        </form>
      )}
      <div className="rounded-lg border p-3 space-y-2">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-4 w-4 text-fuchsia-600" />
          <p className="font-medium flex-1">Shopify sync</p>
          {isAdmin && (
            <Button className="h-11 bg-fuchsia-600 hover:bg-fuchsia-700 text-white" onClick={syncNow} disabled={syncing}>
              {syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {syncQuery.isLoading ? 'Checking sync…'
            : sync?.configured
              ? `Connected to scrfeed.com. ${sync.linked_products ?? 0} linked items. Last sync ${sync.last_pull_at ? new Date(sync.last_pull_at).toLocaleString() : 'not yet'}. ${sync.pending_pushes ? `${sync.pending_pushes} count push(es) waiting/retrying.` : 'No counts waiting.'}`
              : 'Catalog fields sync from scrfeed.com. Stock pull and count push need the Shopify admin credential in server settings — counts you submit are saved here and queued, never lost.'}
        </p>
        {sync?.queue?.length > 0 && (
          <ul className="text-sm space-y-1">
            {sync.queue.slice(0, 5).map((q, i) => (
              <li key={i} className="text-amber-700 dark:text-amber-400">
                Waiting: {q.product_name} · {q.location === 'fort_myers' ? 'Fort Myers' : 'LaBelle'} · {q.quantity} ({q.status}{q.last_error ? ` — ${q.last_error}` : ''})
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">Shopify owns names/prices. A staff count owns quantity at that store (LaBelle / Fort Myers) and pushes back to Shopify; a sync never overwrites a counted quantity still waiting to push.</p>
      </div>
      {user?.location && (
        <p className="text-sm text-muted-foreground flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" />
          {seesAllLocations(user)
            ? 'All locations'
            : LOCATION_LABELS[user.location] || user.location}
        </p>
      )}

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product or SKU…"
            className="pl-9"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-11 md:h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="all">All</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {showLocFilter && (
        <select
          value={locFilter}
          onChange={(e) => setLocFilter(e.target.value)}
          className="h-11 md:h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="all">All locations</option>
          {Object.entries(LOCATION_LABELS).filter(([k]) => k !== 'both').map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      )}

      {lowStockCount > 0 && (
        <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-400 font-medium">
          <AlertTriangle className="h-4 w-4" />
          {lowStockCount} product(s) below minimum — restock needed
        </div>
      )}

      {productsQuery.isLoading && (
        <p className="text-muted-foreground">Loading products…</p>
      )}
      {productsQuery.isError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-center space-y-2">
          <p className="font-medium">Inventory could not load — this is not an empty store.</p>
          <p className="text-sm text-muted-foreground">{productsQuery.error?.message || 'Connection problem.'}</p>
          <Button variant="outline" className="h-11" onClick={() => productsQuery.refetch()}>Try again</Button>
        </div>
      )}
      {!productsQuery.isLoading && !productsQuery.isError && products.length === 0 && (
        <div className="rounded-lg border p-5 text-center space-y-3">
          <Boxes className="h-10 w-10 mx-auto text-fuchsia-600" />
          <p className="font-heading font-bold text-lg">Inventory starts clean — both stores</p>
          <p className="text-muted-foreground">LaBelle (Mon–Fri 8–6, Sat 8–4) and Fort Myers (Mon–Fri 8–6, closed Sat) have no counted items yet. Add items as you count them in, print each item's QR label, or load the catalog once Brad picks the source — archived names/prices at zero counts, or the scrfeed.com catalog. The load path is ready; no old counts will be trusted.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button className="h-11 bg-fuchsia-600 hover:bg-fuchsia-700 text-white" onClick={() => setShowAdd(true)}><Plus className="h-4 w-4" /> Add item</Button>
            <Button asChild variant="outline" className="h-11"><Link to="/spots"><Tags className="h-4 w-4" /> Shelf labels / QR</Link></Button>
            <Button asChild variant="outline" className="h-11"><Link to="/count">Count stock</Link></Button>
          </div>
        </div>
      )}
      {!productsQuery.isLoading && !productsQuery.isError && products.length > 0 && filtered.length === 0 && (
        <p className="text-center py-10 text-muted-foreground">No items match that search/filter.</p>
      )}

      {grouped.map(({ category: cat, items }) => (
        <div key={cat} className="space-y-2">
          <h2 className="font-heading font-semibold text-sm uppercase tracking-wide text-muted-foreground capitalize">
            {cat} · {items.length}
          </h2>
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="text-left font-medium px-3 py-2">Product</th>
                    <th className="text-left font-medium px-3 py-2">SKU</th>
                    <th className="text-right font-medium px-3 py-2">LaBelle</th><th className="text-right font-medium px-3 py-2">Fort Myers</th><th className="text-right font-medium px-3 py-2">In Stock</th>
                    <th className="text-right font-medium px-3 py-2">Reserved</th>
                    <th className="text-right font-medium px-3 py-2">Available</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => {
                    const stock = p.stock_quantity || 0;
                    const reserved = p.reserved_quantity || 0;
                    const available = Math.max(0, stock - reserved);
                    const low = p.track_stock && p.reorder_threshold > 0 && stock <= p.reorder_threshold;
                    return (
                      <tr key={p.id} className={cn('border-t border-border', low && 'bg-red-50 dark:bg-red-950/20')}>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <p className="font-medium">{p.name}</p>
                            <button type="button" aria-label={`QR label for ${p.name}`} className="h-9 w-9 shrink-0 flex items-center justify-center text-fuchsia-600" onClick={() => setQrProduct(p)}><QrCode className="h-5 w-5" /></button>
                            {low && <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-red-600 text-white">LOW</span>}
                          </div>
                          <p className="text-xs text-muted-foreground capitalize">{p.unit_of_measure}</p>
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{p.sku || '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{p.stock_labelle_quantity ?? '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{p.stock_fort_myers_quantity ?? '—'}</td>
                        <td className={cn('px-3 py-2.5 text-right font-medium', low && 'text-red-600 dark:text-red-400')}>
                          {p.track_stock ? stock : 'count pending'}
                          {p.shopify_sync_status === 'push_failed' && <span className="block text-[10px] font-bold text-amber-600">SYNC RETRYING</span>}
                          {p.shopify_sync_status === 'push_pending' && <span className="block text-[10px] font-bold text-fuchsia-600">PUSHING</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right text-muted-foreground">
                          {p.track_stock ? reserved : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold">
                          {p.track_stock ? available : 'available'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ))}
      <Dialog open={!!qrProduct} onOpenChange={(o) => !o && setQrProduct(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Product QR label</DialogTitle></DialogHeader>
          {qrProduct && <QrLabel url={`${window.location.origin}/q/${qrProduct.id}`} title={qrProduct.name} subtitle={`${qrProduct.location === 'fort_myers' ? 'Fort Myers' : 'LaBelle'}${qrProduct.sku ? ` · SKU ${qrProduct.sku}` : ''} · scan to order or count`} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}