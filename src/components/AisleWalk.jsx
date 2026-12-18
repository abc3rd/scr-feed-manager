import React, { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Camera, QrCode, Loader2, CheckCircle2, Send, Sparkles, Check, RotateCcw } from 'lucide-react';
import QrScanner from '@/components/QrScanner';
import { STORE_NAMES } from '@/components/StorePicker';
import { cn } from '@/lib/utils';

// Aisle walk: scan the shelf label, take a photo, the AI suggests what it sees
// for each product that belongs there (bales for hay), and the staff member
// confirms or fixes every line. Only confirmed lines are sent. Numbers go to
// the usual count approval; low / empty without a number are shelf flags.

const STATUS = [
  { key: 'in_stock', label: 'In stock' },
  { key: 'low', label: 'Low' },
  { key: 'empty', label: 'Empty' },
];
const AI_WORDS = { in_stock: 'in stock', low: 'low', empty: 'empty', cant_see: "can't see it" };

// Phone photos are large; shrink to 1600px JPEG before upload.
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ? new File([blob], 'aisle.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

const toLine = (s) => ({
  product_id: s.product_id, name: s.name, ai_status: s.ai_status ?? null, ai_qty: s.ai_qty ?? null,
  status: s.ai_status && s.ai_status !== 'cant_see' ? s.ai_status : null,
  qty: s.ai_qty != null ? String(s.ai_qty) : '', confirmed: false,
});

export default function AisleWalk({ store, initialCode }) {
  const [spot, setSpot] = useState(null);
  const [code, setCode] = useState(initialCode || '');
  const [scanning, setScanning] = useState(false);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [lines, setLines] = useState([]);
  const [notes, setNotes] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [isTest, setIsTest] = useState(false);
  const [sent, setSent] = useState(null);
  const fileRef = useRef(null);

  const openSpot = async (raw) => {
    setScanning(false); setMessage(null); setSent(null);
    setBusy('Finding the label…');
    try {
      const codeOnly = String(raw).match(/\/s\/([^/?#]+)/)?.[1] || String(raw).trim(); const res = await base44.functions.invoke('shelf-spot', { action: 'get', code: decodeURIComponent(codeOnly) });
      const s = res.data.spot;
      setSpot(s); setCode(s.code); setPhotoUrl(null); setNotes(null);
      setLines((s.products || []).map((p) => toLine({ product_id: p.product_id, name: p.name })));
    } catch (err) {
      setSpot(null);
      setMessage(err.response?.status === 404 ? "That label isn't on file. Ask the office to set it up." : (err.response?.data?.error || 'Could not open that label.'));
    } finally { setBusy(null); }
  };

  useEffect(() => { if (initialCode) openSpot(initialCode);   }, [initialCode]);

  const onPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !spot) return;
    setMessage(null);
    try {
      setBusy('Uploading the photo…');
      const { file_url } = await base44.integrations.Core.UploadFile({ file: await shrink(file) });
      setPhotoUrl(file_url);
      setBusy(spot.kind === 'hay_stack' ? 'Counting bales…' : 'Checking the shelf…');
      const res = await base44.functions.invoke('shelf-photo-check', { code: spot.code, photo_url: file_url });
      setLines(res.data.suggestions.map(toLine));
      setNotes(res.data.ai_ok ? res.data.notes : "The AI couldn't read this photo. Count by hand below, or take another photo.");
    } catch (err) {
      setMessage(err.response?.data?.error || 'The photo check did not work. Count by hand below, or try again.');
    } finally { setBusy(null); }
  };

  const update = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch, confirmed: true } : l)));
  const lineValid = (l) => l.confirmed && (l.qty === '' ? !!l.status : Number.isInteger(Number(l.qty)) && Number(l.qty) >= 0);
  const ready = lines.filter(lineValid);

  const submit = async () => {
    if (!ready.length) return;
    setBusy('Sending…'); setMessage(null);
    try {
      const res = await base44.functions.invoke('submit-count', {
        location: spot.location, spot_code: spot.code, photo_url: photoUrl, is_test: isTest,
        lines: ready.map((l) => ({
          product_id: l.product_id, counted_qty: l.qty === '' ? null : Number(l.qty),
          ai_qty: l.ai_qty, ai_status: l.ai_status, status: l.status,
        })),
      });
      setSent({ ...res.data, test: isTest });
      setSpot(null); setLines([]); setPhotoUrl(null); setCode('');
    } catch (err) {
      setMessage(err.response?.data?.error || 'The count did not go through. Your lines are still here; try again.');
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-4">
      {sent && (
        <Card className="p-4 border-green-600/40 bg-green-50 dark:bg-green-950/30">
          <div className="flex gap-2 items-start text-sm">
            <CheckCircle2 className="h-5 w-5 text-green-600 mt-0.5" />
            <div>
              {sent.session_code
                ? <p className="font-medium">Count {sent.session_code} sent{sent.test ? ' (test)' : ''}. {sent.waiting > 0 ? `${sent.waiting} differ and wait for approval.` : 'Nothing needs approval.'}</p>
                : <p className="font-medium">Shelf check saved{sent.test ? ' (test)' : ''}.</p>}
              {sent.flagged > 0 && <p>{sent.flagged} item{sent.flagged === 1 ? ' was' : 's were'} flagged low or empty.</p>}
            </div>
          </div>
        </Card>
      )}

      {!spot && (scanning ? (
        <QrScanner title="Point at the shelf label" onCode={openSpot} onClose={() => setScanning(false)} />
      ) : (
        <>
          <Button className="w-full h-14 text-base" onClick={() => { setSent(null); setScanning(true); }} disabled={!!busy}>
            <QrCode className="h-5 w-5 mr-2" /> Scan the shelf label
          </Button>
          <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) openSpot(code.trim()); }} className="flex gap-2">
            <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Or type the label code, e.g. FM-HAY-1" className="h-11" />
            <Button type="submit" variant="outline" className="h-11" disabled={!!busy}>Open</Button>
          </form>
        </>
      ))}

      {spot && (
        <Card className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-medium">{spot.label}</p>
              <p className="text-sm text-muted-foreground">{STORE_NAMES[spot.location]} · {spot.code}</p>
              {spot.location !== store && <p className="text-sm text-amber-700">This label is at {STORE_NAMES[spot.location]}; the count goes there.</p>}
            </div>
            <Button variant="ghost" size="sm" onClick={() => { setSpot(null); setLines([]); setPhotoUrl(null); }}>
              <RotateCcw className="h-4 w-4 mr-1" /> Other label
            </Button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
          <Button className="w-full h-12" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            <Camera className="h-5 w-5 mr-2" /> {photoUrl ? 'Take another photo' : (spot.kind === 'hay_stack' ? 'Photo of the hay stack' : 'Photo of the shelf')}
          </Button>
          {photoUrl && <img src={photoUrl} alt={`Photo of ${spot.label}`} className="w-full max-h-64 object-cover rounded-md" />}
          {notes && <p className="text-sm text-muted-foreground flex gap-1"><Sparkles className="h-4 w-4 shrink-0 mt-0.5" />{notes}</p>}
        </Card>
      )}

      {busy && <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{busy}</p>}
      {message && <p className="text-sm text-destructive">{message}</p>}

      {spot && lines.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Check each line. Only lines you confirm are sent.</p>
          {lines.map((l, i) => (
            <Card key={l.product_id} className={cn('p-3 space-y-2', l.confirmed && 'border-green-600/50')}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{l.name}</p>
                  {l.ai_status && (
                    <p className="text-sm text-muted-foreground">
                      AI saw: {l.ai_qty != null ? `${l.ai_qty}, ` : ''}{AI_WORDS[l.ai_status]}
                    </p>
                  )}
                </div>
                <Button
                  size="sm" variant={l.confirmed ? 'default' : 'outline'} className="h-10 shrink-0"
                  disabled={!l.status && l.qty === ''}
                  onClick={() => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, confirmed: !x.confirmed } : x)))}
                  aria-pressed={l.confirmed}
                >
                  <Check className="h-4 w-4 mr-1" /> {l.confirmed ? 'Confirmed' : 'Looks right'}
                </Button>
              </div>
              <div className="flex gap-2">
                <Input
                  type="number" inputMode="numeric" min="0" step="1" value={l.qty} aria-label={`How many ${l.name}`}
                  placeholder={spot.kind === 'hay_stack' ? 'Bales' : 'How many (optional)'} className="h-11 w-32 text-lg"
                  onChange={(e) => {
                    const v = e.target.value;
                    update(i, { qty: v, status: v === '' ? l.status : (Number(v) === 0 ? 'empty' : (l.status === 'empty' ? 'in_stock' : l.status || 'in_stock')) });
                  }}
                />
                <div className="flex gap-1 flex-1">
                  {STATUS.map((s) => (
                    <button
                      key={s.key} type="button"
                      onClick={() => update(i, { status: s.key, qty: s.key === 'empty' ? '0' : l.qty })}
                      className={cn('flex-1 h-11 rounded-md border text-sm', l.status === s.key ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}
                      aria-pressed={l.status === s.key}
                    >{s.label}</button>
                  ))}
                </div>
              </div>
            </Card>
          ))}
          <label className="flex items-center justify-between text-sm py-1">
            <span>Test count (nothing real)</span>
            <Switch checked={isTest} onCheckedChange={setIsTest} />
          </label>
          <Button className="w-full h-12" onClick={submit} disabled={!!busy || !ready.length}>
            <Send className="h-4 w-4 mr-2" /> Send {ready.length} confirmed line{ready.length === 1 ? '' : 's'}
          </Button>
        </div>
      )}
    </div>
  );
}
