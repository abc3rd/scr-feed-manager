import React from 'react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';

// A button that asks "are you sure" on screen before doing anything that
// touches money or a customer's order (cancel, charge).
export default function ConfirmAction({ label, title, description, confirmLabel, onConfirm, busy, variant = 'outline', size = 'sm', className }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant={variant} size={size} className={className} disabled={busy} onClick={(e) => e.stopPropagation()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent onClick={(e) => e.stopPropagation()}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// When the customer placed the order: Shopify's time for web orders, else when
// the app created it. Base44 timestamps come without a zone and are UTC.
export const orderDate = (o) => {
  const raw = o?.ordered_at || o?.created_date;
  if (!raw) return '';
  const iso = /Z|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw}Z`;
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export const money = (n) => `$${Number(n || 0).toFixed(2)}`;
