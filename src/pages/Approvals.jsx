import React from 'react';
import { CheckSquare } from 'lucide-react';

export default function Approvals() {
  return (
    <div className="py-10 text-center">
      <CheckSquare className="h-10 w-10 mx-auto text-muted-foreground" />
      <h1 className="mt-3 text-2xl font-heading font-bold">Approvals</h1>
      <p className="mt-2 text-muted-foreground">Nothing to approve yet.</p>
    </div>
  );
}