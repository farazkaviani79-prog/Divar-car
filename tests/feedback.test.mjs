// بازخورد 👍/👎 مشتری: مشتری فقط رأی می‌دهد، فقط ادمین می‌بیند؛ بدون جدول یا با کلید خاموش هیچ‌چیز عوض نمی‌شود.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';

process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1000';
process.env.ADMIN_PASSWORD = 'adm-pass-test';
const F = await import('../lib/feedback.js');
const { handleUpdate } = await import('../lib/bot.js');
const { GET } = await import('../app/api/feedback/route.js');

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
const mk = (extra = {}, opts = {}) => makeDb({ ...opts, tables: {
  ads: [{ token: 'tokA', watch_id: 4, title: 'پژو ۲۰۶', price: 800_000_000, median_price: 1_000_000_000, deal_reason: 'x', body_state: 'ok', created_at: iso(-1000) }],
  app_users: [{ chat_id: '2001', name: 'مشتری', role: 'viewer', active: true, expires_at: iso(86400_000 * 20), note: 'paid' },
              { chat_id: '2002', name: 'آزمایشی', role: 'viewer', active: true, expires_at: null, note: 'trial' }],
  ad_feedback: [], bot_state: [], ...extra } });
const cb = (chat, data, mid = 7) => ({ callback_query: { id: 'q', data, message: { chat: { id: chat }, message_id: mid } } });
const edits = () => sent.filter((m) => m.method === 'editMessageReplyMarkup');
const msgs = () => sent.filter((m) => m.method === 'sendMessage');
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; delete process.env.FEEDBACK_BUTTONS; });

test('کلید خاموش (پیش‌فرض) ⇒ هشدار بدون دکمه، دقیقاً مثل قبل', () => {
  assert.deepEqual(F.feedbackExtra('tokA', 4), {});
});
test('کلید روشن ⇒ دو دکمه با callback_data کوتاه (زیر ۶۴ بایت)', () => {
  process.env.FEEDBACK_BUTTONS = 'on';
  const e = F.feedbackExtra('tokA', 4);
  const row = e.reply_markup.inline_keyboard[0];
  assert.equal(row.length, 2);
  for (const b of row) assert.ok(Buffer.byteLength(b.callback_data) < 64);
  assert.deepEqual(F.feedbackExtra('bad token!', 4), {});
});
test('👍 ثبت می‌شود، دکمه‌ها به «ممنون» تبدیل می‌شود، و به هیچ‌کس پیامی نمی‌رود', async () => {
  const db = mk(); install(db);
  await handleUpdate(cb(2001, 'fb:y:tokA:4'));
  const rows = db.tables.ad_feedback;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].vote, 1);
  assert.equal(rows[0].chat_id, '2001');
  assert.equal(rows[0].price, 800_000_000);
  assert.equal(edits().length, 1);
  assert.equal(msgs().length, 0);
});
test('👎 ⇒ دکمه‌های علت؛ انتخاب علت ذخیره می‌شود؛ تغییر رأی همان ردیف را به‌روز می‌کند', async () => {
  const db = mk(); install(db);
  await handleUpdate(cb(2001, 'fb:n:tokA:4'));
  assert.equal(db.tables.ad_feedback[0].vote, -1);
  assert.ok(edits()[0].reply_markup.inline_keyboard.length >= 4);
  await handleUpdate(cb(2001, 'fb:r:a:tokA:4'));
  assert.equal(db.tables.ad_feedback[0].reason, 'a');
  await handleUpdate(cb(2001, 'fb:y:tokA:4'));
  assert.equal(db.tables.ad_feedback.length, 1);
  assert.equal(db.tables.ad_feedback[0].vote, 1);
  assert.equal(db.tables.ad_feedback[0].reason, null);
});
test('جدول ساخته نشده ⇒ بی‌صدا؛ نه خطا، نه پیام، نه تغییر دکمه', async () => {
  const db = mk({}, { rejectColumns: ['vote'] }); install(db);
  await handleUpdate(cb(2001, 'fb:y:tokA:4'));
  assert.equal(edits().length, 0);
  assert.equal(msgs().length, 0);
});
test('داده‌ی جعلی/نامعتبر و کاربر ناشناس نادیده گرفته می‌شود', async () => {
  const db = mk(); install(db);
  for (const d of ['fb:y:../x:4', 'fb:y:tokA:abc', 'fb:r:zz:tokA:4', 'fb:q', 'fb:y:tokA']) await handleUpdate(cb(2001, d));
  await handleUpdate(cb(9999, 'fb:y:tokA:4'));
  assert.equal(db.tables.ad_feedback.length, 0);
});
test('خلاصه‌ی ادمین: شمارش، علت‌ها و تفکیک مدل', async () => {
  const db = mk(); install(db);
  await handleUpdate(cb(2001, 'fb:y:tokA:4'));
  db.tables.ads.push({ token: 'tokB', watch_id: 4, title: 'ب', price: 1, created_at: iso(-10) });
  await handleUpdate(cb(2001, 'fb:n:tokB:4'));
  await handleUpdate(cb(2001, 'fb:r:p:tokB:4'));
  const s = await F.feedbackSummary(30);
  assert.equal(s.total, 2); assert.equal(s.up, 1); assert.equal(s.down, 1); assert.equal(s.accuracy, 50);
  assert.equal(s.byReason[0].label, 'قیمت اشتباه بود');
  assert.equal(s.byWatch[0].watch_id, 4);
  assert.equal(s.recentDown[0].token, 'tokB');
});
test('مسیر /api/feedback: بدون رمز ۴۰۱، رمز در URL رد، با هدر ادمین ۲۰۰؛ مشتری هیچ راهی به آمار ندارد', async () => {
  const db = mk(); install(db);
  const r = (p, h = {}) => GET(new Request(`https://app.test${p}`, { headers: h }));
  assert.equal((await r('/api/feedback')).status, 401);
  assert.equal((await r('/api/feedback?key=adm-pass-test')).status, 401);
  assert.equal((await r('/api/feedback?key=adm-pass-test', { 'x-admin-key': 'adm-pass-test' })).status, 400);
  assert.equal((await r('/api/feedback', { 'x-admin-key': 'adm-pass-test' })).status, 200);
  // ربات هیچ فرمانی برای نمایش آمار به مشتری ندارد
  await handleUpdate({ message: { chat: { id: 2001, type: 'private' }, text: '/feedback', from: { first_name: 'x' } } });
  assert.ok(!msgs().some((m) => /👍|بازخورد/.test(m.text || '') && String(m.chat_id) === '2001' && /رضایت/.test(m.text)));
});
test('هر دو مسیر هشدار (V2 و قدیمی) دکمه‌ها را به پیام می‌چسبانند', async () => {
  const fs = await import('node:fs');
  for (const f of ['lib/scanner_v2.js', 'lib/scanner.js']) assert.match(fs.readFileSync(f, 'utf8'), /feedbackExtra\(row\.token, w\.id\)/);
});
