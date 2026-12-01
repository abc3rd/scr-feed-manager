import React, { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Video, Images, Loader2, CheckCircle2, HelpCircle, PackageSearch, Check, X, Send, Lock } from 'lucide-react';
import { extractFrames } from '@/lib/videoFrames';
import { STORE_NAMES } from '@/components/StorePicker';
import { cn } from '@/lib/utils';

// Video walk (Omega QRAPID): film a slow walk down the aisles, and the app
// shows which catalog products it could see on the shelves. Confirmed = label
// read clearly and matched (or matched in 2+ frames). "Check these" need a
// person to look at the frame. Nothing here changes stock; sending confirmed
// items to a count is off until the owner switches it on.

const READ_BATCH = 4;
const PARALLEL = 3;
const fmt = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, '0')}`;

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

async function shrinkPhoto(file) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)) || file;
  } catch { return file; }
}

function Stat({ n, label, tone }) {
  return (
    <div className={cn('rounded-lg border p-3 text-center', tone)}>
      <p className="text-2xl font-bold tabular-nums">{n}</p>
      <p className="text-xs">{label}</p>
    </div>
  );
}

function Frame({ url, alt }) {
  if (!url) return <div className="h-16 w-16 rounded bg-muted shrink-0" />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="shrink-0">
      <img src={url} alt={alt} loading="lazy" className="h-16 w-16 rounded object-cover border" />
    </a>
  );
}

export default function VideoWalk({ store }) {
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  const [walk, setWalk] = useState(null);
  const [sendEnabled, setSendEnabled] = useState(false);
  const [decisions, setDecisions] = useState({});
  const [recent, setRecent] = useState([]);
  const [isTest, setIsTest] = useState(true);
  const [sent, setSent] = useState(null);
  const videoRef = useRef(null);
  const photoRef = useRef(null);

  const loadRecent = async () => {
    try { setRecent(await base44.entities.VideoWalk.filter({ location: store }, '-checked_at', 5)); } catch { setRecent([]); }
  };
  useEffect(() => {
    loadRecent();
    base44.functions.invoke('shelf-video-check', { action: 'status' }).then((r) => setSendEnabled(!!r.data.send_enabled)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  const run = async (frames, video) => {
    setProgress({ label: 'Uploading stills', done: 0, total: frames.length });
    let up = 0;
    const uploaded = await pool(frames, 4, async (f, i) => {
      const file = new File([f.blob], `walk-${i}.jpg`, { type: 'image/jpeg' });
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      setProgress({ label: 'Uploading stills', done: ++up, total: frames.length });
      return { url: file_url, t: f.t };
    });
    const batches = [];
    for (let i = 0; i < uploaded.length; i += READ_BATCH) batches.push(uploaded.slice(i, i + READ_BATCH));
    let read = 0; let aiMisses = 0;
    setProgress({ label: 'Reading the shelves', done: 0, total: batches.length });
    const results = await pool(batches, PARALLEL, async (b) => {
      try {
        const res = await base44.functions.invoke('shelf-video-check', { action: 'read', frames: b });
        if (!res.data.ai_ok) aiMisses++;
        return res.data.observations || [];
      } catch { aiMisses++; return []; }
      finally { setProgress({ label: 'Reading the shelves', done: ++read, total: batches.length }); }
    });
    setProgress({ label: 'Matching to the catalog', done: 0, total: 1 });
    const res = await base44.functions.invoke('shelf-video-check', {
      action: 'match', store, observations: results.flat(), video, frames_used: uploaded.length,
    });
    setWalk(res.data.walk); setSendEnabled(!!res.data.send_enabled); setDecisions({});
    if (aiMisses) setMessage(`${aiMisses} of ${batches.length} groups of stills could not be read. The report shows the rest.`);
    loadRecent();
  };

  const onVideo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null); setWalk(null); setSent(null); setBusy('video');
    try {
      const { frames, duration } = await extractFrames(file, {
        max: 60,
        onProgress: (p) => setProgress({ label: p.stage === 'scan' ? 'Finding sharp stills' : 'Saving stills', done: p.done, total: p.total }),
      });
      if (!frames.length) throw new Error('No sharp stills in this video. Walk slower and keep the labels in view.');
      await run(frames, { name: file.name, duration_s: duration });
    } catch (err) {
      setMessage(err.response?.data?.error || err.message || 'The video check did not work. Try again.');
    } finally { setBusy(null); setProgress(null); }
  };

  const onPhotos = async (e) => {
    const files = [...(e.target.files || [])].slice(0, 60);
    e.target.value = '';
    if (!files.length) return;
    setMessage(null); setWalk(null); setSent(null); setBusy('photos');
    try {
      const frames = [];
      for (let i = 0; i < files.length; i++) frames.push({ t: i, blob: await shrinkPhoto(files[i]) });
      await run(frames, { name: `${files.length} photos`, duration_s: 0 });
    } catch (err) {
      setMessage(err.response?.data?.error || err.message || 'The photo check did not work. Try again.');
    } finally { setBusy(null); setProgress(null); }
  };

  const saveReview = async () => {
    const list = Object.entries(decisions).map(([product_id, decision]) => ({ product_id, decision }));
    if (!list.length) return;
    setBusy('review');
    try {
      const res = await base44.functions.invoke('shelf-video-check', { action: 'review', walk_id: walk.id, decisions: list });
      setWalk(res.data.walk); setDecisions({});
    } catch (err) { setMessage(err.response?.data?.error || 'Could not save your answers. Try again.'); } finally { setBusy(null); }
  };

  const inStock = (walk?.lines || []).filter((l) => (l.tier === 'confirmed' && l.human_check !== 'no') || l.human_check === 'yes');

  const send = async () => {
    setBusy('send'); setMessage(null);
    try {
      const res = await base44.functions.invoke('submit-count', {
        location: walk.location, is_test: isTest,
        lines: inStock.map((l) => ({ product_id: l.product_id, counted_qty: null, status: 'in_stock', ai_status: 'in_stock', ai_qty: l.visible_count ?? null })),
      });
      setSent({ ...res.data, n: inStock.length });
    } catch (err) { setMessage(err.response?.data?.error || 'Could not send. Nothing changed.'); } finally { setBusy(null); }
  };

  const confirmed = (walk?.lines || []).filter((l) => l.tier === 'confirmed');
  const check = (walk?.lines || []).filter((l) => l.tier === 'check');

  return (
    <div className="space-y-4">
      {!walk && (
        <Card className="p-4 space-y-3">
          <p className="font-medium">Film a slow walk down the aisles</p>
          <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">
            <li>Walk about one step a second, phone at shelf height.</li>
            <li>Point at the labels, top shelf to bottom, then move on.</li>
            <li>Good light helps. Skip text or music overlays.</li>
          </ul>
          <input ref={videoRef} type="file" accept="video/*" capture="environment" className="hidden" onChange={onVideo} />
          <input ref={photoRef} type="file" accept="image/*" multiple className="hidden" onChange={onPhotos} />
          <Button className="w-full h-14 text-base" onClick={() => videoRef.current?.click()} disabled={!!busy}>
            <Video className="h-5 w-5 mr-2" /> Film or choose a video
          </Button>
          <Button variant="outline" className="w-full h-11" onClick={() => photoRef.current?.click()} disabled={!!busy}>
            <Images className="h-4 w-4 mr-2" /> Or choose shelf photos
          </Button>
          <p className="text-xs text-muted-foreground">Checks {STORE_NAMES[store]}. The video stays on this phone; only the sharp stills are sent.</p>
        </Card>
      )}

      {progress && (
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{progress.label}{progress.total > 1 ? ` ${progress.done} of ${progress.total}` : '…'}</p>
          <div className="h-2 rounded bg-muted overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
        </div>
      )}
      {message && <p className="text-sm text-destructive">{message}</p>}

      {walk && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="font-medium">{STORE_NAMES[walk.location]} shelf check</p>
              <p className="text-xs text-muted-foreground">{walk.video_name} · {walk.frames_used} stills · {new Date(walk.checked_at).toLocaleString()}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => { setWalk(null); setSent(null); setMessage(null); }}>New walk</Button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat n={walk.summary?.confirmed ?? confirmed.length} label="Confirmed on shelf" tone="border-green-600/40 bg-green-50 dark:bg-green-950/30" />
            <Stat n={walk.summary?.check ?? check.length} label="Check these" tone="border-amber-500/40 bg-amber-50 dark:bg-amber-950/30" />
            <Stat n={walk.summary?.unlisted ?? (walk.unlisted || []).length} label="Not in catalog" tone="" />
          </div>

          {confirmed.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1"><CheckCircle2 className="h-4 w-4 text-green-600" /> Confirmed on the shelf</h3>
              <Card className="divide-y">
                {confirmed.map((l) => (
                  <div key={l.product_id} className="flex items-center gap-3 p-3">
                    <Frame url={l.best_frame_url} alt={`Frame showing ${l.name}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{l.name}</p>
                      <p className="text-xs text-muted-foreground">Seen at {l.frames.map(fmt).slice(0, 4).join(', ')}{l.visible_count ? ` · at least ${l.visible_count} in view` : ''}</p>
                    </div>
                    {l.human_check === 'no' && <span className="text-xs text-destructive">Marked not there</span>}
                  </div>
                ))}
              </Card>
            </section>
          )}

          {check.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1"><HelpCircle className="h-4 w-4 text-amber-600" /> Check these: is it on the shelf?</h3>
              <Card className="divide-y">
                {check.map((l) => {
                  const d = decisions[l.product_id] ?? l.human_check;
                  return (
                    <div key={l.product_id} className="flex items-center gap-3 p-3">
                      <Frame url={l.best_frame_url} alt={`Frame that may show ${l.name}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{l.name}</p>
                        <p className="text-xs text-muted-foreground">Read: “{l.read}” at {fmt(l.best_t)}</p>
                        {l.alternatives?.length > 1 && <p className="text-xs text-amber-700">Size not readable. Could be: {l.alternatives.join(' · ')}</p>}
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <Button size="icon" variant={d === 'yes' ? 'default' : 'outline'} aria-label={`${l.name} is there`} onClick={() => setDecisions((x) => ({ ...x, [l.product_id]: 'yes' }))}><Check className="h-4 w-4" /></Button>
                        <Button size="icon" variant={d === 'no' ? 'destructive' : 'outline'} aria-label={`${l.name} is not there`} onClick={() => setDecisions((x) => ({ ...x, [l.product_id]: 'no' }))}><X className="h-4 w-4" /></Button>
                      </div>
                    </div>
                  );
                })}
              </Card>
              {Object.keys(decisions).length > 0 && <Button className="w-full" onClick={saveReview} disabled={!!busy}>Save {Object.keys(decisions).length} answer{Object.keys(decisions).length === 1 ? '' : 's'}</Button>}
            </section>
          )}

          {(walk.unlisted || []).length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1"><PackageSearch className="h-4 w-4" /> Seen on the shelf, not in the catalog</h3>
              <Card className="divide-y">
                {walk.unlisted.slice(0, 40).map((u) => (
                  <div key={u.read} className="flex items-center gap-3 p-3">
                    <Frame url={u.frame_url} alt={`Frame showing ${u.read}`} />
                    <div className="min-w-0"><p className="text-sm">{u.read}</p><p className="text-xs text-muted-foreground">at {u.frames.map(fmt).slice(0, 3).join(', ')}</p></div>
                  </div>
                ))}
              </Card>
            </section>
          )}

          {!confirmed.length && !check.length && <p className="text-sm text-muted-foreground">No catalog products were recognized. Try a slower walk with the labels facing the camera.</p>}

          <Card className="p-4 space-y-3">
            <p className="text-sm font-medium">Mark {inStock.length} item{inStock.length === 1 ? '' : 's'} as seen in stock</p>
            {sendEnabled ? (
              <>
                <label className="flex items-center justify-between text-sm"><span>Test (nothing real)</span><Switch checked={isTest} onCheckedChange={setIsTest} /></label>
                <Button className="w-full h-12" onClick={send} disabled={!!busy || !inStock.length}><Send className="h-4 w-4 mr-2" /> Send to the stock log</Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground flex gap-2"><Lock className="h-4 w-4 shrink-0 mt-0.5" /> Off for now. The owner turns this on once the results look right. Nothing here changes stock.</p>
            )}
            {sent && <p className="text-sm text-green-700">Sent {sent.n} item{sent.n === 1 ? '' : 's'}{isTest ? ' as a test' : ''}.</p>}
          </Card>
        </div>
      )}

      {!walk && recent.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold">Recent walks at {STORE_NAMES[store]}</h3>
          <Card className="divide-y">
            {recent.map((w) => (
              <button key={w.id} className="w-full text-left p-3 hover:bg-accent" onClick={() => { setWalk(w); setDecisions({}); }}>
                <p className="text-sm font-medium">{new Date(w.checked_at).toLocaleString()} · {w.video_name}</p>
                <p className="text-xs text-muted-foreground">{w.summary?.confirmed ?? 0} confirmed · {w.summary?.check ?? 0} to check · {w.summary?.unlisted ?? 0} not in catalog</p>
              </button>
            ))}
          </Card>
        </section>
      )}
      <p className="text-[11px] text-center text-muted-foreground">
        Video shelf check by Omega QRAPID ·{' '}
        <a href="https://omega-helpdesk-edce1792.base44.app/Support" target="_blank" rel="noreferrer" className="font-medium" style={{ color: '#ea00ea' }}>Support</a>
      </p>
    </div>
  );
}
