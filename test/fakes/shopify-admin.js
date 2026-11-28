// In-memory stand-in for the Shopify Admin GraphQL API, installed as global fetch.
// Models the parts the load-then-charge step uses: authorized orders, order
// edits that drop short lines (with restock), capture and fulfillment.
const opName = (query) => (query.match(/(?:query|mutation)\s+(\w+)/) || [])[1];
const money = (n) => ({ shopMoney: { amount: n.toFixed(2), currencyCode: 'USD' } });

export function useFakeShopify({ orders = [], failCapture = null } = {}) {
  const state = { orders: new Map(), calls: [], edits: new Map(), restocked: [] };
  for (const o of orders) {
    state.orders.set(o.id, {
      name: '#1000', attributes: [], authorized: 0, captured: 0, taxRate: 0,
      fulfilled: false, test: true, ...structuredClone(o),
    });
  }
  const total = (o) => +(o.lines.reduce((s, l) => s + l.price * l.qty, 0) * (1 + o.taxRate)).toFixed(2);

  const nodeFor = (o) => ({
    id: o.id, name: o.name, test: o.test,
    displayFinancialStatus: o.captured > 0 ? 'PAID' : 'AUTHORIZED',
    capturable: o.captured === 0 && o.authorized > 0,
    totalCapturableSet: money(o.captured === 0 ? Math.min(o.authorized, total(o)) : 0),
    currentTotalPriceSet: money(total(o)),
    customAttributes: o.attributes,
    transactions: [{ id: `${o.id}/auth`, kind: 'AUTHORIZATION', status: 'SUCCESS', gateway: 'bogus', test: o.test,
      amountSet: money(o.authorized), authorizationExpiresAt: '2030-01-01T00:00:00Z' }],
    lineItems: { nodes: o.lines.map((l) => ({ id: `${o.id}/li/${l.variant}`, quantity: l.ordered ?? l.qty, currentQuantity: l.qty,
      variant: { id: `gid://shopify/ProductVariant/${l.variant}` } })) },
    fulfillmentOrders: { nodes: o.fulfilled ? [] : [{ id: `${o.id}/fo`, status: 'OPEN', lineItems: { nodes: o.lines
      .filter((l) => l.qty > 0)
      .map((l) => ({ id: `${o.id}/foli/${l.variant}`, remainingQuantity: l.qty, lineItem: { id: `${o.id}/li/${l.variant}` } })) } }] },
  });

  const handlers = {
    AuthorizedOrders: () => ({ orders: { nodes: [...state.orders.values()].filter((o) => o.captured === 0).map(nodeFor) } }),
    OrderForCapture: ({ id }) => ({ order: state.orders.has(id) ? nodeFor(state.orders.get(id)) : null }),
    BeginEdit: ({ id }) => {
      const o = state.orders.get(id);
      const editId = `edit/${id}`;
      state.edits.set(editId, { orderId: id, qty: new Map(o.lines.map((l) => [l.variant, l.qty])), restock: new Set() });
      return { orderEditBegin: { userErrors: [], calculatedOrder: { id: editId, lineItems: { nodes: o.lines.map((l) => ({
        id: `${editId}/cli/${l.variant}`, quantity: l.qty, variant: { id: `gid://shopify/ProductVariant/${l.variant}` } })) } } } };
    },
    SetQuantity: ({ id, lineItemId, quantity, restock }) => {
      const edit = state.edits.get(id);
      const variant = lineItemId.split('/').pop();
      edit.qty.set(variant, quantity);
      if (restock) edit.restock.add(variant);
      return { orderEditSetQuantity: { userErrors: [] } };
    },
    CommitEdit: ({ id }) => {
      const edit = state.edits.get(id);
      const o = state.orders.get(edit.orderId);
      for (const l of o.lines) {
        const next = edit.qty.get(l.variant);
        if (next < l.qty && edit.restock.has(l.variant)) state.restocked.push({ variant: l.variant, quantity: l.qty - next });
        l.ordered = l.ordered ?? l.qty;
        l.qty = next;
      }
      return { orderEditCommit: { userErrors: [], order: { id: o.id } } };
    },
    Capture: ({ input }) => {
      const o = state.orders.get(input.id);
      if (failCapture) return { orderCapture: { userErrors: [{ field: ['amount'], message: failCapture }], transaction: null } };
      const amount = Number(input.amount);
      if (amount > o.authorized + 1e-9) return { orderCapture: { userErrors: [{ message: 'Amount exceeds authorization' }], transaction: null } };
      o.captured = amount;
      return { orderCapture: { userErrors: [], transaction: { id: `${o.id}/capture`, status: 'SUCCESS', amountSet: money(amount) } } };
    },
    CancelOrder: ({ orderId, restock }) => {
      const o = state.orders.get(orderId);
      if (!o) return { orderCancel: { orderCancelUserErrors: [{ message: 'Order not found' }], job: null } };
      if (o.captured > 0) return { orderCancel: { orderCancelUserErrors: [{ message: 'Order is paid' }], job: null } };
      o.cancelled = true;
      o.authorized = 0;
      if (restock) for (const l of o.lines) state.restocked.push({ variant: l.variant, quantity: l.qty });
      return { orderCancel: { orderCancelUserErrors: [], job: { id: 'gid://shopify/Job/1' } } };
    },
    Fulfill: ({ fulfillment }) => {
      const foId = fulfillment.lineItemsByFulfillmentOrder[0].fulfillmentOrderId;
      const o = state.orders.get(foId.replace(/\/fo$/, ''));
      o.fulfilled = true;
      return { fulfillmentCreate: { userErrors: [], fulfillment: { id: `${o.id}/fulfillment`, status: 'SUCCESS' } } };
    },
  };

  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/admin/oauth/access_token')) {
      const form = new URLSearchParams(String(init.body));
      state.calls.push({ url: String(url), name: 'TokenGrant', variables: Object.fromEntries(form) });
      if (form.get('grant_type') !== 'client_credentials' || form.get('client_secret') !== 'good-secret') {
        return new Response(JSON.stringify({ error: 'invalid_client' }), { status: 401 });
      }
      return new Response(JSON.stringify({ access_token: 'shpat_minted', expires_in: 86399, scope: 'write_orders' }), { status: 200 });
    }
    const { query, variables = {} } = JSON.parse(init.body || '{}');
    const name = opName(query);
    state.calls.push({ url: String(url), name, variables, token: init.headers?.['X-Shopify-Access-Token'] });
    const handler = handlers[name];
    if (!handler) return new Response(JSON.stringify({ errors: [{ message: `fake has no ${name}` }] }), { status: 200 });
    return new Response(JSON.stringify({ data: handler(variables) }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  return {
    order: (id) => state.orders.get(id),
    calls: () => state.calls,
    writes: () => state.calls.filter((c) => ['BeginEdit', 'SetQuantity', 'CommitEdit', 'Capture', 'Fulfill', 'CancelOrder'].includes(c.name)),
    restocked: () => state.restocked,
  };
}
