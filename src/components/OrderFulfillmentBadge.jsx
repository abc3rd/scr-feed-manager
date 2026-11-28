import React from 'react';
import { Truck, Store } from 'lucide-react';
import { cn } from '@/lib/utils';

// Shows how the order is fulfilled (Pickup vs Delivery) and the resolved
// state — "Picked up" or "Delivered" when complete, otherwise the in-progress state.
export default function OrderFulfillmentBadge({ order }) {
  const isDelivery = order.fulfillment_type === 'delivery';
  const completed = order.status === 'completed';
  const cancelled = order.status === 'cancelled';

  let state = 'In progress';
  if (completed) state = isDelivery ? 'Delivered' : 'Picked up';
  else if (cancelled) state = 'Cancelled';
  else if (order.status === 'partially_fulfilled') state = 'Partially ready';
  else if (order.status === 'picking' || order.status === 'ticket_generated') state = 'Being picked';
  else if (order.status === 'pending') state = 'Pending';

  return (
    <div className="flex items-center gap-2">
      <span className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        isDelivery
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
          : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
      )}>
        {isDelivery ? <Truck className="h-3 w-3" /> : <Store className="h-3 w-3" />}
        {isDelivery ? 'Delivery' : 'Pickup'}
      </span>
      <span className={cn(
        'text-xs font-medium',
        completed ? 'text-green-600 dark:text-green-400'
          : cancelled ? 'text-red-600 dark:text-red-400'
          : 'text-muted-foreground'
      )}>
        {state}
      </span>
    </div>
  );
}