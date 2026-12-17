// یک بار صدا بزن تا webhook ربات تنظیم شود. احراز هویت فقط با هدر (رمز هرگز در URL نیست):
//   x-admin-key: <ADMIN_PASSWORD>   یا   Authorization: Bearer <CRON_SECRET>
import { baleCall } from '@/lib/bale';
import { isAdmin } from '@/lib/db';
import { adminGuard } from '@/lib/adminGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;

  const base = process.env.PUBLIC_URL || 'https://divar-car.vercel.app';
  const hook = `${base}/api/bale?s=${encodeURIComponent(process.env.CRON_SECRET || '')}`;
  const result = await baleCall('setWebhook', { url: hook });
  const info = await baleCall('getWebhookInfo', {});
  return Response.json({ setWebhook: result, info: { ...info, result: info?.result && { ...info.result, url: '(hidden)' } } });
}
