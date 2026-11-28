import React, { useEffect, useRef, useState } from 'react';
import { Card } from '@/components/ui/card';
import { X } from 'lucide-react';
import jsQR from 'jsqr';

// QR scanning with jsQR on frames from the rear camera, so it works the same
// in iPhone Safari, Android Chrome and desktop browsers (no BarcodeDetector).
export default function QrScanner({ onCode, onClose, title = "Point at the item's QR code" }) {
  const videoRef = useRef(null);
  const onCodeRef = useRef(onCode);
  const [error, setError] = useState(null);
  onCodeRef.current = onCode;

  useEffect(() => {
    let stream;
    let stopped = false;
    let frame;
    let last = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser can\'t open the camera. Open the app in Safari or Chrome, or search by name below.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoRef.current;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.muted = true;
        video.srcObject = stream;
        await video.play();
        const tick = () => {
          if (stopped) return;
          const now = performance.now();
          if (now - last > 120 && video.readyState >= 2 && video.videoWidth) {
            last = now;
            const scale = Math.min(1, 640 / video.videoWidth);
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
            if (code?.data) { stopped = true; onCodeRef.current(code.data); return; }
          }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } catch {
        setError('The camera is blocked. On iPhone: Settings > Safari > Camera > Allow, then tap Scan again. Or search by name below.');
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Card className="p-3 space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{title}</p>
        <button onClick={onClose} aria-label="Close scanner" className="h-9 w-9 flex items-center justify-center"><X className="h-4 w-4" /></button>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : (
        <video ref={videoRef} className="w-full rounded-md bg-black aspect-video object-cover" autoPlay muted playsInline />
      )}
    </Card>
  );
}

