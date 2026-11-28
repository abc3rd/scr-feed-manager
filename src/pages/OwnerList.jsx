import React from 'react';
import { List as ListIcon } from 'lucide-react';

export default function OwnerList() {
  return (
    <div className="py-10 text-center">
      <ListIcon className="h-10 w-10 mx-auto text-muted-foreground" />
      <h1 className="mt-3 text-2xl font-heading font-bold">List</h1>
      <p className="mt-2 text-muted-foreground">Nothing here yet.</p>
    </div>
  );
}