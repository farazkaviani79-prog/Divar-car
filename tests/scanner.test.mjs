// تست یکپارچه‌ی اسکن اصلی (lib/scanner.js واقعی) با دیتابیس و fetch جعلی: صفحه‌بندی کامل و گزارش استخر ناقص.
// هیچ درخواست شبکه‌ای واقعی زده نمی‌شود؛ هیچ Supabase واقعی لمس نمی‌شود.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';

process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1';
delete process.env.PRICING_ENGINE; // v1 پیش‌فرض
const { scanWatch } = await import('../lib/scanner.js');

const W = { id: 1, label: 'تست', query: 'پژو', city_id: '1', discount_pct: 10, max_price: null, condition_mode: 'strict', year_min: null, year_max: null, km_max: null };
const NOW = Date.now();
const iso = (msDelta) => new Date(NOW - msDelta).toISOString();

function market(n) {
  const rows = Array.from({ length: n }, (_, i) => ({
    token: `old${i}`, watch_id: 1, excluded: false, title: 'x', price: 1_000_000_000 + (i % 20) * 1_000_000, km: 50000, year: 1399,
    condition: 'healthy', notified: true, is_deal: false, created_at: iso(10 * 86400_000 + i * 1000),
  }));
  rows.push({ token: 'target', watch_id: 1, excluded: false, title: 'y', price: 700_000_000, km: 50000, year: 1399, condition: 'healthy', notified: false, is_deal: false, created_at: iso(3600_000) });
  return rows;
}

let calls;
function install(db) {
  globalThis.__FAKE_SUPABASE__ = db;
  calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.divar.ir/v8/postlist')) {
      return jsonResponse({ list_widgets: [{ title: 'y', action: { payload: { token: 'target' } }, middle_description_text: '۷۰۰ میلیون تومان' }] });
    }
    if (String(url).includes('tapi.bale.ai')) return jsonResponse({ ok: true, result: {} });
    throw new Error('unexpected fetch ' + url);
  };
}
beforeEach(() => { globalThis.__FAKE_SUPABASE__ = null; });

test('استخر ۲۵۰۰ آگهی با سقف سرور ۱۰۰۰: همه خوانده می‌شود (sample_count=۲۵۰۰ نه ≤۱۰۰۰)', async () => {
  const db = makeDb({ tables: { ads: market(2500) }, serverCap: 1000 });
  install(db);
  const r = await scanWatch(W, Date.now() + 30_000);
  assert.equal(r.pool.complete, true);
  assert.equal(r.pool.rows, 2501);
  assert.equal(r.pool.pages, 3);
  const upd = db.log.find((x) => x.op === 'update' && x.payload && 'sample_count' in x.payload);
  assert.ok(upd, 'قیمت‌گذاری انجام شده');
  assert.equal(upd.payload.sample_count, 2500); // همه‌ی ۲۵۰۰ هم‌سال (به‌جز خودِ آگهی)
  assert.equal(r.deals, 1);
});

test('استخر ناقص: poolIncomplete، پیام خطا، بدون is_deal و بدون ارسال به بله', async () => {
  const db = makeDb({ tables: { ads: market(2500) }, serverCap: 1000, hideAfter: 1500 });
  install(db);
  const r = await scanWatch(W, Date.now() + 30_000);
  assert.equal(r.poolIncomplete, true);
  assert.equal(r.pool.complete, false);
  assert.equal(r.pool.rows, 1500);
  assert.equal(r.pool.total, 2501);
  assert.match(r.error, /ناقص/);
  assert.equal(r.deals, 0);
  assert.equal(r.checked, 0);
  assert.equal(db.log.filter((x) => x.op === 'update' && x.payload && ('is_deal' in x.payload || 'sample_count' in x.payload)).length, 0);
  assert.equal(calls.filter((u) => u.includes('tapi.bale.ai')).length, 0);
  assert.equal(db.tables.ads.find((a) => a.token === 'target').is_deal, false);
});

test('خطای دیتابیس هنگام خواندن استخر ⇒ scanWatch خطا می‌دهد (نه استخر خالیِ بی‌صدا)', async () => {
  const db = makeDb({ tables: { ads: market(50) }, failSelectRange: true });
  install(db);
  await assert.rejects(scanWatch(W, Date.now() + 30_000), /boom-range/);
  assert.equal(calls.filter((u) => u.includes('tapi.bale.ai')).length, 0);
});

test('منبع: .limit(2000) حذف شده، fetchPool استفاده می‌شود و complete جلوی قیمت‌گذاری را می‌گیرد', () => {
  const src = fs.readFileSync(new URL('../lib/scanner.js', import.meta.url), 'utf8');
  assert.ok(!/\.limit\(\s*2000\s*\)/.test(src));
  assert.match(src, /fetchPool\(/);
  const iGate = src.indexOf('if (!pool.complete)');
  assert.ok(iGate > 0);
  assert.ok(iGate < src.indexOf('checkV2(') && iGate < src.indexOf('const toCheck'));
});

test('v2 هم از استخر ناقص استفاده نمی‌کند (گیت قبل از هر دو موتور است)', () => {
  const src = fs.readFileSync(new URL('../lib/scanner.js', import.meta.url), 'utf8');
  assert.ok(src.indexOf('if (!pool.complete)') < src.indexOf("if (ENGINE === 'v2')"));
});
