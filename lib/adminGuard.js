// نگهبان مشترک مسیرهای ادمین: احراز هویت فقط با هدر (از طریق isAdmin موجود)، و رد هر رمز در URL.
// استفاده: const denied = adminGuard(req, isAdmin); if (denied) return denied;
export const SECRET_PARAMS = ['key', 'password', 'pass', 'secret', 'admin_key', 'adminkey', 'x-admin-key', 'authorization'];

export function adminGuard(req, isAdmin, extraSecretParams = []) {
  const h = { 'Cache-Control': 'no-store' };
  if (!isAdmin(req)) return Response.json({ error: 'unauthorized' }, { status: 401, headers: h });
  const bad = [...SECRET_PARAMS, ...extraSecretParams];
  for (const k of new URL(req.url).searchParams.keys()) {
    if (bad.includes(k.toLowerCase()))
      return Response.json(
        { error: 'secrets_in_url_not_allowed', hint: 'رمز را فقط در هدر x-admin-key یا Authorization بفرست، نه در URL.' },
        { status: 400, headers: h }
      );
  }
  return null;
}
