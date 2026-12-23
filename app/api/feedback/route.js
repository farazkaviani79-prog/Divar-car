// خلاصه‌ی بازخورد مشتری‌ها (فقط ادمین). احراز هویت فقط با هدر؛ رمز در URL رد می‌شود.
import { isAdmin } from '@/lib/db';
import { adminGuard } from '@/lib/adminGuard';
import { feedbackSummary } from '@/lib/feedback';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const H = { 'Cache-Control': 'no-store' };

export async function GET(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;
  const d = Number(new URL(req.url).searchParams.get('days') || 30);
  const r = await feedbackSummary(Number.isFinite(d) && d > 0 && d <= 365 ? d : 30);
  return Response.json(r, { status: r.error ? 500 : 200, headers: H });
}
