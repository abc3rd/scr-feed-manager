// Picks the still frames worth reading from a walkthrough video, in the
// browser, so the video itself never has to be uploaded.
// 1. Sample every STEP seconds; for each sample keep a small grayscale picture.
// 2. Keep the sharpest sample in each second, drop blurred ones (well below the
//    walk's typical sharpness) and near-repeats (camera paused).
// 3. Cap the total, spreading what is kept evenly across the walk.

export const STEP = 0.5;
const THUMB_W = 48;
const SHARP_W = 320;

// Variance of the Laplacian: high for crisp edges (readable labels), low for blur.
export function sharpness(gray, w, h) {
  let sum = 0; let sum2 = 0; let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
      sum += v; sum2 += v * v; n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

// Mean absolute difference of two same-size thumbnails, 0..255.
export function frameDiff(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 255;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / a.length;
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

export function pickFrames(cands, { max = 48, minDiff = 8, blurRatio = 0.35 } = {}) {
  if (!cands.length) return [];
  const floor = median(cands.map((c) => c.sharp)) * blurRatio;
  const bySecond = new Map();
  for (const c of cands) {
    if (c.sharp < floor) continue;
    const k = Math.floor(c.t);
    if (!bySecond.has(k) || bySecond.get(k).sharp < c.sharp) bySecond.set(k, c);
  }
  const kept = [];
  for (const c of [...bySecond.values()].sort((a, b) => a.t - b.t)) {
    const last = kept[kept.length - 1];
    if (last && frameDiff(last.thumb, c.thumb) < minDiff) {
      if (c.sharp > last.sharp) kept[kept.length - 1] = c;
      continue;
    }
    kept.push(c);
  }
  if (kept.length <= max) return kept;
  const out = [];
  for (let i = 0; i < max; i++) out.push(kept[Math.round((i * (kept.length - 1)) / Math.max(1, max - 1))]);
  return [...new Set(out)];
}

const toGray = (data) => {
  const g = new Uint8ClampedArray(data.length / 4);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) g[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  return g;
};

function seek(video, t) {
  return new Promise((resolve, reject) => {
    const done = () => { video.removeEventListener('seeked', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { video.removeEventListener('seeked', done); reject(new Error('The video would not move to that point')); }, 8000);
    video.addEventListener('seeked', done);
    video.currentTime = Math.min(t, Math.max(0, video.duration - 0.05));
  });
}

export async function loadVideo(file) {
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  video.src = URL.createObjectURL(file);
  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error("This phone or browser can't open that video. Try an MP4 or MOV file."));
  });
  if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("Couldn't read how long the video is.");
  return video;
}

// Returns [{ t, blob }] for the chosen frames, JPEG at up to `outW` px wide.
export async function extractFrames(file, { max = 48, outW = 1280, onProgress = () => {} } = {}) {
  const video = await loadVideo(file);
  try {
    const dur = video.duration;
    const ratio = video.videoWidth / video.videoHeight || 16 / 9;
    const small = document.createElement('canvas');
    small.width = SHARP_W; small.height = Math.round(SHARP_W / ratio);
    const thumb = document.createElement('canvas');
    thumb.width = THUMB_W; thumb.height = Math.round(THUMB_W / ratio);
    const sctx = small.getContext('2d', { willReadFrequently: true });
    const tctx = thumb.getContext('2d', { willReadFrequently: true });
    const cands = [];
    const n = Math.floor(dur / STEP) + 1;
    for (let i = 0; i < n; i++) {
      const t = i * STEP;
      await seek(video, t);
      sctx.drawImage(video, 0, 0, small.width, small.height);
      tctx.drawImage(video, 0, 0, thumb.width, thumb.height);
      cands.push({
        t,
        sharp: sharpness(toGray(sctx.getImageData(0, 0, small.width, small.height).data), small.width, small.height),
        thumb: toGray(tctx.getImageData(0, 0, thumb.width, thumb.height).data),
      });
      onProgress({ stage: 'scan', done: i + 1, total: n });
    }
    const picked = pickFrames(cands, { max });
    const out = document.createElement('canvas');
    const scale = Math.min(1, outW / Math.max(video.videoWidth, video.videoHeight));
    out.width = Math.round(video.videoWidth * scale); out.height = Math.round(video.videoHeight * scale);
    const octx = out.getContext('2d');
    const frames = [];
    for (let i = 0; i < picked.length; i++) {
      await seek(video, picked[i].t);
      octx.drawImage(video, 0, 0, out.width, out.height);
      const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.85));
      if (blob) frames.push({ t: picked[i].t, blob });
      onProgress({ stage: 'frames', done: i + 1, total: picked.length });
    }
    return { frames, duration: dur };
  } finally {
    URL.revokeObjectURL(video.src);
  }
}
