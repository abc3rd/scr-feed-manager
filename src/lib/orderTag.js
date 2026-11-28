// Order tag: how an Order is named on tickets and receipts, the Customer's
// name plus the last four of the order number, e.g. "Angela M Lanier · ••••1002".
export function lastFour(orderNumber) {
  const chars = String(orderNumber || '').replace(/[^A-Za-z0-9]/g, '');
  return chars ? chars.slice(-4).toUpperCase() : '';
}

export function orderTag(order) {
  const name = order?.customer_name || 'No name on order';
  const four = lastFour(order?.shopify_order_name || order?.order_number);
  return four ? `${name} · ••••${four}` : name;
}

// Where a Product QR sends someone with no account: that product on scrfeed.com.
export function storeProductUrl(product) {
  if (product?.shopify_handle) return `https://scrfeed.com/products/${product.shopify_handle}`;
  return `https://scrfeed.com/search?q=${encodeURIComponent(product?.name || '')}`;
}
