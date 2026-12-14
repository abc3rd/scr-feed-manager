import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { Tags, Plus, Printer, Trash2, Search, Loader2 } from 'lucide-react';
import StorePicker, { defaultStore, STORE_NAMES } from '@/components/StorePicker';
import { isAdminRole } from '@/lib/roles';
import QrLabel from '@/components/QrLabel';

// Shelf labels: the office sets up each spot (aisle shelf, hay stack, stock
// yard, receiving dock), which products belong there, and prints its QR label.
// The label is a fixed record; scanning it opens the aisle photo count.

const KINDS = { hay_stack: 'Hay stack', shelf: 'Shelf', stock_yard: 'Stock yard', receiving: 'Receiving dock' };
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blank = (store) => ({ code: '', label: '', kind: 'hay_stack', location: store, products: [] });

export default function ShelfSpots() {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const canEdit = isAdminRole(user);
  const [store, setStore] = useState(() => defaultStore(user));
  const [editing, setEditing] = useState(null);
  const [term, setTerm] = useState('');
  const [results, setResults] = useState([]);
  const [saving, setSaving] = useState(false);
  const [label, setLabel] = useState(null);

  const spotsQuery = useQuery({
    queryKey: ['shelf-spots', store],
    queryFn: async () => (await base44.functions.invoke('shelf-spot', { action: 'list', location: store })).data.spots,
  });

  const search = async (e) => {
    e?.preventDefault();
    const t = term.trim();
    if (t.length < 2) return;
    setResults(await base44.entities.Product.filter({ name: { $regex: escapeRegex(t), $options: 'i' } }, 'name', 12));
  };

  const save = async () => {
    setSaving(true);
    try {
      await base44.functions.invoke('shelf-spot', { action: 'save', spot: editing });
      toast({ title: 'Label saved', description: `${editing.code.toUpperCase()} · ${editing.label}` });
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['shelf-spots'] });
    } catch (err) {
      toast({ title: 'Not saved', description: err.response?.data?.error || err.message, variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const showLabel = async (code) => {
    try { const d=(await base44.functions.invoke('shelf-spot', { action: 'label', code })).data; setLabel(d.spot || d); }
    catch (err) { toast({ title: 'No label', description: err.response?.data?.error || err.message, variant: 'destructive' }); }
  };

  const setProduct = (i, patch) => setEditing((s) => ({ ...s, products: s.products.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Tags className="h-5 w-5" />
          <h2 className="font-heading font-bold text-xl">Shelf labels</h2>
        </div>
        <StorePicker user={user} value={store} onChange={setStore} />
      </div>

      {canEdit && !editing && (
        <Button className="w-full h-12" onClick={() => setEditing(blank(store))}><Plus className="h-4 w-4 mr-2" /> New label</Button>
      )}

      {editing && (
        <Card className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Input value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} placeholder="Code, e.g. FM-HAY-1" className="h-11" aria-label="Label code" disabled={!!editing.id} />
            <select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })} className="h-11 rounded-md border bg-background px-2 text-sm" aria-label="Kind of spot">
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <Input value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} placeholder="Name staff will read, e.g. Hay barn stack 1" className="h-11" aria-label="Spot name" />
          <select value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} className="h-11 w-full rounded-md border bg-background px-2 text-sm" aria-label="Store">
            {Object.entries(STORE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>

          <p className="text-sm font-medium">Products that belong here</p>
          {editing.products.map((p, i) => (
            <div key={p.product_id} className="flex items-center gap-2">
              <p className="text-sm flex-1 min-w-0 truncate">{p.name}</p>
              <Input type="number" inputMode="numeric" min="0" value={p.full_qty ?? ''} onChange={(e) => setProduct(i, { full_qty: e.target.value === '' ? null : Number(e.target.value) })} placeholder="Full" className="h-10 w-20" aria-label={`${p.name} when full`} />
              <Input type="number" inputMode="numeric" min="0" value={p.low_at ?? ''} onChange={(e) => setProduct(i, { low_at: e.target.value === '' ? null : Number(e.target.value) })} placeholder="Low at" className="h-10 w-20" aria-label={`${p.name} low at`} />
              <button onClick={() => setEditing({ ...editing, products: editing.products.filter((_, j) => j !== i) })} className="h-10 w-10 flex items-center justify-center text-muted-foreground" aria-label={`Remove ${p.name}`}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <form onSubmit={search} className="flex gap-2">
            <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Add a product by name" className="h-11" />
            <Button type="submit" variant="outline" className="h-11" aria-label="Search"><Search className="h-4 w-4" /></Button>
          </form>
          {results.length > 0 && (
            <Card className="divide-y">
              {results.map((p) => (
                <button key={p.id} className="w-full text-left p-3 text-sm hover:bg-accent" onClick={() => {
                  if (!editing.products.some((x) => x.product_id === p.id)) setEditing({ ...editing, products: [...editing.products, { product_id: p.id, name: p.name, full_qty: null, low_at: null }] });
                  setResults([]); setTerm('');
                }}>{p.name}</button>
              ))}
            </Card>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" onClick={() => setEditing(null)}>Cancel</Button>
            <Button className="h-11" onClick={save} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save label'}</Button>
          </div>
        </Card>
      )}

      {spotsQuery.isLoading && <div className="flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}
      {spotsQuery.isError && <p className="text-sm text-destructive text-center py-6">Shelf labels could not load. <button className="underline" onClick={() => spotsQuery.refetch()}>Try again</button></p>}
      {spotsQuery.data?.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No shelf labels at {STORE_NAMES[store]} yet. {canEdit ? 'Tap New label, save it, then print its QR.' : 'An admin or owner creates labels.'}</p>}
      <div className="space-y-2">
        {(spotsQuery.data || []).map((s) => (
          <Card key={s.id} className="p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium">{s.label}</p>
              <p className="text-sm text-muted-foreground">{s.code} · {KINDS[s.kind]} · {(s.products || []).length} product{(s.products || []).length === 1 ? '' : 's'}</p>
            </div>
            <div className="flex gap-1 shrink-0">
              {canEdit && <Button size="sm" variant="outline" className="h-10" onClick={() => setEditing(s)}>Edit</Button>}
              <Button size="sm" variant="outline" className="h-10" onClick={() => showLabel(s.code)} aria-label={`Print label ${s.code}`}><Printer className="h-4 w-4" /></Button>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={!!label} onOpenChange={(o) => !o && setLabel(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Label {label?.code}</DialogTitle></DialogHeader>
          {label && (
            <QrLabel url={`${window.location.origin}/s/${encodeURIComponent(label.code)}`} title={label.label || label.code} subtitle={`${STORE_NAMES[label.location] || label.location} · ${label.code} · staff scan to count`} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
