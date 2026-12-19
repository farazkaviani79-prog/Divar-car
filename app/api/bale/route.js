// Webhook ربات بله
import { after } from 'next/server';
import { handleUpdate, reportScan } from '@/lib/bot';
import { runAll } from '@/lib/scanner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req) {
  const s = new URL(req.url).searchParams.get('s');
  if (!process.env.CRON_SECRET || s !== process.env.CRON_SECRET)
    return Response.json({ ok: false }, { status: 401 });

  let update;
  try {
    update = await req.json();
  } catch {
    return Response.json({ ok: true });
  }

  try {
    const result = await handleUpdate(update);
    if (result === 'scan') {
      after(async () => {
        try {
          await reportScan(await runAll(240_000));
        } catch (e) {
          await reportScan([{ watch: 'اسکن', error: String(e.message || e) }]);
        }
      });
    }
  } catch (e) {
    console.error('bot error', e);
  }
  return Response.json({ ok: true });
}

export async function GET() {
  return Response.json({ ok: true, bot: 'divar-car' });
}
