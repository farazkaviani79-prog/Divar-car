// یک بار باز کن تا webhook ربات تنظیم شود:
// /api/bale/setup?key=ADMIN_PASSWORD
import { baleCall } from '@/lib/bale';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  const url = new URL(req.url);
  if (!process.env.ADMIN_PASSWORD || url.searchParams.get('key') !== process.env.ADMIN_PASSWORD)
    return Response.json({ error: 'unauthorized' }, { status: 401 });

  const base = process.env.PUBLIC_URL || 'https://divar-car.vercel.app';
  const hook = `${base}/api/bale?s=${encodeURIComponent(process.env.CRON_SECRET || '')}`;
  const result = await baleCall('setWebhook', { url: hook });
  const info = await baleCall('getWebhookInfo', {});
  return Response.json({ setWebhook: result, info: { ...info, result: info?.result && { ...info.result, url: '(hidden)' } } });
}
