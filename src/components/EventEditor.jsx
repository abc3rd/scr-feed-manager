import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { base44 } from '@/api/base44Client';
import { LOCATION_LABELS } from '@/lib/roles';
import { useQuery } from '@tanstack/react-query';

const blank = {
  title: '', type: 'store_event', start_time: '', end_time: '',
  location: 'all', visibility: 'staff_only', product_id: '',
  expected_quantity: 0, limited_supply: false, notes: '',
};

export default function EventEditor({ open, onOpenChange, editing, onSaved }) {
  const { toast } = useToast();
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);

  const productsQuery = useQuery({
    queryKey: ['editor-products'],
    queryFn: async () => {
      const all = await base44.entities.Product.filter({ is_active: true }, 'name', 200);
      return all;
    },
  });

  useEffect(() => {
    if (open) {
      setForm(editing ? { ...blank, ...editing } : blank);
    }
  }, [open, editing]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.title || !form.start_time) {
      toast({ title: 'Title and start time are required', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        type: form.type,
        start_time: new Date(form.start_time).toISOString(),
        end_time: form.end_time ? new Date(form.end_time).toISOString() : null,
        location: form.location === 'all' ? null : form.location,
        visibility: form.visibility,
        product_id: form.type === 'hay_arrival' ? (form.product_id || null) : null,
        expected_quantity: Number(form.expected_quantity) || 0,
        limited_supply: form.type === 'hay_arrival' ? !!form.limited_supply : false,
        notes: form.notes || null,
        arrival_status: editing?.arrival_status || 'scheduled',
      };
      if (editing?.id) {
        await base44.entities.CalendarEvent.update(editing.id, payload);
      } else {
        await base44.entities.CalendarEvent.create(payload);
      }
      toast({ title: editing ? 'Event updated' : 'Event added' });
      onSaved?.();
      onOpenChange(false);
    } catch (e) {
      toast({ title: 'Could not save event', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit event' : 'Add calendar event'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 max-h-[60vh] overflow-y-auto px-1">
          <div className="space-y-1">
            <Label htmlFor="ev-title">Title</Label>
            <Input id="ev-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Hay load — Coastal Bermuda" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Type</Label>
              <select className="h-11 md:h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={form.type} onChange={(e) => set('type', e.target.value)}>
                <option value="store_event">Store event</option>
                <option value="hay_arrival">Hay arrival</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Location</Label>
              <select className="h-11 md:h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={form.location} onChange={(e) => set('location', e.target.value)}>
                <option value="all">All stores</option>
                {Object.entries(LOCATION_LABELS).filter(([k]) => k !== 'both').map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="ev-start">Starts</Label>
              <Input id="ev-start" type="datetime-local" value={form.start_time ? toLocal(form.start_time) : ''} onChange={(e) => set('start_time', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ev-end">Ends (optional)</Label>
              <Input id="ev-end" type="datetime-local" value={form.end_time ? toLocal(form.end_time) : ''} onChange={(e) => set('end_time', e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label>Who can see this</Label>
            <div className="flex gap-2">
              {[
                { v: 'staff_only', label: 'Staff only' },
                { v: 'customers_and_staff', label: 'Customers + Staff' },
              ].map((o) => (
                <button
                  key={o.v}
                  type="button"
                  onClick={() => set('visibility', o.v)}
                  className={`flex-1 rounded-md border px-3 py-2 text-sm font-medium ${
                    form.visibility === o.v
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'border-input bg-transparent'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          {form.type === 'hay_arrival' && (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <div className="space-y-1">
                <Label>Product</Label>
                <select className="h-11 md:h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm" value={form.product_id} onChange={(e) => set('product_id', e.target.value)}>
                  <option value="">— none —</option>
                  {(productsQuery.data || []).map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ev-qty">Expected quantity</Label>
                <Input id="ev-qty" type="number" min="0" value={form.expected_quantity} onChange={(e) => set('expected_quantity', e.target.value)} />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="ev-limited">Limited supply — Stars priority</Label>
                  <p className="text-xs text-muted-foreground">Paid Stars members can reserve ahead</p>
                </div>
                <Switch id="ev-limited" checked={form.limited_supply} onCheckedChange={(v) => set('limited_supply', v)} />
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="ev-notes">Notes</Label>
            <Textarea id="ev-notes" value={form.notes || ''} onChange={(e) => set('notes', e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function toLocal(iso) {
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
}