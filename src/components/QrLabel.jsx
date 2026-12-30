import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { Printer, Loader2 } from 'lucide-react';

// Printable QR label generated in-app (no external QR service).
export default function QrLabel({ url, title, subtitle }) {
  const [src, setSrc] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: 'M' })
      .then((d) => { if (live) setSrc(d); })
      .catch((e) => { if (live) setErr(e.message || 'QR failed'); });
    return () => { live = false; };
  }, [url]);
  return (
    <div className="text-center space-y-2">
      {src ? (
        <img src={src} alt={`QR code for ${title}`} className="mx-auto w-64 h-64" />
      ) : err ? (
        <p className="text-sm text-destructive">{err}</p>
      ) : (
        <div className="mx-auto w-64 h-64 flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      )}
      <p className="font-heading font-bold text-lg leading-tight">{title}</p>
      {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      <p className="text-xs break-all text-muted-foreground">{url}</p>
      <Button className="h-11 print:hidden bg-fuchsia-600 hover:bg-fuchsia-700 text-white" onClick={() => window.print()}>
        <Printer className="h-4 w-4 mr-2" /> Print label
      </Button>
    </div>
  );
}
