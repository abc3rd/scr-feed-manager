import React from 'react';
import { Archive } from 'lucide-react';

export default function PadArchive() {
  return (
    <div className="py-10 text-center">
      <Archive className="h-10 w-10 mx-auto text-muted-foreground" />
      <h1 className="mt-3 text-2xl font-heading font-bold">Pad Archive</h1>
      <p className="mt-2 text-muted-foreground">Nothing here yet.</p>
    </div>
  );
}