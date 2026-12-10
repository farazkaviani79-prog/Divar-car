import { db, isAdmin } from '@/lib/db';
import { scanWatch } from '@/lib/scanner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handle(req) {
  if (!isAdmin(req)) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const deadline = Date.now() + 45_000;
  const { data: watches, error } = await db().from('watches').select('*').eq('active', true);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const summary = [];
  for (const w of watches) {
    if (Date.now() > deadline) {
      summary.push({ watch: w.label, skipped: 'time limit' });
      continue;
    }
    try {
      summary.push(await scanWatch(w, deadline));
    } catch (e) {
      summary.push({ watch: w.label, error: String(e.message || e) });
    }
  }
  return Response.json({ ok: true, at: new Date().toISOString(), summary });
}

export const GET = handle;
export const POST = handle;
