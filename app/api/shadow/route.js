// مقایسه‌ی فقط‌خواندنیِ v1 و v2 روی داده‌ی واقعی. هیچ چیزی در دیتابیس نمی‌نویسد و پیام نمی‌فرستد.
//
// احراز هویت: فقط با هدر (رمز هرگز در URL نیست):
//   x-admin-key: <ADMIN_PASSWORD>      یا      Authorization: Bearer <CRON_SECRET>
//
//   GET /api/shadow            ← خلاصه‌ی همه‌ی دیده‌بان‌ها
//   GET /api/shadow?watch=4    ← یک دیده‌بان، با فهرست کامل
import { db, isAdmin } from '@/lib/db';
import { handleShadow } from '@/lib/shadow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export function GET(req) {
  return handleShadow(req, { isAdmin, getDb: db });
}
