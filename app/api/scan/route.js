import { isAdmin } from '@/lib/db';
import { runAll } from '@/lib/scanner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function handle(req) {
  if (!isAdmin(req)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const summary = await runAll();
    return Response.json({ ok: true, at: new Date().toISOString(), summary });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
