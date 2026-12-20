// مدیریت کاربران از صفحه‌ی وب (/users). احراز هویت فقط با هدر ادمین (adminGuard)؛ رمز در URL رد می‌شود.
import { isAdmin } from '@/lib/db';
import { adminGuard } from '@/lib/adminGuard';
import { listUsers, addUser, updateUser, removeUser, ROLES } from '@/lib/users';
import { toEnDigits } from '@/lib/persian';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const H = { 'Cache-Control': 'no-store' };
const json = (body, status = 200) => Response.json(body, { status, headers: H });

export async function GET(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;
  try {
    return json({ roles: ROLES, users: await listUsers() });
  } catch (e) {
    return json({ error: String(e.message || e) }, 500);
  }
}

export async function POST(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;
  let b;
  try {
    b = await req.json();
  } catch {
    return json({ error: 'بدنه‌ی نامعتبر' }, 400);
  }
  const r = await addUser({
    chat_id: toEnDigits(String(b.chat_id ?? '')),
    name: b.name,
    role: b.role || 'viewer',
    days: b.days === undefined || b.days === '' ? 30 : Number(toEnDigits(String(b.days))),
  });
  return r.error ? json({ error: r.error }, 400) : json(r);
}

export async function PATCH(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;
  let b;
  try {
    b = await req.json();
  } catch {
    return json({ error: 'بدنه‌ی نامعتبر' }, 400);
  }
  const { chat_id, ...patch } = b || {};
  const r = await updateUser(toEnDigits(String(chat_id ?? '')), patch);
  return r.error ? json({ error: r.error }, r.error === 'کاربر پیدا نشد' ? 404 : 400) : json(r);
}

export async function DELETE(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;
  const id = toEnDigits(new URL(req.url).searchParams.get('chat_id') || '');
  const r = await removeUser(id);
  return r.error ? json({ error: r.error }, 400) : json(r);
}
