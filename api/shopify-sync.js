// Two-way Shopify sync for SCR Feed Manager (Brad, 2026-12-14).
//
// Conflict rule (also shown in Inventory UI):
// - Shopify is source of truth for catalog fields (name, price, image,
//   category, handle, variant/inventory-item IDs) and for quantities that
//   staff have not counted.
// - A staff count submitted in this app is source of truth for quantity at
//   that location (LaBelle / Fort Myers) and is pushed to Shopify. A pull
//   never overwrites a location quantity that has a pending/failed push.
//
// Safety: sync only reads published (status:active) products and only writes
// inventory quantities for Shopify-linked items staff counted. It never
// publishes/unhides/drafts products and never changes prices or titles in
// Shopify. Credentials come only from server env (SHOPIFY_ADMIN_TOKEN, or
// SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET client-credentials grant).
// Without them, pull falls back to the public Storefront catalog (fields
// only, stock untouched) and pushes stay queued with a visible error.

const SHOP = () => (process.env.SHOPIFY_SHOP_DOMAIN || 'mdppwz-j0.myshopify.com').trim();
const API_VERSION = '2025-07';
export const LOCATION_IDS = { labelle: '96752304365', fort_myers: '96752337133' };
export const LOCATION_NAMES = { labelle: 'Labelle', fort_myers: 'Ft. Myers Market' };
const nowIso = () => new Date().toISOString();
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);
const numericId = (gid) => String(gid ?? '').split('/').pop() || '';
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/\s+\./g, '.').trim();
const stripHtml = (s) => clean(String(s ?? '').replace(/<[^>]*>/g, ' ')).slice(0, 600) || null;

const TYPE_CATEGORY = {
  Hay: 'hay', 'Livestock Feed': 'feed', 'Pet Feed': 'feed', Bedding: 'bedding',
  Tack: 'equipment', Hardware: 'equipment', Fencing: 'equipment',
  'Barn Items': 'equipment', 'Hunting Supplies': 'equipment',
};
function categoryFor(productType, tags) {
  const list = Array.isArray(tags) ? tags : String(tags || '').split(',');
  if (list.some((t) => clean(t).toLowerCase() === 'supplements')) return 'supplements';
  return TYPE_CATEGORY[clean(productType)] || 'other';
}
function unitFor(name, category) {
  if (/\bbales?\b/i.test(name)) return 'bale';
  if (/\bblocks?\b/i.test(name)) return 'block';
  if (category === 'feed' || category === 'bedding') return 'bag';
  return 'each';
}
export function locationKey(name, id) {
  if (String(id) === LOCATION_IDS.labelle || /labelle/i.test(name || '')) return 'labelle';
  if (String(id) === LOCATION_IDS.fort_myers || /fort|ft\.?\s*myers/i.test(name || '')) return 'fort_myers';
  return null;
}

export function shopifyConfigured() {
  return Boolean(
    (process.env.SHOPIFY_ADMIN_TOKEN || '').trim() ||
    ((process.env.SHOPIFY_CLIENT_ID || '').trim() && (process.env.SHOPIFY_CLIENT_SECRET || '').trim())
  );
}
export function missingCredentialNames() {
  if (shopifyConfigured()) return [];
  return ['SHOPIFY_ADMIN_TOKEN (or SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET)'];
}

let cachedToken = null;
async function adminToken(fetchImpl = fetch) {
  const direct = (process.env.SHOPIFY_ADMIN_TOKEN || '').trim();
  if (direct) return direct;
  if (cachedToken) return cachedToken;
  const id = (process.env.SHOPIFY_CLIENT_ID || '').trim();
  const secret = (process.env.SHOPIFY_CLIENT_SECRET || '').trim();
  if (!id || !secret) return null;
  const res = await fetchImpl(`https://${SHOP()}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`Shopify token request failed (${res.status})`);
  cachedToken = body.access_token;
  return cachedToken;
}

async function adminGraphql(query, variables, fetchImpl = fetch) {
  const token = await adminToken(fetchImpl);
  if (!token) throw new Error('Shopify admin credential not set in server env');
  const res = await fetchImpl(`https://${SHOP()}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors?.length) {
    throw new Error(`Shopify Admin API error (${res.status}): ${JSON.stringify(body.errors || body).slice(0, 300)}`);
  }
  return body.data;
}

const ADMIN_CATALOG_QUERY = `query Catalog($after: String) {
  products(first: 25, after: $after, query: "status:active") {
    pageInfo { hasNextPage endCursor }
    nodes {
      id title handle productType tags description(truncateAt: 400) status
      featuredImage { url }
      variants(first: 20) { nodes {
        id title sku price inventoryPolicy availableForSale image { url }
        inventoryItem { id tracked inventoryLevels(first: 10) { nodes {
          location { id name }
          quantities(names: ["available", "on_hand", "committed", "reserved"]) { name quantity }
        } } }
      } }
    }
  }
}`;

const STOREFRONT_CATALOG_QUERY = `query Catalog($after: String) {
  products(first: 25, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id title handle productType tags description(truncateAt: 400)
      featuredImage { url }
      variants(first: 20) { nodes { id title sku availableForSale price { amount } image { url } } }
    }
  }
}`;

async function fetchAdminCatalog(fetchImpl = fetch) {
  const all = [];
  let after = null;
  for (let page = 0; page < 100; page++) {
    const data = await adminGraphql(ADMIN_CATALOG_QUERY, { after }, fetchImpl);
    const conn = data?.products;
    all.push(...(conn?.nodes || []));
    if (!conn?.pageInfo?.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  return all;
}

async function fetchStorefrontCatalog(fetchImpl = fetch) {
  const all = [];
  let after = null;
  for (let page = 0; page < 100; page++) {
    const res = await fetchImpl(`https://${SHOP()}/api/${API_VERSION}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: STOREFRONT_CATALOG_QUERY, variables: { after } }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.errors) throw new Error(`Shopify storefront catalog error (${res.status})`);
    const conn = body?.data?.products;
    all.push(...(conn?.nodes || []));
    if (!conn?.pageInfo?.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  return all;
}

// Normalize one Shopify product node (Admin or Storefront shape) into
// per-variant records. `levels` is null when stock is unknown (storefront).
export function recordsFromProduct(p, { admin = false } = {}) {
  const productType = clean(p.productType);
  if (productType === 'Membership' || productType === 'Services') return [];
  const category = categoryFor(productType, p.tags);
  const title = clean(p.title);
  return (p.variants?.nodes || []).map((v) => {
    const variantTitle = clean(v.title);
    const name = variantTitle && variantTitle !== 'Default Title' ? `${title} - ${variantTitle}` : title;
    const price = Number(admin ? v.price : v.price?.amount);
    let levels = null;
    if (admin) {
      levels = {};
      for (const lvl of v.inventoryItem?.inventoryLevels?.nodes || []) {
        const key = locationKey(lvl.location?.name, numericId(lvl.location?.id));
        if (!key) continue;
        const q = {};
        for (const item of lvl.quantities || []) q[item.name] = Number(item.quantity || 0);
        levels[key] = {
          location_id: numericId(lvl.location?.id),
          location_name: lvl.location?.name || LOCATION_NAMES[key],
          available: q.available ?? 0, on_hand: q.on_hand ?? 0,
          committed: q.committed ?? 0, reserved: q.reserved ?? 0,
        };
      }
    }
    return {
      name, category, product_type: productType || null,
      description: stripHtml(p.description),
      price: Number.isFinite(price) ? price : null,
      sku: v.sku || null,
      unit_of_measure: unitFor(name, category),
      image_url: v.image?.url || p.featuredImage?.url || null,
      shopify_product_id: numericId(p.id),
      shopify_variant_id: numericId(v.id),
      shopify_handle: p.handle,
      shopify_inventory_item_id: admin ? numericId(v.inventoryItem?.id) || null : null,
      shopify_inventory_policy: admin ? v.inventoryPolicy || null : null,
      shopify_available_for_sale: v.availableForSale !== false,
      tracked: admin ? v.inventoryItem?.tracked !== false : null,
      levels,
    };
  }).filter((r) => r.shopify_variant_id && r.price > 0);
}

async function audit(service, row) {
  try {
    await service.from('feedmanager_shopify_sync_audit').insert({
      base44_id: newId(), created_date: nowIso(), updated_date: nowIso(),
      action: row.action, product_id: row.product_id || null,
      product_name: row.product_name || null,
      shopify_variant_id: row.shopify_variant_id || null,
      location: row.location || null,
      old_quantity: row.old_quantity == null ? null : String(row.old_quantity),
      new_quantity: row.new_quantity == null ? null : String(row.new_quantity),
      actor: row.actor || 'system', result: row.result || 'ok',
      detail: row.detail ? String(row.detail).slice(0, 500) : null,
    });
  } catch { /* audit must never break sync */ }
}

export async function pullCatalog(service, actor = 'system', fetchImpl = fetch) {
  const admin = shopifyConfigured();
  const products = admin ? await fetchAdminCatalog(fetchImpl) : await fetchStorefrontCatalog(fetchImpl);
  const wanted = products.flatMap((p) => recordsFromProduct(p, { admin }));

  const { data: existingRows, error: exErr } = await service
    .from('feedmanager_products').select('*').not('shopify_variant_id', 'is', null);
  if (exErr) throw exErr;
  const existing = new Map((existingRows || []).map((r) => [String(r.shopify_variant_id), r]));

  const { data: queueRows } = await service
    .from('feedmanager_shopify_sync_queue').select('product_id,location,status')
    .in('status', ['pending', 'failed']);
  const pendingPush = new Set((queueRows || []).map((r) => `${r.product_id}:${r.location}`));

  let created = 0, updated = 0, deactivated = 0;
  const seen = new Set();
  const totals = { labelle: 0, fort_myers: 0 };
  const byCategory = {};

  for (const rec of wanted) {
    seen.add(rec.shopify_variant_id);
    byCategory[rec.category] = (byCategory[rec.category] || 0) + 1;
    const cur = existing.get(rec.shopify_variant_id);
    const id = cur?.base44_id || `sf${rec.shopify_variant_id}`;
    const row = {
      name: rec.name, category: rec.category, product_type: rec.product_type,
      description: rec.description, price: String(rec.price), sku: rec.sku,
      unit_of_measure: rec.unit_of_measure, image_url: rec.image_url,
      is_active: 'true',
      // Shopify-linked stock is uncounted until staff count it: keep
      // selling at zero (yard count at pick is the check), and never
      // reset a counted item back to untracked on pull.
      track_stock: cur ? String(cur.track_stock ?? 'false') : 'false',
      shopify_product_id: rec.shopify_product_id,
      shopify_variant_id: rec.shopify_variant_id,
      shopify_handle: rec.shopify_handle,
      shopify_available_for_sale: String(rec.shopify_available_for_sale),
      shopify_sync_status: admin ? 'synced' : 'catalog_only_no_credential',
      shopify_last_synced_at: nowIso(), stock_synced_at: nowIso(),
      shopify_sync_error: admin ? null : 'Admin credential not set: catalog fields only, stock not pulled',
      updated_date: nowIso(),
    };
    if (rec.shopify_inventory_item_id) row.shopify_inventory_item_id = rec.shopify_inventory_item_id;
    if (rec.shopify_inventory_policy) row.shopify_inventory_policy = rec.shopify_inventory_policy;

    if (admin && rec.levels) {
      // Per-location stock, unless a staff count push is still pending for
      // that location — then the counted quantity stays (staff truth).
      const qty = {};
      for (const key of ['labelle', 'fort_myers']) {
        const lvl = rec.levels[key];
        const col = key === 'labelle' ? 'stock_labelle_quantity' : 'stock_fort_myers_quantity';
        if (pendingPush.has(`${id}:${key}`)) {
          qty[key] = Number(cur?.[col] || 0);
        } else if (lvl) {
          qty[key] = lvl.on_hand;
          row[col] = String(lvl.on_hand);
        } else {
          qty[key] = Number(cur?.[col] || 0);
        }
        totals[key] += qty[key];
      }
      row.stock_quantity = String(qty.labelle + qty.fort_myers);
      // Mirror levels into the stock-levels table (one row per location).
      for (const [key, lvl] of Object.entries(rec.levels)) {
        await service.from('feedmanager_shopify_stock_levels').upsert({
          base44_id: `${id}-${key}`, product_id: id,
          shopify_variant_id: rec.shopify_variant_id,
          shopify_inventory_item_id: rec.shopify_inventory_item_id,
          shopify_location_id: lvl.location_id, location: key,
          location_name: lvl.location_name,
          available: String(lvl.available), on_hand: String(lvl.on_hand),
          committed: String(lvl.committed), reserved: String(lvl.reserved),
          inventory_policy: rec.shopify_inventory_policy,
          tracked: String(rec.tracked !== false),
          available_for_sale: String(rec.shopify_available_for_sale),
          synced_at: nowIso(), updated_date: nowIso(),
          created_date: nowIso(),
        }, { onConflict: 'base44_id' });
      }
    }

    if (cur) {
      const { error } = await service.from('feedmanager_products').update(row).eq('base44_id', id);
      if (error) throw error;
      updated++;
    } else {
      const { error } = await service.from('feedmanager_products').insert({
        ...row, base44_id: id, qr_code_id: id, reserved_quantity: '0',
        reorder_threshold: '0', is_bulk: 'false', is_sample: 'false',
        stock_quantity: row.stock_quantity || '0', created_date: nowIso(),
      });
      if (error) throw error;
      created++;
    }
  }

  // Shopify-linked items no longer published stop selling here too.
  for (const [variantId, cur] of existing) {
    if (!seen.has(variantId) && String(cur.is_active) !== 'false') {
      await service.from('feedmanager_products')
        .update({ is_active: 'false', shopify_sync_status: 'unpublished', updated_date: nowIso() })
        .eq('base44_id', cur.base44_id);
      deactivated++;
    }
  }

  const summary = {
    ok: true, mode: admin ? 'admin' : 'storefront_catalog_only',
    configured: admin, products: products.length, variants: wanted.length,
    created, updated, deactivated, by_category: byCategory,
    stock_totals: admin ? totals : null, synced_at: nowIso(),
  };
  await audit(service, {
    action: 'pull', actor, result: admin ? 'ok' : 'catalog_only',
    detail: JSON.stringify(summary),
  });
  return summary;
}

// Queue a staff count push. Only Shopify-linked items, only real counts.
export async function enqueueCountPush(service, { product, location, quantity, countedBy }) {
  if (!product?.shopify_variant_id || !product?.shopify_inventory_item_id) return null;
  if (!LOCATION_IDS[location]) return null;
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 0) return null;
  const col = location === 'labelle' ? 'stock_labelle_quantity' : 'stock_fort_myers_quantity';
  const row = {
    base44_id: newId(), product_id: product.base44_id || product.id,
    product_name: product.name || null,
    shopify_variant_id: String(product.shopify_variant_id),
    shopify_inventory_item_id: String(product.shopify_inventory_item_id),
    location, shopify_location_id: LOCATION_IDS[location],
    quantity: String(qty),
    old_quantity: product[col] == null ? null : String(product[col]),
    counted_by: countedBy || null, status: 'pending', attempts: '0',
    last_error: null, next_attempt_at: nowIso(),
    created_date: nowIso(), updated_date: nowIso(),
  };
  // Replace any older pending push for the same item+location: newest count wins.
  await service.from('feedmanager_shopify_sync_queue')
    .update({ status: 'superseded', updated_date: nowIso() })
    .eq('product_id', row.product_id).eq('location', location).in('status', ['pending', 'failed']);
  const { error } = await service.from('feedmanager_shopify_sync_queue').insert(row);
  if (error) throw error;
  return row;
}

const SET_QTY_MUTATION = `mutation SetQty($input: InventorySetQuantitiesInput!, $key: String!) {
  inventorySetQuantities(input: $input) @idempotent(key: $key) {
    inventoryAdjustmentGroup { id }
    userErrors { field message code }
  }
}`;
const ACTIVATE_MUTATION = `mutation Activate($inventoryItemId: ID!, $locationId: ID!) {
  inventoryActivate(inventoryItemId: $inventoryItemId, locationId: $locationId) {
    inventoryLevel { id }
    userErrors { field message }
  }
}`;

export async function pushOne(service, queueRow, actor = 'system', fetchImpl = fetch) {
  const inventoryItemId = `gid://shopify/InventoryItem/${queueRow.shopify_inventory_item_id}`;
  const locationId = `gid://shopify/Location/${queueRow.shopify_location_id || LOCATION_IDS[queueRow.location]}`;
  const quantity = Number(queueRow.quantity);
  // Shopify requires changeFromQuantity (compare-and-set): read the current
  // on_hand at this location first, then set to the staff-counted quantity.
  const currentQty = async () => {
    const data = await adminGraphql(
      `query($id: ID!) { inventoryItem(id: $id) { inventoryLevels(first: 10) { nodes {
        location { id } quantities(names: ["on_hand"]) { name quantity } } } } }`,
      { id: inventoryItemId }, fetchImpl);
    const lvl = (data?.inventoryItem?.inventoryLevels?.nodes || [])
      .find((l) => l.location?.id === locationId);
    return lvl ? Number(lvl.quantities?.[0]?.quantity || 0) : null;
  };
  let attemptsKey = 0;
  const attempt = async () => { attemptsKey++;
    const changeFromQuantity = await currentQty();
    return adminGraphql(SET_QTY_MUTATION, {
      key: `scr-count-${queueRow.base44_id}-${attemptsKey}`,
      input: {
        name: 'on_hand', reason: 'correction',
        referenceDocumentUri: 'https://app.scrfeed.com/count',
        quantities: [{ inventoryItemId, locationId, quantity, changeFromQuantity: changeFromQuantity ?? 0 }],
      },
    }, fetchImpl);
  };
  let data = await attempt();
  let errors = data?.inventorySetQuantities?.userErrors || [];
  if (errors.length && /not stocked|not.*location|activate/i.test(JSON.stringify(errors))) {
    // Item has no level at this store yet (e.g. 23 items had no LaBelle
    // level): stock it there, then set the counted quantity.
    await adminGraphql(ACTIVATE_MUTATION, { inventoryItemId, locationId }, fetchImpl);
    data = await attempt();
    errors = data?.inventorySetQuantities?.userErrors || [];
  }
  if (errors.length) throw new Error(errors.map((e) => e.message).join('; '));

  const col = queueRow.location === 'labelle' ? 'stock_labelle_quantity' : 'stock_fort_myers_quantity';
  const { data: prod } = await service.from('feedmanager_products')
    .select('*').eq('base44_id', queueRow.product_id).maybeSingle();
  if (prod) {
    const otherCol = queueRow.location === 'labelle' ? 'stock_fort_myers_quantity' : 'stock_labelle_quantity';
    await service.from('feedmanager_products').update({
      [col]: String(quantity),
      stock_quantity: String(quantity + Number(prod[otherCol] || 0)),
      shopify_sync_status: 'synced', shopify_last_synced_at: nowIso(),
      shopify_sync_error: null, updated_date: nowIso(),
    }).eq('base44_id', queueRow.product_id);
    await service.from('feedmanager_shopify_stock_levels').upsert({
      base44_id: `${queueRow.product_id}-${queueRow.location}`,
      product_id: queueRow.product_id,
      shopify_variant_id: queueRow.shopify_variant_id,
      shopify_inventory_item_id: queueRow.shopify_inventory_item_id,
      shopify_location_id: queueRow.shopify_location_id || LOCATION_IDS[queueRow.location],
      location: queueRow.location, location_name: LOCATION_NAMES[queueRow.location],
      available: String(quantity), on_hand: String(quantity),
      synced_at: nowIso(), updated_date: nowIso(), created_date: nowIso(),
    }, { onConflict: 'base44_id' });
  }
  await audit(service, {
    action: 'push', actor: queueRow.counted_by || actor,
    product_id: queueRow.product_id, product_name: queueRow.product_name,
    shopify_variant_id: queueRow.shopify_variant_id, location: queueRow.location,
    old_quantity: queueRow.old_quantity, new_quantity: quantity, result: 'ok',
  });
}

export async function processQueue(service, actor = 'system', fetchImpl = fetch) {
  const { data: rows, error } = await service.from('feedmanager_shopify_sync_queue')
    .select('*').in('status', ['pending', 'failed'])
    .order('created_date', { ascending: true }).limit(50);
  if (error) throw error;
  const due = (rows || []).filter((r) => !r.next_attempt_at || r.next_attempt_at <= nowIso());
  let done = 0, failed = 0;
  for (const row of due) {
    const attempts = Number(row.attempts || 0) + 1;
    try {
      if (!shopifyConfigured()) throw new Error('Shopify admin credential not set in server env');
      await pushOne(service, row, actor, fetchImpl);
      await service.from('feedmanager_shopify_sync_queue')
        .update({ status: 'done', attempts: String(attempts), last_error: null, updated_date: nowIso() })
        .eq('base44_id', row.base44_id);
      done++;
    } catch (e) {
      const backoffMin = Math.min(60, 2 ** attempts);
      await service.from('feedmanager_shopify_sync_queue').update({
        status: 'failed', attempts: String(attempts),
        last_error: String(e.message || e).slice(0, 500),
        next_attempt_at: new Date(Date.now() + backoffMin * 60000).toISOString(),
        updated_date: nowIso(),
      }).eq('base44_id', row.base44_id);
      await service.from('feedmanager_products').update({
        shopify_sync_status: 'push_failed',
        shopify_sync_error: String(e.message || e).slice(0, 500),
        updated_date: nowIso(),
      }).eq('base44_id', row.product_id);
      await audit(service, {
        action: 'push', actor: row.counted_by || actor, product_id: row.product_id,
        product_name: row.product_name, shopify_variant_id: row.shopify_variant_id,
        location: row.location, old_quantity: row.old_quantity,
        new_quantity: row.quantity, result: 'failed', detail: e.message,
      });
      failed++;
    }
  }
  return { ok: failed === 0, queued: due.length, done, failed, configured: shopifyConfigured() };
}

export async function syncStatus(service) {
  const [{ data: queue }, { data: audits }, { count: productCount }] = await Promise.all([
    service.from('feedmanager_shopify_sync_queue').select('*')
      .in('status', ['pending', 'failed']).order('created_date', { ascending: false }).limit(20),
    service.from('feedmanager_shopify_sync_audit').select('*')
      .order('created_date', { ascending: false }).limit(20),
    service.from('feedmanager_products').select('*', { count: 'exact', head: true })
      .not('shopify_variant_id', 'is', null),
  ]);
  const lastPull = (audits || []).find((a) => a.action === 'pull');
  return {
    configured: shopifyConfigured(),
    missing: missingCredentialNames(),
    shop_domain: SHOP(),
    linked_products: productCount ?? null,
    pending_pushes: (queue || []).length,
    queue: (queue || []).map((r) => ({
      product_name: r.product_name, location: r.location, quantity: r.quantity,
      status: r.status, attempts: r.attempts, last_error: r.last_error,
      counted_by: r.counted_by, created_date: r.created_date,
    })),
    last_pull_at: lastPull?.created_date || null,
    last_pull_result: lastPull?.result || null,
    recent_audit: (audits || []).slice(0, 10).map((a) => ({
      action: a.action, product_name: a.product_name, location: a.location,
      old_quantity: a.old_quantity, new_quantity: a.new_quantity,
      actor: a.actor, result: a.result, created_date: a.created_date,
    })),
    conflict_rule: 'Shopify owns catalog fields. A staff count owns quantity at that store and pushes to Shopify; pulls never overwrite a pending counted quantity.',
  };
}
