// تست چرخش عادلانه‌ی اسکن (runAll / scanOrder) و بودجه‌ی زمان.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeDb, jsonResponse } from './helpers/fakeDb.mjs';

process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
process.env.BALE_BOT_TOKEN = 'T';
process.env.BALE_CHAT_ID = '1';
const { runAll, scanOrder } = await import('../lib/scanner.js');

const mk = (id, last = null, active = true) => ({ id, label: `w${id}`, query: `q${id}`, city_id: '1', active, discount_pct: 10, condition_mode: 'strict', last_scanned_at: last });
beforeEach(() => {
  globalThis.__FAKE_SUPABASE__ = null;
  globalThis.fetch = async (url) => {
    if (String(url).includes('api.divar.ir/v8/postlist')) return jsonResponse({ list_widgets: [] });
    return jsonResponse({ ok: true, result: {} });
  };
});

test('scanOrder: هرگز اسکن‌نشده‌ها اول (به ترتیب id)، بعد قدیمی‌ترین اسکن', () => {
  const o = scanOrder([mk(4, '2026-12-19T10:00:00Z'), mk(7, '2026-12-19T09:00:00Z'), mk(13), mk(12), mk(5, '2026-12-19T11:00:00Z')]);
  assert.deepEqual(o.map((w) => w.id), [12, 13, 7, 4, 5]);
});
test('scanOrder: بدون ستون last_scanned_at (undefined) ⇒ همان ترتیب id قدیمی', () => {
  const ws = [mk(9), mk(3), mk(6)].map(({ last_scanned_at, ...r }) => r);
  assert.deepEqual(scanOrder(ws).map((w) => w.id), [3, 6, 9]);
});
test('runAll: همه‌ی ماشین‌ها اسکن می‌شوند و last_scanned_at می‌گیرند؛ غیرفعال‌ها نه', async () => {
  const db = makeDb({ tables: { watches: [mk(4), mk(7), mk(8, null, false)] } });
  globalThis.__FAKE_SUPABASE__ = db;
  const s = await runAll(60_000);
  assert.equal(s.length, 2);
  assert.ok(db.tables.watches.find((w) => w.id === 4).last_scanned_at);
  assert.ok(db.tables.watches.find((w) => w.id === 7).last_scanned_at);
  assert.equal(db.tables.watches.find((w) => w.id === 8).last_scanned_at, null);
});
test('runAll: دور بعد، ماشینِ قدیمی‌ترین اسکن جلو می‌افتد (کوییک دیگر همیشه اول نیست)', async () => {
  const db = makeDb({ tables: { watches: [mk(4, '2026-12-19T12:00:00Z'), mk(7, '2026-12-19T08:00:00Z'), mk(11, '2026-12-19T10:00:00Z')] } });
  globalThis.__FAKE_SUPABASE__ = db;
  const s = await runAll(60_000);
  assert.deepEqual(s.map((x) => x.watch), ['w7', 'w11', 'w4']);
});
test('runAll: بودجه‌ی تمام‌شده ⇒ همه «نوبت بعد» و last_scanned_at دست‌نخورده (دور بعد جلو می‌افتند)', async () => {
  const db = makeDb({ tables: { watches: [mk(4), mk(7)] } });
  globalThis.__FAKE_SUPABASE__ = db;
  const s = await runAll(-1);
  assert.ok(s.every((x) => x.skipped));
  assert.ok(db.tables.watches.every((w) => w.last_scanned_at === null));
});
test('runAll: ماشینِ خطادار هم نوبتش را می‌گیرد و جلوی بقیه را نمی‌بندد', async () => {
  const db = makeDb({ tables: { watches: [mk(4), mk(7)] } });
  globalThis.__FAKE_SUPABASE__ = db;
  globalThis.fetch = async (url) => {
    if (String(url).includes('api.divar.ir/v8/postlist')) throw new Error('divar down');
    return jsonResponse({ ok: true });
  };
  const s = await runAll(60_000);
  assert.equal(s.filter((x) => x.error).length, 2);
  assert.ok(db.tables.watches.every((w) => w.last_scanned_at));
});
test('منبع: maxDuration=300 برای scan و bale؛ بودجه‌ی اسکن دستی ۲۴۰ث و اسکن زمان‌بندی‌شده ۱۰۰ث (زیر curl --max-time 120)', () => {
  const scan = fs.readFileSync(new URL('../app/api/scan/route.js', import.meta.url), 'utf8');
  const bale = fs.readFileSync(new URL('../app/api/bale/route.js', import.meta.url), 'utf8');
  assert.match(scan, /maxDuration = 300/);
  assert.match(bale, /maxDuration = 300/);
  assert.match(bale, /runAll\(240_000\)/);
  const sc = fs.readFileSync(new URL('../lib/scanner.js', import.meta.url), 'utf8');
  assert.match(sc, /runAll\(budgetMs = 100_000\)/);
});
