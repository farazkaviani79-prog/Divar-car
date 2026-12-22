// تست مدیریت کاربران: نقش‌ها، انقضا، گیرنده‌ها، ربات، اسکنر (نسخه‌ی جدا برای هر مالک) و API وب.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';

process.env.VERIFY_BEFORE_ALERT = 'off'; // این فایل موضوع دیگری را می‌آزماید؛ بازخوانی قبل از هشدار در verify.test.mjs آزموده می‌شود
process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1000';
process.env.ADMIN_PASSWORD = 'pw-test';
process.env.CRON_SECRET = 'cron-test';
const U = await import('../lib/users.js');
const { handleUpdate, kbFor } = await import('../lib/bot.js');
const { scanWatch, runAll } = await import('../lib/scanner.js');
const route = await import('../app/api/users/route.js');

const DAY = 86400_000;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const user = (chat_id, role, extra = {}) => ({ chat_id, name: null, role, active: true, expires_at: iso(10 * DAY), ...extra });
const watch = (id, owner = null, extra = {}) => ({ id, label: `w${id}`, query: 'پژو 206', city_id: '1', active: true, discount_pct: 10, condition_mode: 'strict', owner_chat_id: owner, last_scanned_at: null, ...extra });

let sent;
function install(db) {
  globalThis.__FAKE_SUPABASE__ = db;
  sent = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('tapi.bale.ai')) {
      sent.push({ method: u.split('/').pop(), ...JSON.parse(init?.body || '{}') });
      return jsonResponse({ ok: true, result: {} });
    }
    if (u.includes('api.divar.ir/v8/postlist'))
      return jsonResponse({ list_widgets: [{ title: 'پژو هدف', action: { payload: { token: 'target' } }, middle_description_text: '۸۶۰ میلیون تومان' }] });
    throw new Error('unexpected fetch ' + u);
  };
}
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; delete process.env.PRICING_ENGINE; });

const text = (chat, t) => ({ message: { chat: { id: chat }, text: t } });
const cb = (chat, data) => ({ callback_query: { id: 'q', data, message: { chat: { id: chat }, message_id: 9 } } });
const msgsTo = (chat) => sent.filter((m) => m.method === 'sendMessage' && String(m.chat_id) === String(chat));

// ---------- lib/users ----------
test('مجوزها: مشاهده فقط view؛ کامل manageOwn؛ ادمین همه؛ منقضی هیچ', () => {
  assert.equal(U.can({ role: 'viewer' }, 'view'), true);
  assert.equal(U.can({ role: 'viewer' }, 'manageOwn'), false);
  assert.equal(U.can({ role: 'full' }, 'manageOwn'), true);
  assert.equal(U.can({ role: 'full' }, 'scan'), false);
  assert.equal(U.can({ role: 'full' }, 'users'), false);
  assert.equal(U.can({ role: 'admin' }, 'users'), true);
  assert.equal(U.can({ role: 'admin', expired: true }, 'view'), false);
  assert.equal(U.can(null, 'view'), false);
});
test('getUser: مالک=ادمین بدون ردیف؛ ناشناس/غیرفعال=null؛ منقضی علامت می‌خورد', async () => {
  install(makeDb({ tables: { app_users: [user('2001', 'full'), user('2002', 'viewer', { active: false }), user('2003', 'viewer', { expires_at: iso(-DAY) }), user('2004', 'bogus')] } }));
  assert.deepEqual([(await U.getUser('1000')).role, (await U.getUser('1000')).owner], ['admin', true]);
  assert.equal((await U.getUser('2001')).role, 'full');
  assert.equal(await U.getUser('9999'), null);
  assert.equal(await U.getUser('2002'), null);
  assert.equal((await U.getUser('2003')).expired, true);
  assert.equal(await U.getUser('2004'), null);
});
test('addUser: اعتبارسنجی، انقضای ۳۰ روزه، نامحدود با ۰، مالک رد می‌شود', async () => {
  const db = makeDb(); install(db);
  assert.ok((await U.addUser({ chat_id: 'abc' })).error);
  assert.ok((await U.addUser({ chat_id: '1000' })).error);
  assert.ok((await U.addUser({ chat_id: '2001', role: 'root' })).error);
  assert.ok((await U.addUser({ chat_id: '2001', days: -1 })).error);
  const r = await U.addUser({ chat_id: '2001', name: ' علی ', role: 'full' });
  assert.equal(r.ok, true);
  const row = db.tables.app_users[0];
  assert.equal(row.name, 'علی');
  const dd = (new Date(row.expires_at).getTime() - Date.now()) / DAY;
  assert.ok(dd > 29.9 && dd <= 30);
  await U.addUser({ chat_id: '2002', days: 0 });
  assert.equal(db.tables.app_users.find((u) => u.chat_id === '2002').expires_at, null);
  await U.addUser({ chat_id: '2001', role: 'viewer' }); // upsert، تکراری نمی‌شود
  assert.equal(db.tables.app_users.filter((u) => u.chat_id === '2001').length, 1);
});
test('updateUser: تمدید از انقضای فعلی یا از اکنون (هرکدام دیرتر)، نقش، غیرفعال؛ مالک دست‌نخورده', async () => {
  const exp = iso(5 * DAY);
  const db = makeDb({ tables: { app_users: [user('2001', 'viewer', { expires_at: exp }), user('2002', 'viewer', { expires_at: iso(-3 * DAY) })] } }); install(db);
  await U.updateUser('2001', { extendDays: 30 });
  const d1 = (new Date(db.tables.app_users[0].expires_at) - new Date(exp)) / DAY;
  assert.ok(Math.abs(d1 - 30) < 0.01);
  await U.updateUser('2002', { extendDays: 30 });
  const d2 = (new Date(db.tables.app_users[1].expires_at) - Date.now()) / DAY;
  assert.ok(d2 > 29.9 && d2 <= 30);
  await U.updateUser('2001', { role: 'admin', active: false });
  assert.deepEqual([db.tables.app_users[0].role, db.tables.app_users[0].active], ['admin', false]);
  assert.ok((await U.updateUser('1000', { role: 'viewer' })).error);
  assert.ok((await U.updateUser('7777', { role: 'viewer' })).error);
  assert.ok((await U.updateUser('2001', { role: 'x' })).error);
  assert.ok((await U.removeUser('1000')).error);
  assert.equal((await U.removeUser('2001')).ok, true);
});
test('recipientsFor: لیست اصلی ⇒ مالک+مشاهده+ادمین فعال (نه full/منقضی/غیرفعال)؛ ماشین کاربر ⇒ فقط خودش اگر معتبر', async () => {
  install(makeDb({ tables: { app_users: [user('2001', 'viewer'), user('2002', 'admin'), user('2003', 'full'), user('2004', 'viewer', { active: false }), user('2005', 'viewer', { expires_at: iso(-DAY) })] } }));
  assert.deepEqual((await U.recipientsFor(watch(1))).sort(), ['1000', '2001', '2002']);
  assert.deepEqual(await U.recipientsFor(watch(2, '2003')), ['2003']);
  assert.deepEqual(await U.recipientsFor(watch(3, '2005')), []);
  assert.deepEqual(await U.recipientsFor(watch(4, '9999')), []);
});

// ---------- ربات ----------
function botDb() {
  return makeDb({
    tables: {
      app_users: [user('2001', 'viewer'), user('2002', 'full'), user('2003', 'viewer', { expires_at: iso(-DAY) }), user('2004', 'admin')],
      watches: [watch('1'), watch('2', '2002'), watch('3', '2005')], // id متنی چون داده‌ی callback متن است (دیتابیس واقعی تبدیل می‌کند)
      ads: [
        { token: 'm1', watch_id: '1', title: 'اصلی', price: 1, is_deal: true, created_at: iso(-1000) },
        { token: 'u1', watch_id: '2', title: 'کاربر', price: 1, is_deal: true, created_at: iso(-1000) },
      ],
    },
  });
}
test('ربات: ناشناس «آزمایشی» ثبت‌نام می‌شود (نه دسترسی کامل)؛ منقضی پیام تمدید می‌گیرد', async () => {
  const db = botDb(); install(db);
  await handleUpdate(text(9999, '/start'));
  assert.equal(db.tables.app_users.find((x) => x.chat_id === '9999').note, 'trial');
  assert.equal((await U.getUser('9999')).trial, true);
  await handleUpdate(text(2003, '/start'));
  assert.match(msgsTo(2003)[0].text, /تمام شده/);
  assert.notEqual(await handleUpdate(text(2003, '🔍 اسکن الان')), 'scan');
});
test('ربات: منوی هر نقش', () => {
  const flat = (u) => kbFor(u).keyboard.flat().map((b) => b.text);
  assert.deepEqual(flat({ role: 'viewer' }), ['📋 ماشین‌های من', '🔥 فرصت‌های اخیر']);
  assert.ok(flat({ role: 'full' }).includes('➕ افزودن ماشین'));
  assert.ok(!flat({ role: 'full' }).includes('🔍 اسکن الان'));
  assert.ok(flat({ role: 'admin' }).includes('👥 کاربران'));
});
test('ربات «مشاهده»: لیست اصلی فقط‌خواندنی؛ افزودن/اسکن/کاربران/دکمه‌ی حذف جعلی همه رد می‌شوند', async () => {
  const db = botDb(); install(db);
  await handleUpdate(text(2001, '📋 ماشین‌های من'));
  const m = msgsTo(2001)[0];
  assert.match(m.text, /فقط مشاهده/);
  assert.match(m.text, /w1/);
  assert.doesNotMatch(m.text, /w2/);
  assert.equal(m.reply_markup, undefined);
  for (const t of ['➕ افزودن ماشین', '👥 کاربران', '/users', '/adduser 555555 کامل']) {
    sent.length = 0;
    assert.notEqual(await handleUpdate(text(2001, t)), 'scan');
    assert.match(msgsTo(2001)[0].text, /فعال نیست/);
  }
  assert.notEqual(await handleUpdate(text(2001, '🔍 اسکن الان')), 'scan');
  await handleUpdate(cb(2001, 'w:d:1'));
  await handleUpdate(cb(2001, 'u:d:2002'));
  assert.equal(db.log.filter((l) => l.op === 'delete').length, 0);
  assert.equal(db.tables.app_users.length, 4);
  sent.length = 0;
  await handleUpdate(text(2001, '🔥 فرصت‌های اخیر'));
  assert.match(msgsTo(2001)[0].text, /اصلی/);
  assert.doesNotMatch(msgsTo(2001)[0].text, /کاربر/);
});
test('ربات «کامل»: فقط ماشین/فرصت خودش؛ نمی‌تواند ماشین لیست اصلی را تغییر دهد؛ ماشین جدید owner_chat_id می‌گیرد', async () => {
  const db = botDb(); install(db);
  await handleUpdate(text(2002, '📋 ماشین‌های من'));
  const m = msgsTo(2002)[0];
  assert.match(m.text, /w2/);
  assert.doesNotMatch(m.text, /w1/);
  assert.ok(m.reply_markup);
  await handleUpdate(cb(2002, 'w:d:1')); // ماشین اصلی
  await handleUpdate(cb(2002, 'w:t:1'));
  assert.equal(db.tables.watches.find((w) => w.id === '1').active, true);
  assert.equal(db.log.filter((l) => l.op === 'delete').length, 0);
  assert.notEqual(await handleUpdate(text(2002, '🔍 اسکن الان')), 'scan');
  sent.length = 0;
  await handleUpdate(text(2002, '🔥 فرصت‌های اخیر'));
  assert.match(msgsTo(2002)[0].text, /کاربر/);
  assert.doesNotMatch(msgsTo(2002)[0].text, /اصلی/);
  // افزودن
  db.tables.bot_state = [{ chat_id: '2002', step: 'chassis_mode', draft: { label: 'سمند', query: 'سمند', body_mode: 'paint' } }];
  await handleUpdate(cb(2002, 'sm:strict'));
  const nw = db.tables.watches.find((w) => w.label === 'سمند');
  assert.equal(nw.owner_chat_id, '2002');
  // حذف ماشین خودش
  await handleUpdate(cb(2002, 'w:d:2'));
  assert.equal(db.log.filter((l) => l.op === 'delete').length, 1);
});
test('ربات ادمین (مالک): ماشین جدیدش owner_chat_id ندارد؛ اسکن مجاز؛ /adduser و دکمه‌های کاربران کار می‌کنند', async () => {
  const db = botDb(); install(db);
  db.tables.bot_state = [{ chat_id: '1000', step: 'chassis_mode', draft: { label: 'سمند', query: 'سمند', body_mode: 'paint' } }];
  await handleUpdate(cb(1000, 'sm:strict'));
  assert.equal(db.tables.watches.find((w) => w.label === 'سمند').owner_chat_id, undefined);
  assert.equal(await handleUpdate(text(1000, '🔍 اسکن الان')), 'scan');
  sent.length = 0;
  await handleUpdate(text(1000, '/adduser ۵۵۵۵۵۵ کامل 15'));
  const nu = db.tables.app_users.find((u) => u.chat_id === '555555');
  assert.equal(nu.role, 'full');
  const days = (new Date(nu.expires_at) - Date.now()) / DAY;
  assert.ok(days > 14.9 && days <= 15);
  assert.equal(msgsTo(555555).length, 1); // پیام خوش‌آمد
  assert.match(msgsTo(1000)[0].text, /اضافه شد/);
  sent.length = 0;
  await handleUpdate(text(1000, '/adduser 12'));
  assert.match(msgsTo(1000)[0].text, /خطا/);
  await handleUpdate(text(1000, '/adduser 777777 هیچی'));
  assert.equal(db.tables.app_users.some((u) => u.chat_id === '777777'), false);
  // دکمه‌های کاربران
  await handleUpdate(cb(1000, 'u:r:555555'));
  assert.equal(db.tables.app_users.find((u) => u.chat_id === '555555').role, 'admin');
  await handleUpdate(cb(1000, 'u:t:555555'));
  assert.equal(db.tables.app_users.find((u) => u.chat_id === '555555').active, false);
  const before = new Date(db.tables.app_users.find((u) => u.chat_id === '555555').expires_at).getTime();
  await handleUpdate(cb(1000, 'u:e:555555'));
  assert.ok(new Date(db.tables.app_users.find((u) => u.chat_id === '555555').expires_at).getTime() > before + 29 * DAY);
  await handleUpdate(cb(1000, 'u:d:555555'));
  assert.equal(db.tables.app_users.some((u) => u.chat_id === '555555'), false);
});

// ---------- اسکنر ----------
const mkPool = (watch_id, n = 60) => Array.from({ length: n }, (_, i) => ({
  token: `old${watch_id}_${i}`, watch_id, excluded: false, title: `پژو ${i}`, price: 1_000_000_000 + (i % 20) * 1_000_000, km: 50000, year: 1399,
  condition: 'healthy', body_state: 'ok', chassis_state: 'ok', notified: true, is_deal: false, created_at: iso(-(10 * DAY + i * 1000)),
}));

test('اسکنر: ماشین کاربر با همان عبارتِ لیست اصلی نسخه‌ی خودش از آگهی را می‌گیرد (و دوباره اسکن، تکراری نمی‌سازد)', async () => {
  const db = makeDb({ tables: { watches: [watch(1), watch(2, '2002')], app_users: [user('2002', 'full')] } }); install(db);
  await scanWatch(watch(1), Date.now() + 30_000);
  await scanWatch(watch(2, '2002'), Date.now() + 30_000);
  assert.deepEqual(db.tables.ads.filter((a) => a.token === 'target').map((a) => a.watch_id).sort(), [1, 2]);
  await scanWatch(watch(1), Date.now() + 30_000);
  await scanWatch(watch(2, '2002'), Date.now() + 30_000);
  assert.equal(db.tables.ads.filter((a) => a.token === 'target').length, 2);
});
test('اسکنر: ماشین‌های هم‌مالک (لیست اصلی) همچنان آگهی مشترک را یک‌بار نگه می‌دارند (رفتار قبلی)', async () => {
  const db = makeDb({ tables: { watches: [watch(1), watch(5)] } }); install(db);
  await scanWatch(watch(1), Date.now() + 30_000);
  await scanWatch(watch(5), Date.now() + 30_000);
  assert.equal(db.tables.ads.filter((a) => a.token === 'target').length, 1);
});
test('اسکنر: قبل از migration (کلید فقط token) با خطای upsert مرکب به upsert قدیمی برمی‌گردد', async () => {
  const db = makeDb({ tables: { watches: [watch(1)] }, failCompositeUpsert: true }); install(db);
  const r = await scanWatch(watch(1), Date.now() + 30_000);
  assert.equal(r.new, 1);
  assert.equal(db.tables.ads.filter((a) => a.token === 'target').length, 1);
  assert.deepEqual(db.log.filter((l) => l.op === 'upsert' && l.table === 'ads').map((l) => l.onConflict), ['token,watch_id', 'token']);
});
async function dealScan(w, extraTables) {
  const ads = mkPool(w.id);
  ads.push({ token: 'deal1', watch_id: w.id, excluded: false, title: 'فرصت', price: 860_000_000, km: 50000, year: 1399, condition: 'healthy', body_state: 'ok', chassis_state: 'ok', notified: false, is_deal: false, created_at: iso(-3600_000) });
  const db = makeDb({ tables: { watches: [w], ads, ...extraTables } });
  install(db);
  const r = await scanWatch(w, Date.now() + 30_000);
  return { r, db };
}
test('هشدار: ماشین لیست اصلی ⇒ به مالک و مشاهده‌کننده‌ها، نه به کاربر «کامل»', async () => {
  const { r } = await dealScan(watch(1), { app_users: [user('2001', 'viewer'), user('2002', 'full'), user('2005', 'viewer', { active: false })] });
  assert.equal(r.deals, 1);
  const to = sent.filter((m) => m.method === 'sendMessage').map((m) => String(m.chat_id)).sort();
  assert.deepEqual(to, ['1000', '2001']);
});
test('هشدار: ماشین کاربر «کامل» ⇒ فقط به chat خودش؛ کاربر منقضی ⇒ هیچ‌جا، و notified نمی‌شود', async () => {
  const a = await dealScan(watch(2, '2002'), { app_users: [user('2002', 'full'), user('2001', 'viewer')] });
  assert.equal(a.r.deals, 1);
  assert.deepEqual(sent.filter((m) => m.method === 'sendMessage').map((m) => String(m.chat_id)), ['2002']);
  assert.equal(a.db.tables.ads.find((x) => x.token === 'deal1').notified, true);
  const b = await dealScan(watch(3, '2005'), { app_users: [user('2005', 'full', { expires_at: iso(-DAY) })] });
  assert.equal(sent.filter((m) => m.method === 'sendMessage').length, 0);
  assert.equal(b.db.tables.ads.find((x) => x.token === 'deal1').notified, false);
});
test('runAll: ماشین کاربر منقضی/حذف‌شده/غیرفعال اسکن نمی‌شود؛ بقیه می‌شوند', async () => {
  const db = makeDb({ tables: { watches: [watch(1), watch(2, '2002'), watch(3, '2003'), watch(4, '2004'), watch(5, '2005')], app_users: [user('2002', 'full'), user('2003', 'full', { expires_at: iso(-DAY) }), user('2004', 'full', { active: false })] } });
  install(db);
  globalThis.fetch = async (url) => (String(url).includes('postlist') ? jsonResponse({ list_widgets: [] }) : jsonResponse({ ok: true }));
  const s = await runAll(60_000);
  assert.deepEqual(s.map((x) => x.watch).sort(), ['w1', 'w2']);
});

// ---------- API وب ----------
const req = (method, path, body, headers = { 'x-admin-key': 'pw-test' }) =>
  new Request(`http://x${path}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
test('API /api/users: بدون رمز ۴۰۱؛ رمز در URL ۴۰۰؛ افزودن/ویرایش/حذف با هدر', async () => {
  const db = makeDb(); install(db);
  assert.equal((await route.GET(req('GET', '/api/users', null, {}))).status, 401);
  assert.equal((await route.GET(req('GET', '/api/users?key=pw-test'))).status, 400);
  assert.equal((await route.GET(req('GET', '/api/users?password=x'))).status, 400);
  const add = await route.POST(req('POST', '/api/users', { chat_id: '۴۴۴۴۴۴', name: 'تست', role: 'full', days: '۱۰' }));
  assert.equal(add.status, 200);
  assert.equal(db.tables.app_users[0].chat_id, '444444');
  assert.equal((await route.POST(req('POST', '/api/users', { chat_id: 'x' }))).status, 400);
  assert.equal((await route.POST(req('POST', '/api/users', { chat_id: '1000' }))).status, 400);
  const list = await (await route.GET(req('GET', '/api/users'))).json();
  assert.equal(list.users.length, 1);
  assert.equal((await route.PATCH(req('PATCH', '/api/users', { chat_id: '444444', role: 'viewer', extendDays: 30 }))).status, 200);
  assert.equal(db.tables.app_users[0].role, 'viewer');
  assert.equal((await route.PATCH(req('PATCH', '/api/users', { chat_id: '999999', role: 'viewer' }))).status, 404);
  assert.equal((await route.DELETE(req('DELETE', '/api/users?chat_id=444444'))).status, 200);
  assert.equal(db.tables.app_users.length, 0);
  assert.equal((await route.DELETE(req('DELETE', '/api/users?chat_id=1000'))).status, 400);
});
