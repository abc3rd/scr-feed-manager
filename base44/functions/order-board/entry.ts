import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

// The shared live order. Cashier, yard and driver all work from the same Order
// record instead of emailing each other: every step is an OrderEvent (who,
// when, what) and the Order carries the current delivery state. The app shows
// changes live (realtime subscription on Order and OrderEvent).
// Actions: list (staff), get {order_id}, act {order_id, kind, message, ...}.
// Cancelling and charging stay with cancel-order / capture-loaded-order; this
// function never touches money, stock or Shopify.
// Kept free of SCR-only UI so it can move into a standalone QRAPID app.

const STAFF = ['staff', 'admin', 'owner'];
const MANAGERS = ['admin', 'owner'];
export const KINDS = ['note', 'claim_dropoff', 'release_claim', 'out_for_delivery', 'delivered', 'report_problem', 'resolve_problem', 'change_request'];
export const PROBLEMS = ['customer_not_home', 'wrong_address', 'change_request', 'damaged', 'other'];
const CUSTOMER_KINDS = ['ordered', 'loaded', 'picked_up', 'out_for_delivery', 'delivered', 'change_request', 'cancelled'];
const LOCS = ['fort_myers', 'labelle'];

export const companyOf = (x: any) => String(x?.company || 'scr');
const isStaff = (me: any) => !!me && STAFF.includes(me.role);
const isManager = (me: any) => !!me && MANAGERS.includes(me.role);
const ownsOrder = (me: any, order: any) => !!me && (order.user_id === me.id || order.created_by_id === me.id || order.created_by === me.email);
const who = (me: any) => me.email || me.id;
const nameOf = (me: any) => me.full_name || null;
const holder = (order: any) => order.delivery_claim?.by || null;
const holderName = (order: any) => order.delivery_claim?.by_name || holder(order);

// null = allowed; otherwise the reason in plain words.
export function checkAction(kind: string, me: any, order: any): string | null {
  if (!KINDS.includes(kind)) return 'Unknown action';
  if (kind === 'change_request') {
    if (isStaff(me) || ownsOrder(me, order)) return order.status === 'cancelled' ? 'This order was cancelled' : null;
    return 'You can only ask for changes on your own order';
  }
  if (!isStaff(me)) return 'Staff only';
  if (kind === 'note') return null;
  if (order.status === 'cancelled') return 'This order was cancelled';
  if (kind === 'report_problem') return null;
  if (kind === 'resolve_problem') return order.alert ? null : 'There is no open problem on this order';

  const delivery = ['claim_dropoff', 'release_claim', 'out_for_delivery', 'delivered'];
  if (delivery.includes(kind)) {
    if (order.fulfillment_type !== 'delivery') return 'This is a pickup order; there is nothing to drop off';
    if (order.delivery_status === 'delivered') return 'Already delivered';
    const h = holder(order);
    const mine = h === who(me);
    if (kind === 'claim_dropoff') return h && !mine && !isManager(me) ? `${holderName(order)} already has this drop-off` : null;
    if (kind === 'release_claim') return !h ? 'Nobody has this drop-off' : (mine || isManager(me) ? null : `${holderName(order)} holds this drop-off`);
    if (kind === 'out_for_delivery') return h && !mine && !isManager(me) ? `${holderName(order)} holds this drop-off` : null;
    if (kind === 'delivered') {
      if (!h) return 'Take the drop-off first';
      return mine || isManager(me) ? null : `${holderName(order)} holds this drop-off`;
    }
  }
  return null;
}

export function allowedActions(me: any, order: any) {
  return KINDS.filter((k) => checkAction(k, me, order) === null);
}

const clip = (s: unknown, n = 500) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, n) : null);
const iso = (s: unknown) => (typeof s === 'string' && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null);

// The change to the Order and the history entry for one action. Pure.
export function applyAction(order: any, kind: string, me: any, input: any, now: string) {
  const message = clip(input?.message);
  const patch: any = { last_event_at: now };
  const data: any = {};
  const claim = (extra = {}) => ({ by: who(me), by_name: nameOf(me), at: now, from_location: LOCS.includes(input?.from_location) ? input.from_location : null, eta: iso(input?.eta), note: message, ...extra });

  switch (kind) {
    case 'claim_dropoff':
      patch.delivery_claim = claim();
      if (order.delivery_status !== 'problem') patch.delivery_status = 'claimed';
      if (holder(order) && holder(order) !== who(me)) data.took_over_from = holder(order);
      Object.assign(data, { from_location: patch.delivery_claim.from_location, eta: patch.delivery_claim.eta });
      break;
    case 'release_claim':
      patch.delivery_claim = null;
      if (order.delivery_status !== 'problem') patch.delivery_status = 'waiting';
      data.released = holder(order);
      break;
    case 'out_for_delivery':
      if (!holder(order) || (holder(order) !== who(me) && isManager(me) && input?.take_over)) patch.delivery_claim = claim();
      if (order.delivery_status !== 'problem') patch.delivery_status = 'out_for_delivery';
      break;
    case 'delivered':
      patch.delivery_status = 'delivered';
      patch.alert = null;
      break;
    case 'report_problem':
    case 'change_request': {
      const problem = kind === 'change_request' ? 'change_request' : (PROBLEMS.includes(input?.problem) ? input.problem : 'other');
      const prev = order.alert?.prev_status ?? order.delivery_status ?? null;
      patch.alert = { kind: problem, message: message || problem.replace(/_/g, ' '), by: who(me), at: now, for: holder(order), prev_status: prev };
      if (order.fulfillment_type === 'delivery') patch.delivery_status = 'problem';
      data.notify = holder(order);
      data.problem = problem;
      break;
    }
    case 'resolve_problem':
      patch.alert = null;
      if (order.delivery_status === 'problem') patch.delivery_status = order.alert?.prev_status ?? (holder(order) ? 'claimed' : 'waiting');
      break;
    case 'note':
      break;
  }
  const event = {
    company: companyOf(order), order_id: order.id, at: now, by: who(me), by_name: nameOf(me), role: me.role,
    kind, message, data: Object.keys(data).length ? data : null,
  };
  return { patch, event };
}

const money = (n: unknown) => `$${Number(n || 0).toFixed(2)}`;
const LOC_NAME: Record<string, string> = { fort_myers: 'Fort Myers', labelle: 'LaBelle', homestead: 'Homestead' };

const EVENT_TEXT: Record<string, (e: any) => string> = {
  note: (e) => e.message || 'Note',
  claim_dropoff: (e) => `${e.by_name || e.by} is taking the drop-off${e.data?.from_location ? ` from ${LOC_NAME[e.data.from_location]}` : ''}${e.message ? `: ${e.message}` : ''}`,
  release_claim: (e) => `${e.by_name || e.by} let go of the drop-off`,
  out_for_delivery: (e) => `Out for delivery with ${e.by_name || e.by}`,
  delivered: (e) => `Delivered${e.message ? `: ${e.message}` : ''}`,
  report_problem: (e) => `Problem: ${e.message || e.data?.problem || ''}`,
  resolve_problem: (e) => `Problem sorted${e.message ? `: ${e.message}` : ''}`,
  change_request: (e) => `Customer asked: ${e.message || 'a change'}`,
};

// Everything that happened to the order, oldest first, from the records that
// already exist (order, pick tickets, card charge) plus the staff entries.
export function buildTimeline(order: any, tickets: any[] = [], captures: any[] = [], events: any[] = []) {
  const out: any[] = [];
  const at = order.ordered_at || order.created_date;
  if (at) out.push({ at, kind: 'ordered', by: 'customer', text: `Order ${order.order_number || ''} placed (${money(order.total)}, ${order.fulfillment_type || 'pickup'})`.replace('  ', ' ') });
  for (const t of tickets) {
    if (t.created_date) out.push({ at: t.created_date, kind: 'ticket', by: 'system', text: `Pick ticket ${t.ticket_number || ''} made${t.location ? ` for ${LOC_NAME[t.location] || t.location}` : ''}` });
    if (t.status === 'done' && t.verified_at) {
      out.push({ at: t.verified_at, kind: order.fulfillment_type === 'delivery' ? 'loaded' : 'picked_up', by: t.verified_by || null,
        text: `${order.fulfillment_type === 'delivery' ? 'Loaded on the truck' : 'Picked up'}${t.ticket_number ? ` (${t.ticket_number})` : ''}` });
    }
  }
  for (const c of captures) {
    if (c.status === 'captured' && c.captured_at) out.push({ at: c.captured_at, kind: 'charged', by: 'system', text: `Card charged ${money(c.captured_amount)}` });
  }
  if (order.cancelled_at) out.push({ at: order.cancelled_at, kind: 'cancelled', by: null, text: `Cancelled${order.cancel_note ? `: ${order.cancel_note}` : ''}` });
  for (const e of events) out.push({ at: e.at, kind: e.kind, by: e.by, by_name: e.by_name || null, text: (EVENT_TEXT[e.kind] || (() => e.kind))(e) });
  return out.filter((e) => e.at).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

const customerTimeline = (t: any[]) => t.filter((e) => CUSTOMER_KINDS.includes(e.kind)).map(({ at, kind, text }) => ({ at, kind, text }));

async function loadOrder(base44: any, me: any, id: string) {
  let order = null;
  try { order = await base44.asServiceRole.entities.Order.get(String(id)); } catch { /* not found */ }
  if (!order || companyOf(order) !== companyOf(me)) return null;
  if (!isStaff(me) && !ownsOrder(me, order)) return null;
  return order;
}

async function details(base44: any, order: any) {
  const sr = base44.asServiceRole.entities;
  const [tickets, captures, events] = await Promise.all([
    sr.PickTicket.filter({ order_id: order.id }),
    sr.PaymentCapture.filter({ order_id: order.id }),
    sr.OrderEvent.filter({ order_id: order.id }),
  ]);
  return { tickets, captures, events: events.filter((e: any) => companyOf(e) === companyOf(order)) };
}

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    let me = null;
    try { me = await base44.auth.me(); } catch { /* signed out */ }
    if (!me) return Response.json({ error: 'Sign in first' }, { status: 401 });
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'get');

    if (action === 'list') {
      if (!isStaff(me)) return Response.json({ error: 'Staff only' }, { status: 403 });
      const since = Date.now() - 1000 * 60 * 60 * 24 * 3;
      const orders = (await base44.asServiceRole.entities.Order.list('-created_date', 200))
        .filter((o: any) => companyOf(o) === companyOf(me))
        .filter((o: any) => {
          const done = o.status === 'cancelled' || (o.status === 'completed' && (o.fulfillment_type !== 'delivery' || o.delivery_status === 'delivered'));
          return !done || Date.parse(o.last_event_at || o.updated_date || o.created_date || 0) > since;
        });
      return Response.json({ orders: orders.map((o: any) => ({ ...o, actions: allowedActions(me, o) })) });
    }

    const order = await loadOrder(base44, me, body?.order_id);
    if (!order) return Response.json({ error: 'Order not found' }, { status: 404 });

    if (action === 'get') {
      const d = await details(base44, order);
      const timeline = buildTimeline(order, d.tickets, d.captures, d.events);
      if (!isStaff(me)) {
        const { delivery_claim, alert, notes, ...rest } = order;
        return Response.json({ order: { ...rest, delivery_claim: delivery_claim ? { by_name: delivery_claim.by_name || null, eta: delivery_claim.eta || null } : null }, timeline: customerTimeline(timeline), actions: allowedActions(me, order) });
      }
      return Response.json({ order, tickets: d.tickets, timeline, actions: allowedActions(me, order) });
    }

    if (action === 'act') {
      const kind = String(body?.kind || '');
      const why = checkAction(kind, me, order);
      if (why) return Response.json({ error: why }, { status: kind && KINDS.includes(kind) ? 409 : 400 });
      if ((kind === 'note' || kind === 'change_request') && !clip(body?.message)) return Response.json({ error: 'Write what you want to say' }, { status: 400 });
      const now = new Date().toISOString();
      const { patch, event } = applyAction(order, kind, me, body, now);
      const saved = await base44.asServiceRole.entities.OrderEvent.create(event);
      const updated = await base44.asServiceRole.entities.Order.update(order.id, patch);
      return Response.json({ ok: true, event: saved, order: updated, actions: allowedActions(me, updated) });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    console.error('order-board error:', error);
    return Response.json({ error: (error as Error).message }, { status: 500 });
  }
}
