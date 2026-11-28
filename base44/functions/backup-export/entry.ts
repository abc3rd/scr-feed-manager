import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from 'base44:runtime';

// Nightly Black Box backup -> n8n. The "SCR Black-Box Backup" workflow calls this
// once per table and saves the rows as a dated file in the SCR Black Box Drive
// folder. Read only. The caller must send the backup key (secret SCR_BACKUP_KEY)
// in the x-scr-backup-key header; nothing else, not even a signed-in admin, gets in.

export const BACKUP_TABLES = ['Product', 'Order', 'PickTicket', 'Announcement', 'Reward', 'StarsMember', 'User'];
const PAGE = 500;
const MAX_ROWS = 50000;

function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default async function (req: Request) {
  try {
    const expected = secrets.get('SCR_BACKUP_KEY') || '';
    const given = req.headers.get('x-scr-backup-key') || '';
    if (!sameKey(given, expected)) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const entity = String(body?.entity || '');
    if (!BACKUP_TABLES.includes(entity)) return Response.json({ error: 'Unknown table' }, { status: 400 });

    const base44 = createClientFromRequest(req);
    const table = base44.asServiceRole.entities[entity];
    const rows: unknown[] = [];
    for (let skip = 0; skip < MAX_ROWS; skip += PAGE) {
      const page = await table.list('created_date', PAGE, skip);
      rows.push(...(page || []));
      if (!page || page.length < PAGE) break;
    }
    return Response.json({ entity, count: rows.length, exported_at: new Date().toISOString(), rows });
  } catch (error) {
    return Response.json({ error: String((error as Error)?.message || error) }, { status: 500 });
  }
}
