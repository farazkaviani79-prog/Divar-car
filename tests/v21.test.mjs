// تست‌های V2.1: تاریخ واقعی آگهی، انتخاب موتور (پیش‌فرض V2)، ذخیره‌ی published_at قبل/بعد از migration،
// بازگشت امن به V2، و رفتار خودِ ماژول pricing_v21 (پورت تست‌های نمونه‌ی اولیه). هیچ شبکه/دیتابیس واقعی لمس نمی‌شود.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';
import * as P2 from '../lib/pricing.js';
import * as V from '../lib/pricing_v21.js';
import { SC, gen, DAY, T0, W as SW, CUR } from './helpers/v21sim.mjs';
import { extractAdDates, parseJalaliDateTime, jalaliToGregorian } from '../lib/divarDates.js';

process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1';
const { scanWatch, pricingEngine, _resetDateColsFlag } = await import('../lib/scanner.js');

// ───────── تاریخ واقعی دیوار (نمونه‌های واقعی پاسخ API، آذر ۱۴۰۵) ─────────
const REAL = 'انتشار آگهی: ۱۹ آذر ۱۴۰۵، ۱۷:۰۵\nآخرین به‌روز‌رسانی: ۱۹ آذر ۱۴۰۵، ۲۱:۳۷';
const NOWD = Date.parse('2026-12-21T12:00:00Z');

test('تاریخ: نمونه‌ی واقعی ⇒ انتشار ۱۷:۰۵ تهران = ۱۳:۳۵ UTC؛ به‌روزرسانی جدا', () => {
  const d = extractAdDates([REAL], NOWD);
  assert.equal(d.publishedAt, '2026-12-10T13:35:00.000Z');
  assert.equal(d.editedAt, '2026-12-10T18:07:00.000Z');
  assert.equal(d.ladderAt, null);
});
test('تاریخ: نردبان هم خوانده می‌شود و جای انتشار را نمی‌گیرد', () => {
  const d = extractAdDates([REAL + '\nآخرین نردبان: ۲۶ آذر ۱۴۰۵، ۱۷:۱۸'], NOWD);
  assert.equal(d.ladderAt, '2026-12-17T13:48:00.000Z');
  assert.equal(d.publishedAt, '2026-12-10T13:35:00.000Z');
});
test('تاریخ: برچسب با/بدون نیم‌فاصله و ی/ک عربی، ارقام عربی و لاتین', () => {
  for (const t of ['انتشار آگهي: ١٩ آذر ١٤٠٥، ١٧:٠٥', 'انتشار آگهی: 19 آذر 1405، 17:05', 'انتشارآگهی :۱۹ آذر ۱۴۰۵،۱۷:۰۵', 'آخرین بهروزرسانی: ۱۹ آذر ۱۴۰۵، ۲۱:۳۷\nانتشار آگهی: ۱۹ آذر ۱۴۰۵، ۱۷:۰۵'])
    assert.equal(extractAdDates([t], NOWD).publishedAt, '2026-12-10T13:35:00.000Z', t);
});
test('تاریخ: خط ناقص (دقیقه بریده‌شده)، نبود برچسب، ماه نامعتبر ⇒ null بدون حدس', () => {
  assert.equal(extractAdDates(['آخرین به‌روز‌رسانی: ۲۷ آذر ۱۴۰۵، ۱۵'], NOWD).editedAt, null);
  assert.deepEqual(extractAdDates(['هفته پیش در تهران'], NOWD), { publishedAt: null, editedAt: null, ladderAt: null });
  assert.equal(parseJalaliDateTime('۱۹ فلان ۱۴۰۵، ۱۷:۰۵'), null);
  assert.equal(parseJalaliDateTime('۳۲ آذر ۱۴۰۵، ۱۷:۰۵'), null);
  assert.equal(parseJalaliDateTime('۳۰ اسفند ۱۴۰۵، ۱۷:۰۵'), null); // ۱۴۰۵ کبیسه نیست ولی اسفند حداکثر ۲۹ در این اعتبارسنجی
  assert.equal(parseJalaliDateTime('۱۹ آذر ۱۴۰۵، ۲۵:۰۵'), null);
  assert.deepEqual(extractAdDates([], NOWD), { publishedAt: null, editedAt: null, ladderAt: null });
  assert.doesNotThrow(() => extractAdDates([null, undefined, 5, {}], NOWD));
});
test('تاریخ: آینده یا خیلی قدیمی نامعتبر؛ به‌روزرسانیِ قبل از انتشار کنار گذاشته می‌شود (انتشار دست‌نخورده)', () => {
  assert.equal(extractAdDates(['انتشار آگهی: ۱۹ دی ۱۴۰۵، ۱۷:۰۵'], NOWD).publishedAt, null);
  assert.equal(extractAdDates(['انتشار آگهی: ۱۹ آذر ۱۳۹۰، ۱۷:۰۵'], NOWD).publishedAt, null);
  const d = extractAdDates(['انتشار آگهی: ۱۹ آذر ۱۴۰۵، ۱۷:۰۵\nآخرین به‌روز‌رسانی: ۱۸ آذر ۱۴۰۵، ۱۷:۰۵'], NOWD);
  assert.equal(d.editedAt, null);
  assert.equal(d.publishedAt, '2026-12-10T13:35:00.000Z');
});
test('تبدیل جلالی→میلادی: نقاط شناخته‌شده', () => {
  assert.deepEqual(jalaliToGregorian(1405, 1, 1), [2026, 3, 21]);
  assert.deepEqual(jalaliToGregorian(1405, 9, 19), [2026, 12, 10]);
  assert.deepEqual(jalaliToGregorian(1403, 12, 30), [2025, 3, 20]); // ۱۴۰۳ کبیسه
  assert.deepEqual(jalaliToGregorian(1404, 1, 1), [2025, 3, 21]);
});

// ───────── انتخاب موتور ─────────
test('pricingEngine: پیش‌فرض و مقدار نامعتبر ⇒ v2؛ v21/v2.1 فقط صریح؛ v1 دست‌نخورده', () => {
  for (const v of [undefined, '', 'v2', 'garbage', 'v22', 'v 21', 'V2.10']) assert.equal(pricingEngine({ PRICING_ENGINE: v }), 'v2', String(v));
  assert.equal(pricingEngine({}), 'v2');
  assert.equal(pricingEngine({ PRICING_ENGINE: 'v21' }), 'v21');
  assert.equal(pricingEngine({ PRICING_ENGINE: ' V2.1 ' }), 'v21');
  assert.equal(pricingEngine({ PRICING_ENGINE: 'v1' }), 'v1');
});
test('lib/pricing.js (V2) بایت‌به‌بایت دست‌نخورده است', () => {
  const h = crypto.createHash('sha256').update(fs.readFileSync(new URL('../lib/pricing.js', import.meta.url))).digest('hex');
  assert.equal(h, 'f15e4f62c29ce2c0ea470fcee6b299cf1fa4aea3eac51c30598a9f0095b2384d');
});

// ───────── اسکنر: ذخیره‌ی تاریخ و بازگشت امن ─────────
const W = { id: 1, label: 'تست', query: 'پژو', city_id: '1', discount_pct: 10, max_price: null, condition_mode: 'strict', year_min: null, year_max: null, km_max: null, created_at: new Date(Date.now() - 20 * DAY).toISOString() };
const iso = (ms) => new Date(Date.now() - ms).toISOString();
const jal = (ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'Asia/Tehran', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(Date.now() - ms)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year}، ${p.hour}:${p.minute}`;
};
function market(n) {
  const rows = Array.from({ length: n }, (_, i) => ({
    token: `old${i}`, watch_id: 1, excluded: false, title: 'x', price: 1_000_000_000 + (i % 20) * 1_000_000, km: 50000, year: 1399,
    condition: 'healthy', notified: true, is_deal: false, created_at: iso(10 * DAY + i * 1000),
  }));
  rows.push({ token: 'target', watch_id: 1, excluded: false, title: 'y', price: 700_000_000, km: 50000, year: 1399, condition: 'healthy', notified: false, is_deal: false, created_at: iso(3600_000) });
  return rows;
}
let calls;
function install(db, { postText } = {}) {
  globalThis.__FAKE_SUPABASE__ = db;
  calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const u = String(url);
    if (u.includes('api.divar.ir/v8/postlist')) return jsonResponse({ list_widgets: [{ title: 'y', action: { payload: { token: 'target' } }, middle_description_text: '۷۰۰ میلیون تومان' }, { title: 'z', action: { payload: { token: 'fresh1' } }, middle_description_text: '۹۰۰ میلیون تومان' }] });
    if (u.includes('/v8/posts-v2/web/')) return jsonResponse({ sections: [{ widgets: [{ data: { title: 'قیمت', value: '900,000,000 تومان' } }, { data: { text: postText ?? `انتشار آگهی: ${jal(2 * 3600_000)}\nآخرین به‌روز‌رسانی: ${jal(3600_000)}` } }] }] });
    if (u.includes('tapi.bale.ai')) return jsonResponse({ ok: true, result: {} });
    throw new Error('unexpected fetch ' + u);
  };
}
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; delete process.env.PRICING_ENGINE; _resetDateColsFlag(); });

test('اسکنر: آگهی جدید با published_at/edited_at ذخیره می‌شود و created_at دست‌نخورده (مستقل) است', async () => {
  const db = makeDb({ tables: { ads: market(60) } });
  install(db);
  await scanWatch(W, Date.now() + 30_000);
  const row = db.tables.ads.find((a) => a.token === 'fresh1');
  assert.ok(row, 'ردیف جدید ذخیره شد');
  assert.ok(Math.abs(Date.parse(row.published_at) - (Date.now() - 2 * 3600_000)) < 2 * 60_000, row.published_at);
  assert.ok(Math.abs(Date.parse(row.edited_at) - (Date.now() - 3600_000)) < 2 * 60_000);
  assert.equal(row.ladder_at, null);
  assert.equal('created_at' in row, false, 'created_at را اسکنر نمی‌نویسد (پیش‌فرض دیتابیس = اولین دیده‌شدن)');
});
test('اسکنر: تاریخ ناخوانا ⇒ published_at=null و اسکن ادامه می‌یابد', async () => {
  const db = makeDb({ tables: { ads: market(60) } });
  install(db, { postText: 'هفته پیش در تهران' });
  await scanWatch(W, Date.now() + 30_000);
  const row = db.tables.ads.find((a) => a.token === 'fresh1');
  assert.equal(row.published_at, null);
  assert.equal(row.edited_at, null);
});
test('اسکنر: قبل از migration (ستون‌ها نیست) ⇒ نوشتن بدون ستون‌های تاریخ تکرار می‌شود؛ اسکن سالم و فقط یک‌بار خطا', async () => {
  const db = makeDb({ tables: { ads: market(60) }, rejectColumns: ['published_at', 'edited_at', 'ladder_at'] });
  install(db);
  const r = await scanWatch(W, Date.now() + 30_000);
  assert.equal(r.error, undefined);
  const row = db.tables.ads.find((a) => a.token === 'fresh1');
  assert.ok(row, 'ردیف بدون ستون‌های تاریخ ذخیره شد');
  assert.equal('published_at' in row, false);
  assert.equal(db.log.filter((x) => x.op === 'upsert-rejected').length, 1);
  await scanWatch(W, Date.now() + 30_000); // اسکن دوم: دیگر تلاشِ بیهوده نمی‌کند
  assert.equal(db.log.filter((x) => x.op === 'upsert-rejected').length, 1);
});
test('اسکنر V2 (پیش‌فرض): published_at را از دیتابیس نمی‌خواند (مسیر خواندن بدون تغییر)', async () => {
  const db = makeDb({ tables: { ads: market(60) }, rejectColumns: ['published_at'] });
  install(db);
  const r = await scanWatch(W, Date.now() + 30_000);
  assert.equal(r.engine, 'v2');
  assert.equal(r.error, undefined);
});
test('اسکنر v21 قبل از migration: خواندن بدون ستون، موتور V2.1 با created_at، بدون خطا', async () => {
  process.env.PRICING_ENGINE = 'v21';
  const db = makeDb({ tables: { ads: market(60) }, rejectColumns: ['published_at', 'edited_at', 'ladder_at'] });
  install(db);
  const r = await scanWatch(W, Date.now() + 30_000);
  assert.equal(r.engine, 'v21');
  assert.equal(r.error, undefined);
  assert.equal(r.pool.complete, true);
});
test('اسکنر v21 بعد از migration: published_at واقعی در استخر خوانده می‌شود', async () => {
  process.env.PRICING_ENGINE = 'v21';
  const rows = market(60);
  const db = makeDb({ tables: { ads: rows } });
  install(db);
  const r = await scanWatch(W, Date.now() + 30_000);
  assert.equal(r.engine, 'v21');
  assert.ok(db.log.some((x) => x.op === 'select'));
});
test('بازگشت امن: خطای تحلیلِ V2.1 ⇒ همان اسکن با V2 کامل می‌شود (engine=v2-fallback)', async () => {
  process.env.PRICING_ENGINE = 'v21';
  const orig = V.analyzeWatch;
  // ماژول ESM را نمی‌شود patch کرد؛ به‌جای آن ورودی را خراب می‌کنیم که فقط V2.1 را بشکند: CFG.TREND_MIN_N نامعتبر
  const saved = V.CFG.TREND_MIN_N;
  Object.defineProperty(V.CFG, 'TREND_MIN_N', { get() { throw new Error('boom-v21'); }, configurable: true });
  try {
    const db = makeDb({ tables: { ads: market(60) } });
    install(db);
    const r = await scanWatch(W, Date.now() + 30_000);
    assert.equal(r.engine, 'v2-fallback');
    assert.equal(r.error, undefined);
    assert.ok(db.log.some((x) => x.op === 'update' && x.payload && 'sample_count' in x.payload), 'V2 قیمت‌گذاری کرد');
  } finally {
    Object.defineProperty(V.CFG, 'TREND_MIN_N', { value: saved, writable: true, configurable: true, enumerable: true });
  }
  assert.equal(V.analyzeWatch, orig);
});

// ───────── خودِ ماژول V2.1 ─────────
const base = { ...V.CFG };
const reset = (o = {}) => Object.assign(V.CFG, base, o);
const NOW = (t) => new Date(T0 + t * DAY);
const run = (ads, t, extra = {}) => V.analyzeWatch(ads, SW, { cur: CUR, now: NOW(t), watchCreatedAt: SW.created_at, ...extra });
const mk = (sc, seed = 3, perDay = 10, t = 29.5, o = {}) => gen(seed, SC[sc], { perDay, ...o }).filter((a) => a._day < t);
const vol = (A) => [...A.byToken.values()].filter((x) => x.status === 'volatile');

test('V2.1: با وزن زمانی و روند خاموش، خروجی دقیقاً برابر V2', () => {
  reset({ TIME_WEIGHT: false, HOLD_DOWN: false, SHORT_ENABLED: false });
  const ads = mk('stable').slice(0, 160);
  const a = P2.analyzeWatch(ads, SW, { cur: CUR }), b = run(ads, 29.5);
  for (const x of ads) { const p = a.byToken.get(x.token), q = b.byToken.get(x.token); assert.equal(q.status, p.status); assert.equal(q.ref, p.ref); }
});
test('V2.1: تاریخ ناخوانا ⇒ وزن ۱ ⇒ رفتار V2', () => {
  reset({ HOLD_DOWN: false });
  const ads = mk('stable').slice(0, 160).map((a, i) => ({ ...a, created_at: String(i).padStart(6, '0') }));
  const a = P2.analyzeWatch(ads, SW, { cur: CUR }), b = V.analyzeWatch(ads, SW, { cur: CUR });
  for (const x of ads) { assert.equal(b.byToken.get(x.token).status, a.byToken.get(x.token).status); assert.equal(b.byToken.get(x.token).ref, a.byToken.get(x.token).ref); }
});
test('V2.1: نیمه‌عمر ۷ روز، کف ۰٫۱؛ و published_at بر created_at مقدم است', () => {
  reset();
  const now = NOW(30);
  const mkAd = (d, i, extra = {}) => ({ token: 't' + i, title: 'کوییک', price: 1e9, km: 50000, year: 1400, condition: 'healthy', created_at: new Date(now - d * DAY).toISOString(), ...extra });
  const ads = [0, 7, 14, 60].map((d, i) => mkAd(d, i));
  const { list } = V.preparePool(ads, {}, { cur: CUR, now, watchCreatedAt: new Date(now - 90 * DAY).toISOString() });
  const tw = Object.fromEntries(list.map((x) => [x.token, x.tw]));
  assert.ok(Math.abs(tw.t0 - 1) < 1e-9); assert.ok(Math.abs(tw.t1 - 0.5) < 1e-9); assert.ok(Math.abs(tw.t2 - 0.25) < 1e-9); assert.equal(tw.t3, 0.1);
  // اولین‌بار دیده‌شده امروز، اما واقعاً ۷ روز پیش منتشر شده ⇒ سن ۷ روز (نه ۰)
  const p = V.preparePool([mkAd(0, 9, { published_at: new Date(now - 7 * DAY).toISOString() })], {}, { cur: CUR, now, watchCreatedAt: new Date(now - 90 * DAY).toISOString() }).list[0];
  assert.ok(Math.abs(p.age - 7) < 1e-9); assert.ok(Math.abs(p.tw - 0.5) < 1e-9); assert.equal(p.backfill, false);
});
test('V2.1: آگهی‌های دور اولِ بدون published_at ⇒ backfill (سن فرضی ۱۴)؛ با published_at واقعی نه', () => {
  reset();
  const now = NOW(30), t0 = now - 3 * DAY;
  const ads = [{ token: 'a', created_at: new Date(t0 + 60000).toISOString() }, { token: 'b', created_at: new Date(t0 + 2 * 3600e3).toISOString() }, { token: 'c', created_at: new Date(t0 + 60000).toISOString(), published_at: new Date(t0 - 5 * DAY).toISOString() }]
    .map((x) => ({ ...x, title: 'کوییک', price: 1e9, km: 50000, year: 1400, condition: 'healthy' }));
  const { list } = V.preparePool(ads, {}, { cur: CUR, now, watchCreatedAt: new Date(t0).toISOString() });
  const g = (t) => list.find((x) => x.token === t);
  assert.equal(g('a').backfill, true); assert.equal(g('a').age, 14); assert.ok(Math.abs(g('a').tw - 0.25) < 1e-9);
  assert.equal(g('b').backfill, false);
  assert.equal(g('c').backfill, false); assert.ok(Math.abs(g('c').age - 8) < 1e-6);
});
test('V2.1: نبود سابقه فقط trend_unknown ثبت می‌کند؛ «قوی» را تنزل نمی‌دهد', () => {
  reset();
  const ads = mk('stable', 5);
  const long = run(ads, 29.5);
  const short = V.analyzeWatch(ads, SW, { cur: CUR, now: NOW(29.5), watchCreatedAt: new Date(NOW(29.5) - 5 * DAY).toISOString() });
  const cnt = (A, s) => [...A.byToken.values()].filter((x) => x.status === s).length;
  assert.ok([...short.byToken.values()].some((x) => x.flags.includes('trend_unknown')));
  assert.equal([...long.byToken.values()].some((x) => x.flags.includes('trend_unknown')), false);
  assert.equal(cnt(short, 'volatile'), 0); assert.ok(cnt(short, 'strong') > 0);
});
test('V2.1: افت ناگهانی ۲۰٪ ⇒ volatile؛ با HOLD_DOWN=false هیچ‌کدام', () => {
  const ads = mk('down20shock', 7, 10, 29.5);
  reset(); const A = run(ads, 29.5);
  assert.ok(vol(A).length > 0); assert.ok(vol(A).every((x) => x.flags.includes('trend_down')));
  reset({ HOLD_DOWN: false }); assert.equal(vol(run(ads, 29.5)).length, 0);
});
test('V2.1: روند صعودی هرگز مانع هشدار نمی‌شود؛ فقط trend_up', () => {
  reset(); const A = run(mk('up25shock', 7, 10, 29.5), 29.5);
  assert.equal(vol(A).length, 0); assert.ok([...A.byToken.values()].some((x) => x.flags.includes('trend_up')));
});
test('V2.1: تغییر ترکیب بدون تغییر قیمت ⇒ نوسان نیست', () => {
  reset(); const A = run(mk('compShift', 9, 10, 29.5), 29.5);
  assert.equal(vol(A).length, 0); assert.ok(Math.abs(A.trend.used.adj7) < 0.03);
});
test('V2.1: دیده‌بان کم‌آگهی ⇒ شاخص ۴۸ساعته نیست ⇒ نگه‌داشتن ۴۸ساعته رخ نمی‌دهد', () => {
  reset({ DOWN7_PCT: 9, UP7_PCT: 9 }); const A = run(mk('down20shock', 7, 3, 29.5), 29.5);
  assert.equal(A.trend.used.short.known, false); assert.equal(vol(A).length, 0);
});
test('V2.1: بخش خالی/کوچک خطا نمی‌دهد', () => {
  reset();
  assert.doesNotThrow(() => run([{ token: 'x', title: 'کوییک صفر', price: 1e9, km: 0, year: 1405, condition: 'healthy', created_at: NOW(29).toISOString() }], 29.5));
  assert.doesNotThrow(() => run([], 29.5));
});
test('V2.1: volatile هیچ‌وقت deal/هشدار نیست (scanner_v2 فقط strong/review را deal می‌کند)', async () => {
  const src = fs.readFileSync(new URL('../lib/scanner_v2.js', import.meta.url), 'utf8');
  assert.match(src, /const isDeal = \(a\.status === STATUS\.STRONG \|\| a\.status === STATUS\.REVIEW\)/);
  assert.equal(V.STATUS.VOLATILE, 'volatile');
  assert.notEqual(V.STATUS.VOLATILE, V.STATUS.STRONG);
  reset();
});
