import React from 'react';
import { Repeat2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

// One-tap "repeat my last order" banner shown at the top of Order History.
export default function RepeatLastOrder({ order, onRepeat }) {
  if (!order) return null;
  const items = order.items || [];
  const names = items.slice(0, 3).map((i) => i.name).join(', ');
  return (
    <Card className="p-4 space-y-2 border-primary/30 bg-primary/5">
      <div className="flex items-center gap-2">
        <Repeat2 className="h-4 w-4 text-primary" />
        <h3 className="font-semibold">Repeat your last order</h3>
      </div>
      <p className="text-sm text-muted-foreground">
        {items.length} item(s) · {names}{items.length > 3 ? '…' : ''} · ${Number(order.total).toFixed(2)}
      </p>
      <Button className="w-full h-11" onClick={() => onRepeat(order)}>
        <Repeat2 className="h-4 w-4" /> Repeat last order
      </Button>
    </Card>
  );
}