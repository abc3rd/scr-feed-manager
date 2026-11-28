import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { PackageOpen, Plus, Search, Loader2, Check, X, Split } from 'lucide-react';
import StorePicker, { defaultStore, STORE_NAMES } from '@/components/StorePicker';

// Stock on its way: what is on the dock being checked in and what is on the
// next supplier truck, with when it lands. Availability counts it, so the store
// can promise "arrives Tuesday" instead of "we don't know". Below, staff can
// check what can be promised for any item and see how an order would split.

const KIND = { receiving: 'On the dock', supplier_truck: 'Supplier truck' };
const SOURCE = { on_hand: 'In the store', receiving: 'On the dock', supplier_truck: 'Supplier truck' };
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const SHOPIFY_NOTE = {
  missing_permission: "Store stock can't be read yet: the Shopify app key needs inventory permission.",
  not_set_up: "Store stock can't be read yet: no Shopify key is set.",
  sign_in_failed: 'Shopify refused the app key.',
  read_failed: 'Shopify did not answer; try again.',
};

function ProductSearch({ onPick }) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState([]);
  const go = async (e) => {
    e.preventDefault();
    if (term.trim().length < 2) return;
    setResults(await base44.entities.Product.filter({ name: { $regex: escapeRegex(term.trim()), $options: 'i' } }, 'name', 10));
  };
  return (
    <div className="space-y-1">
      <form onSubmit={go} className="flex gap-2">
        <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Product name" className="h-11" />
        <Button type="submit" variant="outline" className="h-11" aria-label="Search"><Search className="h-4 w-4" /></Button>
      </form>
      {results.length > 0 && (
        <Card className="divide-y">
          {results.map((p) => <button key={p.id} className="w-full text-left p-3 text-sm hover:bg-accent" onClick={() => { onPick(p); setResults([]); setTerm(''); }}>{p.name}</button>)}
        </Card>
      )}
    </div>
  );
}

export default function Incoming() {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [store, setStore] = useState(() => defaultStore(user));
  const [form, setForm] = useState(null);
  const [check, setCheck] = useState({ product: null, qty: '1' });
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: ['stock-incoming'],
    queryFn: () => base44.entities.StockIncoming.filter({ status: 'expected' }, 'eta', 200),
  });
  const rows = (q.data || []).filter((r) => r.location === store);

  const save = async () => {
    const qty = Number(form.quantity);
    if (!form.product || !Number.isInteger(qty) || qty <= 0 || !form.eta) {
      toast({ title: 'Fill in the product, how many and when', variant: 'destructive' }); return;
    }
    setBusy(true);
    try {
      await base44.entities.StockIncoming.create({
        company: user?.company || 'scr', product_id: form.product.id, name: form.product.name, location: form.location,
        kind: form.kind, quantity: qty, eta: new Date(form.eta).toISOString(), supplier: form.supplier || null, status: 'expected',
      });
      setForm(null); qc.invalidateQueries({ queryKey: ['stock-incoming'] });
    } catch (err) {
      toast({ title: 'Not saved', description: err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  const mark = async (r, status) => {
    await base44.entities.StockIncoming.update(r.id, { status });
    qc.invalidateQueries({ queryKey: ['stock-incoming'] });
  };

  const runCheck = async () => {
    if (!check.product) return;
    setBusy(true);
    try {
      setPlan((await base44.functions.invoke('availability', { location: store, items: [{ product_id: check.product.id, quantity: Number(check.qty) || 1 }] })).data);
    } catch (err) {
      toast({ title: 'Check failed', description: err.response?.data?.error || err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2"><PackageOpen className="h-5 w-5" /><h2 className="font-heading font-bold text-xl">Incoming stock</h2></div>
        <StorePicker user={user} value={store} onChange={setStore} />
      </div>

      {!form ? (
        <Button className="w-full h-12" onClick={() => setForm({ product: null, location: store, kind: 'supplier_truck', quantity: '', eta: '', supplier: '' })}>
          <Plus className="h-4 w-4 mr-2" /> Add what's coming
        </Button>
      ) : (
        <Card className="p-4 space-y-2">
          {form.product ? <p className="text-sm font-medium">{form.product.name}</p> : <ProductSearch onPick={(p) => setForm({ ...form, product: p })} />}
          <div className="grid grid-cols-2 gap-2">
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className="h-11 rounded-md border bg-background px-2 text-sm" aria-label="Where it is">
              {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="h-11 rounded-md border bg-background px-2 text-sm" aria-label="Store">
              {Object.entries(STORE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <Input type="number" inputMode="numeric" min="1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="How many" className="h-11" />
            <Input type="datetime-local" value={form.eta} onChange={(e) => setForm({ ...form, eta: e.target.value })} className="h-11" aria-label="On the shelf by" />
          </div>
          <Input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} placeholder="Supplier (optional)" className="h-11" />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" onClick={() => setForm(null)}>Cancel</Button>
            <Button className="h-11" onClick={save} disabled={busy}>Save</Button>
          </div>
        </Card>
      )}

      {q.isLoading && <div className="flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}
      {!q.isLoading && rows.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">Nothing expected at {STORE_NAMES[store]}.</p>}
      <div className="space-y-2">
        {rows.map((r) => (
          <Card key={r.id} className="p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">{r.quantity} × {r.name}</p>
              <p className="text-sm text-muted-foreground">{KIND[r.kind]} · {when(r.eta)}{r.supplier ? ` · ${r.supplier}` : ''}</p>
            </div>
            <div className="flex gap-1 shrink-0">
              <Button size="sm" variant="outline" className="h-10" onClick={() => mark(r, 'arrived')} aria-label={`${r.name} arrived`}><Check className="h-4 w-4" /></Button>
              <Button size="sm" variant="ghost" className="h-10" onClick={() => mark(r, 'cancelled')} aria-label={`${r.name} not coming`}><X className="h-4 w-4" /></Button>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-4 space-y-2">
        <p className="text-sm font-medium flex items-center gap-1"><Split className="h-4 w-4" />What can we promise?</p>
        {check.product ? <p className="text-sm">{check.product.name} <button className="text-primary ml-2" onClick={() => { setCheck({ ...check, product: null }); setPlan(null); }}>change</button></p>
          : <ProductSearch onPick={(p) => setCheck({ ...check, product: p })} />}
        <div className="flex gap-2">
          <Input type="number" inputMode="numeric" min="1" value={check.qty} onChange={(e) => setCheck({ ...check, qty: e.target.value })} className="h-11 w-28" aria-label="How many" />
          <Button className="h-11 flex-1" onClick={runCheck} disabled={busy || !check.product}>Check {STORE_NAMES[store]}</Button>
        </div>
        {plan && (
          <div className="text-sm space-y-1">
            {SHOPIFY_NOTE[plan.shopify] && <p className="text-amber-700">{SHOPIFY_NOTE[plan.shopify]}</p>}
            <p className="font-medium">
              Customer sees: {plan.lines[0].status === 'in_stock' ? 'In stock' : plan.lines[0].status === 'arrives' ? `Arrives ${plan.lines[0].ready_by}` : plan.lines[0].status === 'unknown' ? "Can't tell yet" : 'Not enough coming'}
            </p>
            {(plan.plan?.legs || []).map((l, i) => (
              <p key={i}>{l.items[0].qty} from {SOURCE[l.kind]} at {STORE_NAMES[l.location]}{l.needs_move ? ' (moved over)' : ''}, ready {when(l.ready_at)}</p>
            ))}
            {plan.plan?.lines[0]?.short > 0 && <p className="text-destructive">{plan.plan.lines[0].short} more than we have coming.</p>}
          </div>
        )}
      </Card>
    </div>
  );
}
