// بازخوانی آگهی قبل از هشدار (قیمت/وضعیت تازه، حذف‌شده، تبلیغاتی، خطای موقت) و حذف آگهی تبلیغاتی هنگام ثبت.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';

process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1';
const { scanWatch } = await import('../lib/scanner.js');
const { verifyEnabled } = await import('../lib/scanner_v2.js');

const DAY = 86400_000;
const iso = (ms) => new Date(Date.now() - ms).toISOString();
const W = { id: 1, label: 'تست', query: 'پژو', city_id: '1', discount_pct: 10, max_price: null, condition_mode: 'strict', year_min: null, year_max: null, km_max: null, created_at: iso(20 * DAY) };
function market(n) {
  const rows = Array.from({ length: n }, (_, i) => ({ token: `old${i}`, watch_id: 1, excluded: false, title: 'x', price: 1_000_000_000 + (i % 20) * 1_000_000, km: 50000, year: 1399, condition: 'healthy', notified: true, is_deal: false, created_at: iso(10 * DAY + i * 1000) }));
  rows.push({ token: 'target', watch_id: 1, excluded: false, title: 'y', price: 880_000_000, km: 50000, year: 1399, condition: 'healthy', notified: false, is_deal: false, created_at: iso(3600_000) });
  return rows;
}
let alerts, postCalls, post;
const okPost = (over = {}) => ({ price: '880,000,000 تومان', body: 'سالم و بی‌خط و خش', chassis: 'سالم و پلمپ', text: '', ...over });
function install(db, behaviour) {
  globalThis.__FAKE_SUPABASE__ = db;
  alerts = []; postCalls = 0; post = behaviour;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('api.divar.ir/v8/postlist')) return jsonResponse({ list_widgets: [{ title: 'y', action: { payload: { token: 'target' } }, middle_description_text: '۸۸۰ میلیون تومان' }, ...(post.newAds || [])] });
    if (u.includes('/v8/posts-v2/web/')) {
      postCalls++;
      const p = typeof post === 'function' ? post(u) : post;
      if (p.status) return { ok: false, status: p.status, json: async () => ({}) };
      return jsonResponse({ sections: [{ widgets: [{ data: { title: 'قیمت', value: p.price } }, { data: { title: 'بدنه', value: p.body } }, { data: { title: 'شاسی', value: p.chassis } }, { data: { text: p.text } }] }] });
    }
    if (u.includes('tapi.bale.ai')) { const b = JSON.parse(init?.body || '{}'); if (String(b.text).includes('divar.ir/v/target')) alerts.push(b); return jsonResponse({ ok: true, result: {} }); }
    throw new Error('unexpected fetch ' + u);
  };
}
const row = (db, t = 'target') => db.tables.ads.find((a) => a.token === t);
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; delete process.env.PRICING_ENGINE; delete process.env.VERIFY_BEFORE_ALERT; });

test('پایه: داده‌ی تازه با ذخیره‌شده یکی است ⇒ هشدار می‌رود و notified می‌شود (یک بازخوانی)', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, okPost());
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 1); assert.equal(row(db).notified, true); assert.equal(row(db).is_deal, true); assert.equal(postCalls, 1);
});
test('قیمت در آگهی بالا رفته (۸۸۰ ⇒ ۱٬۰۰۰ میلیون) ⇒ هشدار نمی‌رود، قیمت تازه ذخیره می‌شود؛ اسکن بعد با قیمت تازه فرصت نیست', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, okPost({ price: '1,000,000,000 تومان' }));
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 0); assert.equal(row(db).price, 1_000_000_000); assert.equal(row(db).is_deal, false); assert.equal(row(db).notified, false);
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 0); assert.equal(row(db).is_deal, false);
});
test('قیمت کمی عوض شده (زیر ۱٪) ⇒ تغییر حساب نمی‌شود و هشدار می‌رود', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, okPost({ price: '883,000,000 تومان' }));
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 1);
});
test('وضعیت بدنه عوض شده (فروشنده «رنگ‌شدگی» نوشته) ⇒ بدون هشدار، وضعیت تازه ذخیره', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, okPost({ body: 'رنگ‌شدگی در ۳ ناحیه' }));
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 0); assert.notEqual(row(db).condition, 'healthy'); assert.equal(row(db).notified, false);
});
test('آگهی در دیوار حذف شده (404) ⇒ بدون هشدار، دیگر بررسی نمی‌شود، دلیل ثبت می‌شود', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, { status: 404 });
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 0); assert.equal(row(db).notified, true); assert.equal(row(db).is_deal, false); assert.match(row(db).deal_reason, /حذف/);
  const calls = postCalls; await scanWatch(W, Date.now() + 30_000); assert.equal(postCalls, calls);
});
test('خطای موقت دیوار (۵۰۰) ⇒ بدون هشدار و بدون هیچ تغییری؛ اسکن بعد دوباره تلاش می‌شود', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, { status: 500 });
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 0); assert.equal(row(db).notified, false); assert.equal(row(db).price, 880_000_000);
  post = okPost(); await scanWatch(W, Date.now() + 30_000); assert.equal(alerts.length, 1);
});
test('آگهی تبلیغاتی/نمایندگی ⇒ هشدار نمی‌رود و از استخر کنار گذاشته می‌شود', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, okPost({ text: 'این آگهی نمایندگی فروش خودرو است و جهت معرفی ثبت شده' }));
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 0); assert.equal(row(db).excluded, true); assert.equal(row(db).notified, true);
});
test('«سرویس نمایندگی» و «گارانتی نمایندگی» در آگهی عادی تبلیغاتی نیست', async () => {
  const db = makeDb({ tables: { ads: market(60) } }); install(db, okPost({ text: 'تمام سرویس‌ها در نمایندگی انجام شده، گارانتی نمایندگی دارد' }));
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(alerts.length, 1); assert.equal(row(db).excluded, false);
});
test('VERIFY_BEFORE_ALERT=off ⇒ بدون بازخوانی (رفتار قبلی) و هشدار می‌رود', async () => {
  process.env.VERIFY_BEFORE_ALERT = 'off';
  assert.equal(verifyEnabled(), false);
  const db = makeDb({ tables: { ads: market(60) } }); install(db, { status: 500 });
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(postCalls, 0); assert.equal(alerts.length, 1);
});
test('آگهی جدید تبلیغاتی هنگام ثبت excluded می‌شود؛ آگهی عادی نه', async () => {
  const db = makeDb({ tables: { ads: market(60) } });
  install(db, (u) => okPost({ text: 'جهت معرفی نمایندگی فروش' }));
  post.newAds = undefined;
  const promoSearch = [{ title: 'جدید', action: { payload: { token: 'promoNew' } }, middle_description_text: '۹۰۰ میلیون تومان' }];
  const f = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).includes('api.divar.ir/v8/postlist') ? jsonResponse({ list_widgets: promoSearch }) : f(url, init);
  await scanWatch(W, Date.now() + 30_000);
  assert.equal(row(db, 'promoNew').excluded, true);
});
