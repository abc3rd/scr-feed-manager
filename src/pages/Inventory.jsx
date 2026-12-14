import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Boxes, Search, MapPin, AlertTriangle, Plus } from 'lucide-react';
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
    return CATEGORIES.filter((c) => byCat[c]?.length).map((c) => ({
      category: c,
      items: byCat[c],
    }));
  }, [filtered]);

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
      {!productsQuery.isLoading && filtered.length === 0 && (
        <div className="text-center py-16">
          <Boxes className="h-10 w-10 mx-auto text-muted-foreground" />
          <p className="mt-3 text-muted-foreground">Inventory starts clean. Tap <span className="font-semibold text-fuchsia-600">Add item</span> as you count each product in.</p>
        </div>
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
                    <th className="text-right font-medium px-3 py-2">In Stock</th>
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
                            {low && <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-red-600 text-white">LOW</span>}
                          </div>
                          <p className="text-xs text-muted-foreground capitalize">{p.unit_of_measure}</p>
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">{p.sku || '—'}</td>
                        <td className={cn('px-3 py-2.5 text-right font-medium', low && 'text-red-600 dark:text-red-400')}>
                          {p.track_stock ? stock : '∞'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-muted-foreground">
                          {p.track_stock ? reserved : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold">
                          {p.track_stock ? available : '∞'}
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
    </div>
  );
}