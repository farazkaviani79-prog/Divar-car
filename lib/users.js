// مدیریت کاربران (نقش‌ها، انقضا، گیرنده‌ی هشدار). مالک اصلی = BALE_CHAT_ID (همیشه ادمین، نیازی به ردیف جدول ندارد).
// نقش‌ها: viewer = فقط‌خواندنی روی لیست و فرصت‌های مدیر؛ full = ماشین‌های خودش + هشدار به chat خودش؛ admin = همه‌چیز + مدیریت کاربران.
// اگر جدول app_users هنوز ساخته نشده باشد (قبل از migration) هیچ کاربر دیگری وجود ندارد و رفتار همان تک‌کاربره‌ی قبلی است.
import { db } from './db';
import { sendBale } from './bale';

export const ROLES = ['viewer', 'full', 'admin'];
export const ROLE_LABEL = { viewer: '👁 مشاهده', full: '🚗 کامل', admin: '👑 ادمین' };
export const NEXT_ROLE = { viewer: 'full', full: 'admin', admin: 'viewer' };
export const DEFAULT_DAYS = 30;
const DAY = 86400_000;

export const ownerChat = () => String(process.env.BALE_CHAT_ID || '');

// مجوزها بر اساس نقش
const PERMS = {
  viewer: { view: true },
  full: { view: true, manageOwn: true },
  admin: { view: true, manageOwn: true, scan: true, users: true },
};
export const can = (user, perm) => !!(user && !user.expired && PERMS[user.role]?.[perm]);

export const isExpired = (row, now = Date.now()) => !!(row?.expires_at && new Date(row.expires_at).getTime() <= now);
export const validChatId = (v) => /^\d{3,20}$/.test(String(v ?? '').trim());

// خروجی: null (ناشناس/غیرفعال)، یا { chat_id, role, expired, owner, expires_at, name }
export async function getUser(chat) {
  const id = String(chat ?? '');
  if (!id) return null;
  if (id === ownerChat()) return { chat_id: id, role: 'admin', owner: true, expired: false };
  try {
    const { data, error } = await db().from('app_users').select('*').eq('chat_id', id).single();
    if (error || !data || !data.active) return null;
    if (!ROLES.includes(data.role)) return null;
    return { chat_id: id, name: data.name, role: data.role, owner: false, expires_at: data.expires_at, expired: isExpired(data), note: data.note ?? null, trial: data.note === 'trial' };
  } catch {
    return null;
  }
}

// محدوده‌ی ماشین‌های کاربر: full ⇒ فقط مال خودش؛ admin/viewer ⇒ لیست اصلی (owner_chat_id خالی)
export const scopeOf = (user) => (user?.role === 'full' ? user.chat_id : null);
export const inScope = (w, scope) => (scope ? String(w.owner_chat_id ?? '') === String(scope) : !w.owner_chat_id);

export async function watchesInScope(scope, { onlyActive = false } = {}) {
  const { data, error } = await db().from('watches').select('*').order('id');
  if (error) throw new Error(error.message);
  return (data || []).filter((w) => inScope(w, scope) && (!onlyActive || w.active));
}

export async function listUsers() {
  const { data, error } = await db().from('app_users').select('*').order('created_at');
  if (error) throw new Error(error.message);
  return (data || []).map((u) => ({ ...u, expired: isExpired(u) }));
}

export function cleanName(v) {
  return String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || null;
}

export async function addUser({ chat_id, name = null, role = 'viewer', days = DEFAULT_DAYS }) {
  const id = String(chat_id ?? '').trim();
  if (!validChatId(id)) return { error: 'شناسه‌ی چت باید عدد باشد' };
  if (id === ownerChat()) return { error: 'این شناسه مالک اصلی است' };
  if (!ROLES.includes(role)) return { error: 'نقش نامعتبر است' };
  const d = Number(days);
  if (!Number.isFinite(d) || d < 0 || d > 3650) return { error: 'مدت نامعتبر است' };
  const now = Date.now();
  const row = {
    chat_id: id,
    name: cleanName(name),
    role,
    active: true,
    expires_at: d === 0 ? null : new Date(now + d * DAY).toISOString(),
    note: null, // افزودن دستی توسط مدیر ⇒ عضو کامل (وضعیت «آزمایشی» پاک می‌شود)
    updated_at: new Date(now).toISOString(),
  };
  const { error } = await db().from('app_users').upsert(row, { onConflict: 'chat_id' });
  if (error) return { error: error.message };
  return { ok: true, user: row };
}

export async function updateUser(chat_id, patch = {}) {
  const id = String(chat_id ?? '').trim();
  if (id === ownerChat()) return { error: 'مالک اصلی قابل تغییر نیست' };
  const { data: cur, error: e0 } = await db().from('app_users').select('*').eq('chat_id', id).single();
  if (e0 || !cur) return { error: 'کاربر پیدا نشد' };
  const upd = { updated_at: new Date().toISOString() };
  if (patch.role !== undefined) {
    if (!ROLES.includes(patch.role)) return { error: 'نقش نامعتبر است' };
    upd.role = patch.role;
  }
  if (patch.name !== undefined) upd.name = cleanName(patch.name);
  if (patch.active !== undefined) upd.active = !!patch.active;
  if (patch.extendDays !== undefined) {
    const d = Number(patch.extendDays);
    if (!Number.isFinite(d) || d <= 0 || d > 3650) return { error: 'مدت نامعتبر است' };
    // تمدید از «بعد از انقضای فعلی» یا از همین حالا (هرکدام دیرتر)
    const base = cur.expires_at ? Math.max(new Date(cur.expires_at).getTime(), Date.now()) : Date.now();
    upd.expires_at = new Date(base + d * DAY).toISOString();
    if (cur.note === 'trial') upd.note = 'paid'; // تمدید دستی کاربر آزمایشی = فعال‌سازی عضویت
  }
  if (patch.expires_at !== undefined) upd.expires_at = patch.expires_at ? new Date(patch.expires_at).toISOString() : null;
  const { error } = await db().from('app_users').update(upd).eq('chat_id', id);
  if (error) return { error: error.message };
  return { ok: true, user: { ...cur, ...upd } };
}

export async function removeUser(chat_id) {
  const id = String(chat_id ?? '').trim();
  if (id === ownerChat()) return { error: 'مالک اصلی قابل حذف نیست' };
  const { error } = await db().from('app_users').delete().eq('chat_id', id);
  if (error) return { error: error.message };
  return { ok: true };
}

// گیرنده‌های هشدارِ یک ماشین:
//  - ماشین کاربر (owner_chat_id) ⇒ فقط خودِ او (اگر فعال و منقضی‌نشده)
//  - ماشین لیست اصلی ⇒ مالک + همه‌ی ادمین‌ها و کاربران «مشاهده»‌ی فعال و منقضی‌نشده
export async function recipientsFor(w) {
  const owner = ownerChat();
  let users = [];
  try {
    const { data } = await db().from('app_users').select('*');
    users = (data || []).filter((u) => u.active && !isExpired(u) && u.note !== 'trial'); // آزمایشی‌ها هشدار نمی‌گیرند
  } catch {}
  if (w?.owner_chat_id) {
    const id = String(w.owner_chat_id);
    return users.some((u) => String(u.chat_id) === id) ? [id] : [];
  }
  const ids = new Set(owner ? [owner] : []);
  for (const u of users) if (u.role === 'viewer' || u.role === 'admin') ids.add(String(u.chat_id));
  return [...ids];
}

// ارسال به همه‌ی گیرنده‌ها؛ true اگر دست‌کم یک ارسال موفق بود
export async function notifyAll(recipients, text, extra = {}) {
  let any = false;
  for (const chat of recipients) {
    try {
      if (await sendBale(text, extra, chat)) any = true;
    } catch {}
  }
  return any;
}

// کاربرانی که ماشین‌هایشان نباید اسکن شود (منقضی یا غیرفعال یا حذف‌شده)
export async function inactiveOwnerSet() {
  const bad = new Set();
  try {
    const { data: us } = await db().from('app_users').select('*');
    const okIds = new Set((us || []).filter((u) => u.active && !isExpired(u)).map((u) => String(u.chat_id)));
    const { data: ws } = await db().from('watches').select('owner_chat_id');
    for (const w of ws || []) if (w.owner_chat_id && !okIds.has(String(w.owner_chat_id))) bad.add(String(w.owner_chat_id));
  } catch {}
  return bad;
}
