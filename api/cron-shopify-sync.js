// Scheduled Shopify sync: push queued staff counts, then pull catalog+stock.
// Vercel Cron sends Authorization: Bearer $CRON_SECRET when CRON_SECRET is
// set; SHOPIFY_SCHEDULER_TOKEN in x-sync-key is also accepted. Fail closed: with neither env set, all requests are rejected.
import { createClient } from '@supabase/supabase-js';
import { pullCatalog, processQueue } from './shopify-sync.js';

const service = createClient(
  process.env.SUPABASE_URL || 'https://nrvxfjnpfiuutuuepjxj.supabase.co',
  process.env.SUPABASE_SERVICE_ROLE_KEY || ''
);

export default async function handler(req, res) {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const schedulerToken = (process.env.SHOPIFY_SCHEDULER_TOKEN || '').trim();
  const auth = req.headers.authorization || '';
  const key = req.headers['x-sync-key'] || '';
  const ok = (cronSecret && auth === `Bearer ${cronSecret}`) || (schedulerToken && key === schedulerToken);
  if (!ok) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const push = await processQueue(service, 'cron').catch((e) => ({ ok: false, error: e.message }));
    const pull = await pullCatalog(service, 'cron');
    return res.status(200).json({ ok: true, push, pull });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message || 'Sync failed' });
  }
}
