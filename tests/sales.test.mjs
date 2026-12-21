// فروش اشتراک در ربات: ثبت‌نام اولیه، ۱۰ نمونه، پرداخت کارت‌به‌کارت با تأیید مدیر، قفل‌بودن برای نخریده‌ها.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';

process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1000';
const U = await import('../lib/users.js');
const S = await import('../lib/sales.js');
const { handleUpdate, kbFor } = await import('../lib/bot.js');

const DAY = 86400_000;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
let sent;
function install(db) {
  globalThis.__FAKE_SUPABASE__ = db;
  sent = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('tapi.bale.ai')) { sent.push({ method: u.split('/').pop(), ...JSON.parse(init?.body || '{}') }); return jsonResponse({ ok: true, result: {} }); }
    throw new Error('unexpected fetch ' + u);
  };
}
const ad = (i, over = {}) => ({ token: `tok${i}`, watch_id: 1, title: `ماشین ${i}`, price: 800_000_000, median_price: 1_000_000_000, km: 50000, year: 1399, condition: 'healthy', is_deal: true, excluded: false, created_at: iso(-i * 60_000), ...over });
const baseDb = (extra = {}) => makeDb({ tables: {
  watches: [{ id: 1, label: 'اصلی', active: true, owner_chat_id: null }, { id: 2, label: 'خصوصی کاربر', active: true, owner_chat_id: '3001' }],
  ads: [...Array.from({ length: 12 }, (_, i) => ad(i)), ad(50, { watch_id: 2, token: 'private1' }), ad(51, { is_deal: false, token: 'notdeal' })],
  app_users: [], bot_state: [], ...extra } });
const text = (chat, t, extra = {}) => ({ message: { chat: { id: chat, type: 'private' }, text: t, from: { first_name: 'علی', username: 'ali' }, ...extra } });
const photo = (chat) => ({ message: { chat: { id: chat, type: 'private' }, from: { first_name: 'علی' }, photo: [{ file_id: 'small' }, { file_id: 'BIG' }] } });
const cb = (chat, data, mid = 7) => ({ callback_query: { id: 'q', data, message: { chat: { id: chat }, message_id: mid } } });
const msgsTo = (chat) => sent.filter((m) => m.method === 'sendMessage' && String(m.chat_id) === String(chat));
const allText = (chat) => msgsTo(chat).map((m) => m.text).join('\n---\n');
const CARD = '6037997212345678';
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; delete process.env.SALES_CARD_NUMBER; delete process.env.SALES_CARD_HOLDER; delete process.env.SALES_PRICE; delete process.env.SALES_SUPPORT; });
const withCard = () => { process.env.SALES_CARD_NUMBER = CARD; process.env.SALES_CARD_HOLDER = 'فراز کاویانی'; };

test('ورود اول: ثبت‌نام آزمایشی + دقیقاً ۱۰ نمونه (فقط لیست اصلی) + متن ترغیب + خبر به مدیر', async () => {
  const db = baseDb(); install(db);
  await handleUpdate(text(5001, '/start'));
  const row = db.tables.app_users.find((x) => x.chat_id === '5001');
  assert.equal(row.note, 'trial'); assert.equal(row.role, 'viewer'); assert.equal(row.expires_at, null);
  const t = allText(5001);
  const n = (t.match(/https:\/\/divar\.ir\/v\//g) || []).length;
  assert.equal(n, 10);
  assert.ok(!t.includes('private1') && !t.includes('notdeal'));
  assert.match(t, /اشتراک ماشین‌یاب/); assert.match(t, /۳۹۰٬۰۰۰ تومان/);
  assert.match(allText(1000), /کاربر جدید/);
});
test('نمونه ثابت می‌ماند: آگهی‌های تازه‌تر بعداً نمونه‌ی همان کاربر را عوض نمی‌کنند', async () => {
  const db = baseDb(); install(db);
  await handleUpdate(text(5001, '/start'));
  const first = new Set(allText(5001).match(/tok\d+/g));
  db.tables.ads.push(ad(99, { token: 'newest', created_at: iso(0) }));
  sent.length = 0;
  await handleUpdate(text(5001, '🎁 نمونه آگهی‌ها'));
  const again = allText(5001);
  assert.ok(!again.includes('newest'));
  assert.equal((again.match(/https:\/\/divar\.ir\/v\//g) || []).length, 10);
});
test('کاربر آزمایشی: منوی قفل، هشدار نمی‌گیرد، فرصت‌ها/ماشین‌ها/اسکن/کاربران رد می‌شوند', async () => {
  const db = baseDb(); install(db);
  await handleUpdate(text(5001, '/start'));
  assert.deepEqual(kbFor(await U.getUser('5001')).keyboard.flat().map((b) => b.text), ['💳 خرید اشتراک', '🎁 نمونه آگهی‌ها', 'ℹ️ راهنما']);
  assert.ok(!(await U.recipientsFor({ owner_chat_id: null })).includes('5001'));
  for (const t of ['🔥 فرصت‌های اخیر', '🔍 اسکن الان', '👥 کاربران', '/adduser 77 کامل']) {
    sent.length = 0;
    assert.notEqual(await handleUpdate(text(5001, t)), 'scan');
    assert.ok(!/divar\.ir\/v\/tok/.test(allText(5001)), t);
  }
});
test('خرید بدون تنظیم کارت: پیام «به‌زودی»؛ هیچ شماره‌ای ساخته نمی‌شود', async () => {
  install(baseDb());
  await handleUpdate(text(5001, '/start'));
  sent.length = 0;
  await handleUpdate(text(5001, '💳 خرید اشتراک'));
  assert.match(allText(5001), /به‌زودی/); assert.ok(!/\d{4}-\d{4}/.test(allText(5001)));
});
test('خرید با کارت: مبلغ و کارت و نام صاحب کارت نمایش داده می‌شود', async () => {
  withCard(); install(baseDb());
  await handleUpdate(text(5001, '/start')); sent.length = 0;
  await handleUpdate(text(5001, '💳 خرید اشتراک'));
  const t = allText(5001);
  assert.match(t, /6037-9972-1234-5678/); assert.match(t, /فراز کاویانی/); assert.match(t, /۳۹۰٬۰۰۰ تومان/);
});
test('فیش: عکس برای مدیر با دکمه‌ی تأیید/رد می‌رود؛ حداکثر ۵ فیش در ساعت', async () => {
  withCard(); install(baseDb());
  await handleUpdate(text(5001, '/start')); sent.length = 0;
  await handleUpdate(photo(5001));
  const p = sent.find((m) => m.method === 'sendPhoto');
  assert.equal(String(p.chat_id), '1000'); assert.equal(p.photo, 'BIG');
  assert.deepEqual(p.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['pay:ok:5001', 'pay:no:5001']);
  assert.match(allText(5001), /فیشت دریافت شد/);
  for (let i = 0; i < 6; i++) await handleUpdate(photo(5001));
  assert.equal(sent.filter((m) => m.method === 'sendPhoto').length, 5);
});
test('تأیید مدیر: ۳۰ روز اشتراک، خبر به کاربر + فرصت‌ها؛ دوبار فشردن تمدید مضاعف نمی‌دهد', async () => {
  withCard(); const db = baseDb(); install(db);
  await handleUpdate(text(5001, '/start')); await handleUpdate(photo(5001)); sent.length = 0;
  await handleUpdate(cb(1000, 'pay:ok:5001', 55));
  const r = db.tables.app_users.find((x) => x.chat_id === '5001');
  assert.equal(r.note, 'paid');
  assert.ok(Math.abs(Date.parse(r.expires_at) - (Date.now() + 30 * DAY)) < 60_000);
  assert.match(allText(5001), /اشتراکت فعال شد/); assert.match(allText(5001), /divar\.ir\/v\/tok/);
  const exp1 = r.expires_at;
  await handleUpdate(cb(1000, 'pay:ok:5001', 55));
  assert.equal(db.tables.app_users.find((x) => x.chat_id === '5001').expires_at, exp1);
  assert.ok((await U.recipientsFor({ owner_chat_id: null })).includes('5001'));
  assert.deepEqual(kbFor(await U.getUser('5001')).keyboard.flat().map((b) => b.text), ['📋 ماشین‌های من', '🔥 فرصت‌های اخیر']);
});
test('امنیت: غیرمدیر نمی‌تواند pay:ok جعلی بزند (نه خودش، نه دیگری)', async () => {
  withCard(); const db = baseDb(); install(db);
  await handleUpdate(text(5001, '/start')); await handleUpdate(text(5002, '/start')); sent.length = 0;
  await handleUpdate(cb(5001, 'pay:ok:5001', 1)); await handleUpdate(cb(5001, 'pay:ok:5002', 2));
  assert.equal(db.tables.app_users.filter((x) => x.note === 'paid').length, 0);
});
test('رد مدیر: کاربر آزمایشی می‌ماند و پیام رد می‌گیرد', async () => {
  withCard(); const db = baseDb(); install(db);
  await handleUpdate(text(5001, '/start')); sent.length = 0;
  await handleUpdate(cb(1000, 'pay:no:5001', 9));
  assert.equal(db.tables.app_users.find((x) => x.chat_id === '5001').note, 'trial');
  assert.match(allText(5001), /تأیید نشد/);
});
test('تمدید: کاربر پولی از انقضای فعلی ادامه می‌دهد؛ منقضی از الان', async () => {
  const db = baseDb({ app_users: [{ chat_id: '6001', name: 'a', role: 'viewer', active: true, note: 'paid', expires_at: iso(5 * DAY) }, { chat_id: '6002', name: 'b', role: 'viewer', active: true, note: 'paid', expires_at: iso(-3 * DAY) }] }); install(db);
  const a = await S.approvePayment('6001'), b = await S.approvePayment('6002');
  assert.ok(Math.abs(Date.parse(a.expires_at) - (Date.now() + 35 * DAY)) < 60_000);
  assert.ok(Math.abs(Date.parse(b.expires_at) - (Date.now() + 30 * DAY)) < 60_000);
});
test('اشتراک منقضی: پیام تمدید + منوی «تمدید»؛ فرصت‌ها نمایش داده نمی‌شود', async () => {
  withCard(); const db = baseDb({ app_users: [{ chat_id: '6002', name: 'b', role: 'viewer', active: true, note: 'paid', expires_at: iso(-DAY) }] }); install(db);
  await handleUpdate(text(6002, '/start'));
  assert.match(allText(6002), /تمام شده/); assert.ok(!/divar\.ir\/v\//.test(allText(6002)));
  assert.ok(sent.at(-1).reply_markup.keyboard.flat().some((b) => b.text === '💳 تمدید اشتراک'));
});
test('کاربر دستیِ مدیر (note خالی) عضو کامل است؛ /adduser روی کاربر آزمایشی او را عضو می‌کند', async () => {
  const db = baseDb({ app_users: [{ chat_id: '6003', name: 'c', role: 'viewer', active: true, note: null, expires_at: iso(10 * DAY) }] }); install(db);
  await handleUpdate(text(5001, '/start'));
  assert.equal(S.isLocked(await U.getUser('6003')), false);
  assert.equal(S.isLocked(await U.getUser('5001')), true);
  await handleUpdate(text(1000, '/adduser 5001 مشاهده 30'));
  assert.equal(S.isLocked(await U.getUser('5001')), false);
});
test('کاربر غیرفعال‌شده توسط مدیر دوباره ثبت‌نام نمی‌شود؛ گروه نادیده گرفته می‌شود', async () => {
  const db = baseDb({ app_users: [{ chat_id: '6004', name: 'd', role: 'viewer', active: false, note: 'trial', expires_at: null }] }); install(db);
  await handleUpdate(text(6004, '/start'));
  assert.match(allText(6004), /غیرفعال/); assert.ok(!/divar\.ir\/v\//.test(allText(6004)));
  await handleUpdate({ message: { chat: { id: -777, type: 'group' }, text: '/start' } });
  assert.equal(db.tables.app_users.some((x) => x.chat_id === '-777'), false);
});
test('صفحه‌ی عمومی سایت دیگر فهرست فرصت/لینک آگهی را نشان نمی‌دهد', () => {
  const src = fs.readFileSync(new URL('../app/page.js', import.meta.url), 'utf8');
  assert.ok(!/postUrl|is_deal|median_price/.test(src));
});
