import { useEffect, useRef } from 'react';
import { base44 } from '@/api/base44Client';

// Live updates for the shared order board: any change to an Order or a new
// OrderEvent calls onChange (debounced), so everyone sees the same record
// without refreshing or emailing each other.
export function useLiveOrders(onChange, { orderId = null, me = null, onPing = null } = {}) {
  const cb = useRef(onChange);
  const ping = useRef(onPing);
  cb.current = onChange;
  ping.current = onPing;
  useEffect(() => {
    let t = null;
    const fire = () => { clearTimeout(t); t = setTimeout(() => cb.current?.(), 300); };
    const unsubs = [];
    try {
      unsubs.push(base44.entities.Order.subscribe((e) => { if (!orderId || e.id === orderId) fire(); }));
      unsubs.push(base44.entities.OrderEvent.subscribe((e) => {
        const ev = e.data || {};
        if (orderId && ev.order_id !== orderId) return;
        if (e.type === 'create' && me && ev.data?.notify === me && ev.by !== me) ping.current?.(ev);
        fire();
      }));
    } catch { /* realtime unavailable: pages still refresh on pull */ }
    return () => { clearTimeout(t); unsubs.forEach((u) => { try { u(); } catch { /* closed */ } }); };
  }, [orderId, me]);
}

export function buzz() {
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported */ }
}

export const DELIVERY_LABELS = {
  waiting: 'Needs a driver',
  claimed: 'Driver set',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  problem: 'Problem',
};

export const PROBLEM_LABELS = {
  customer_not_home: 'Customer not home',
  wrong_address: 'Wrong address',
  change_request: 'Customer change',
  damaged: 'Damaged',
  other: 'Other',
};

export const deliveryState = (o) => (o.fulfillment_type === 'delivery' ? (o.delivery_status || 'waiting') : null);
