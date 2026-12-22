// تست شرط جدای بدنه و شاسی: استخراج وضعیت‌ها، دروازه (condGate)، اسکنر V1/V2 و ربات.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';
import { readCondition } from '../lib/divar.js';
import {
  BODY_MODES, CHASSIS_MODES, gateAd, effectiveModes, legacyModeFrom, statesOf, hasSplitModes, engineCondition, nextBodyMode, nextChassisMode,
} from '../lib/condGate.js';

process.env.VERIFY_BEFORE_ALERT = 'off'; // این فایل موضوع دیگری را می‌آزماید؛ بازخوانی قبل از هشدار در verify.test.mjs آزموده می‌شود
process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1';
const { scanWatch } = await import('../lib/scanner.js');
const { handleUpdate } = await import('../lib/bot.js');

const J = (pairs) => ({ widgets: pairs.map(([title, value]) => ({ title, value })) });
const BODY_OK = ['بدنه', 'سالم و بی‌خط و خش'];
const CH = ['وضعیت شاسی‌ها', 'سالم و پلمپ'];

// ---------- استخراج ----------
test('استخراج: توضیح «کاپوت و درب راننده رنگ دارد» + ارزیابی سالم ⇒ بدنه paint، شاسی ok، condition=unknown', () => {
  const r = readCondition(J([BODY_OK, CH]), 'کاپوت و درب راننده رنگ دارد');
  assert.equal(r.bodyState, 'paint');
  assert.equal(r.chassisState, 'ok');
  assert.notEqual(r.condition, 'healthy');
});
test('استخراج: آگهی تمیز ⇒ ok/ok؛ تمام‌رنگ ⇒ bad؛ شاسی ضربه‌خورده ⇒ chassis bad؛ خالی ⇒ unknown', () => {
  let r = readCondition(J([BODY_OK, CH]), 'تمیز');
  assert.deepEqual([r.condition, r.bodyState, r.chassisState], ['healthy', 'ok', 'ok']);
  r = readCondition(J([BODY_OK, CH]), 'ماشین تمام رنگ است');
  assert.equal(r.bodyState, 'bad');
  r = readCondition(J([BODY_OK, ['شاسی جلو', 'سالم و پلمپ']]), 'شاسی جلو ضربه خورده');
  assert.equal(r.chassisState, 'bad');
  r = readCondition(J([]), '');
  assert.deepEqual([r.condition, r.bodyState, r.chassisState], ['unknown', 'unknown', 'unknown']);
});

// ---------- دروازه: همه‌ی ترکیب‌ها ----------
const BODY_ALLOW = { strict: ['ok'], paint: ['ok', 'paint'], lenient: ['ok', 'paint', 'unknown'], any: ['ok', 'paint', 'bad', 'unknown'] };
const CH_ALLOW = { strict: ['ok'], lenient: ['ok', 'unknown'], any: ['ok', 'bad', 'unknown'] };
test('gateAd: همه‌ی ترکیب مود×وضعیت درست است (بدنه و شاسی مستقل)', () => {
  for (const bm of BODY_MODES) for (const cm of CHASSIS_MODES)
    for (const b of ['ok', 'paint', 'bad', 'unknown']) for (const c of ['ok', 'bad', 'unknown']) {
      const g = gateAd({ body_mode: bm, chassis_mode: cm }, { body_state: b, chassis_state: c });
      assert.equal(g.allowed, BODY_ALLOW[bm].includes(b) && CH_ALLOW[cm].includes(c), `${bm}/${cm} ${b}/${c}`);
    }
});
test('نیاز اصلی کاربر: رنگ جزئی مجاز، شاسی خورده ممنوع', () => {
  const w = { body_mode: 'paint', chassis_mode: 'strict' };
  assert.equal(gateAd(w, { body_state: 'paint', chassis_state: 'ok' }).allowed, true);
  assert.equal(gateAd(w, { body_state: 'paint', chassis_state: 'bad' }).allowed, false);
  assert.equal(gateAd(w, { body_state: 'bad', chassis_state: 'ok' }).allowed, false);
  assert.equal(gateAd(w, { body_state: 'unknown', chassis_state: 'ok' }).allowed, false);
});
test('سازگاری: ستون‌های جدید NULL ⇒ حالت قدیمی؛ نگاشت‌ها', () => {
  assert.equal(hasSplitModes({ condition_mode: 'strict' }), false);
  assert.deepEqual(effectiveModes({ condition_mode: 'lenient' }), { body: 'lenient', chassis: 'lenient' });
  assert.deepEqual(effectiveModes({ condition_mode: 'strict', body_mode: 'paint' }), { body: 'paint', chassis: 'strict' });
  assert.equal(legacyModeFrom('strict', 'strict'), 'strict');
  assert.equal(legacyModeFrom('any', 'any'), 'any');
  assert.equal(legacyModeFrom('paint', 'strict'), 'lenient');
  assert.deepEqual(statesOf({ condition: 'healthy' }), { body: 'ok', chassis: 'ok', fromLegacy: true });
  assert.equal(statesOf({ condition: 'damaged' }).body, 'bad');
  assert.equal(statesOf({ condition: null }).body, 'unknown');
  assert.equal(engineCondition({ condition: null }), null);
  assert.equal(engineCondition({ condition: 'unknown', body_state: 'paint', chassis_state: 'ok' }), 'damaged');
  assert.equal(engineCondition({ condition: 'healthy', body_state: 'ok', chassis_state: 'ok' }), 'healthy');
  assert.equal(nextBodyMode('any'), 'strict');
  assert.equal(nextChassisMode('strict'), 'lenient');
});

// ---------- اسکنر ----------
const NOW = Date.now();
const iso = (d) => new Date(NOW - d).toISOString();
function market(target, price = 860_000_000) {
  const rows = Array.from({ length: 60 }, (_, i) => ({
    token: `old${i}`, watch_id: 1, excluded: false, title: `پژو ${i}`, price: 1_000_000_000 + (i % 20) * 1_000_000, km: 50000, year: 1399,
    condition: 'healthy', body_state: 'ok', chassis_state: 'ok', notified: true, is_deal: false, created_at: iso(10 * 86400_000 + i * 1000),
  }));
  rows.push({ token: 'target', watch_id: 1, excluded: false, title: 'پژو هدف', price, km: 50000, year: 1399, notified: false, is_deal: false, created_at: iso(3600_000), ...target });
  return rows;
}
const W = { id: 1, label: 'تست', query: 'پژو', city_id: '1', discount_pct: 10, max_price: null, condition_mode: 'strict', year_min: null, year_max: null, km_max: null };
let sent;
function install(db) {
  globalThis.__FAKE_SUPABASE__ = db;
  sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.divar.ir/v8/postlist'))
      return jsonResponse({ list_widgets: [{ title: 'پژو هدف', action: { payload: { token: 'target' } }, middle_description_text: '۸۶۰ میلیون تومان' }] });
    if (String(url).includes('tapi.bale.ai')) { sent.push(String(init?.body || '')); return jsonResponse({ ok: true, result: {} }); }
    throw new Error('unexpected fetch ' + url);
  };
}
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; delete process.env.PRICING_ENGINE; });

const PAINT = { condition: 'unknown', body_state: 'paint', chassis_state: 'ok' };
const CHBAD = { condition: 'damaged', body_state: 'ok', chassis_state: 'bad' };

for (const engine of ['v1', 'v2']) {
  test(`[${engine}] دیده‌بان جدا (بدنه paint/شاسی strict): آگهی رنگ‌دار deal می‌شود و هشدار خط وضعیت جدا دارد`, async () => {
    process.env.PRICING_ENGINE = engine;
    const db = makeDb({ tables: { ads: market(PAINT) } });
    install(db);
    const r = await scanWatch({ ...W, body_mode: 'paint', chassis_mode: 'strict' }, Date.now() + 30_000);
    assert.equal(r.deals, 1);
    assert.equal(db.tables.ads.find((a) => a.token === 'target').is_deal, true);
    assert.ok(sent.some((b) => b.includes('رنگ جزئی') && b.includes('شاسی')));
  });
  test(`[${engine}] دیده‌بان جدا: شاسی ضربه‌خورده رد می‌شود حتی اگر بدنه any باشد و شاسی strict`, async () => {
    process.env.PRICING_ENGINE = engine;
    const db = makeDb({ tables: { ads: market(CHBAD) } });
    install(db);
    const r = await scanWatch({ ...W, body_mode: 'any', chassis_mode: 'strict' }, Date.now() + 30_000);
    assert.equal(r.deals, 0);
    assert.equal(db.tables.ads.find((a) => a.token === 'target').is_deal, false);
  });
  test(`[${engine}] دیده‌بان جدا: با شاسی any همان آگهی شاسی‌خورده مجاز است`, async () => {
    process.env.PRICING_ENGINE = engine;
    const db = makeDb({ tables: { ads: market(CHBAD) } });
    install(db);
    const r = await scanWatch({ ...W, body_mode: 'any', chassis_mode: 'any' }, Date.now() + 30_000);
    assert.equal(r.deals, 1);
  });
  test(`[${engine}] دیده‌بان قدیمی (ستون‌های جدید NULL) strict: آگهی رنگ‌دار deal نمی‌شود (رفتار قبلی)`, async () => {
    process.env.PRICING_ENGINE = engine;
    const db = makeDb({ tables: { ads: market(PAINT) } });
    install(db);
    const r = await scanWatch(W, Date.now() + 30_000);
    assert.equal(r.deals, 0);
  });
}

// ---------- ربات ----------
const cb = (data) => ({ callback_query: { id: 'q', data, message: { chat: { id: 1 }, message_id: 9 } } });
test('ربات: چرخش دکمه‌ی بدنه فقط body_mode را عوض می‌کند و chassis_mode از حالت قدیمی ثابت می‌ماند', async () => {
  const db = makeDb({ tables: { watches: [{ id: '5', label: 'x', active: true, condition_mode: 'strict', body_mode: null, chassis_mode: null }] } });
  globalThis.__FAKE_SUPABASE__ = db;
  globalThis.fetch = async () => jsonResponse({ ok: true, result: {} });
  await handleUpdate(cb('w:b:5'));
  const w = db.tables.watches[0];
  assert.equal(w.body_mode, 'paint'); // strict → paint
  assert.equal(w.chassis_mode, 'strict');
  await handleUpdate(cb('w:s:5'));
  assert.equal(w.chassis_mode, 'lenient');
  assert.equal(w.body_mode, 'paint');
  assert.equal(w.condition_mode, 'lenient');
});
test('ربات: افزودن ماشین دو سؤال جدا می‌پرسد و هر دو مود را ذخیره می‌کند', async () => {
  const db = makeDb({ tables: { bot_state: [{ chat_id: '1', step: 'body_mode', draft: { label: 'پژو', query: 'پژو', year_min: null, year_max: null, max_price: null } }] } });
  globalThis.__FAKE_SUPABASE__ = db;
  globalThis.fetch = async () => jsonResponse({ ok: true, result: {} });
  await handleUpdate(cb('bm:paint'));
  assert.equal(db.tables.bot_state[0].step, 'chassis_mode');
  assert.equal(db.tables.bot_state[0].draft.body_mode, 'paint');
  await handleUpdate(cb('sm:strict'));
  const w = db.tables.watches[0];
  assert.equal(w.body_mode, 'paint');
  assert.equal(w.chassis_mode, 'strict');
  assert.equal(w.condition_mode, 'lenient');
});
