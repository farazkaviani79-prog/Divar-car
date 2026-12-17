// تست صفحه‌بندی استخر مقایسه (lib/pool.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPool, POOL_PAGE_SIZE, POOL_MAX_ROWS } from '../lib/pool.js';
import { makeDb } from './helpers/fakeDb.mjs';

const mkRows = (n, extra = {}) =>
  Array.from({ length: n }, (_, i) => ({ token: `t${String(i).padStart(5, '0')}`, watch_id: 1, excluded: false, price: 1e9, created_at: `2026-12-${String(1 + (i % 9)).padStart(2, '0')}T00:00:${String(i % 60).padStart(2, '0')}Z`, ...extra }));
const run = (db, o) => fetchPool(db, 1, '2026-01-01T00:00:00Z', { cols: 'token', ...o });

test('پیش‌فرض‌ها: صفحه ۱۰۰۰، سقف ایمن ۱۰٬۰۰۰', () => {
  assert.equal(POOL_PAGE_SIZE, 1000);
  assert.equal(POOL_MAX_ROWS, 10000);
});

test('۲۵۰۰ ردیف با سقف سرور ۱۰۰۰ ⇒ کامل، بدون جاافتادگی و تکرار (۳ صفحه)', async () => {
  const db = makeDb({ tables: { ads: mkRows(2500) }, serverCap: 1000 });
  const r = await run(db);
  assert.equal(r.rows.length, 2500);
  assert.equal(r.complete, true);
  assert.equal(r.total, 2500);
  assert.equal(r.pages, 3);
  assert.equal(new Set(r.rows.map((x) => x.token)).size, 2500);
});

test('مرز دقیق: ۲۰۰۰ ردیف ⇒ دو صفحه و کامل', async () => {
  const r = await run(makeDb({ tables: { ads: mkRows(2000) } }));
  assert.equal(r.rows.length, 2000);
  assert.equal(r.pages, 2);
  assert.equal(r.complete, true);
});

test('سقف سرور کمتر از اندازه‌ی صفحه (۴۰۰ < ۱۰۰۰): هیچ ردیفی جا نمی‌ماند', async () => {
  const db = makeDb({ tables: { ads: mkRows(1700) }, serverCap: 400 });
  const r = await run(db);
  assert.equal(r.rows.length, 1700);
  assert.equal(new Set(r.rows.map((x) => x.token)).size, 1700);
  assert.equal(r.complete, true);
});

test('بازه‌های درخواست متوالی و بی‌فاصله‌اند (۰–۹۹۹، ۱۰۰۰–۱۹۹۹، …)', async () => {
  const db = makeDb({ tables: { ads: mkRows(2300) } });
  await run(db);
  const ranges = db.log.filter((x) => x.op === 'select').map((x) => x.range);
  assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test('بیش از سقف ایمن ⇒ complete=false و total واقعی گزارش می‌شود', async () => {
  const db = makeDb({ tables: { ads: mkRows(1300) }, serverCap: 1000 });
  const r = await run(db, { maxRows: 1000, pageSize: 500 });
  assert.equal(r.rows.length, 1000);
  assert.equal(r.total, 1300);
  assert.equal(r.complete, false);
});

test('سرور count را کامل می‌گوید ولی ردیف‌ها قطع می‌شوند ⇒ ناقص', async () => {
  const db = makeDb({ tables: { ads: mkRows(2500) }, hideAfter: 1500 });
  const r = await run(db);
  assert.equal(r.rows.length, 1500);
  assert.equal(r.total, 2500);
  assert.equal(r.complete, false);
});

test('خطای دیتابیس ⇒ throw با کد (نه استخر خالیِ موفق)', async () => {
  const db = makeDb({ tables: { ads: mkRows(10) }, failSelectRange: true });
  await assert.rejects(run(db), (e) => e.code === 'pool_fetch_failed' && /boom-range/.test(e.message));
});

test('بدون count از سرور: صفحه‌ی کوتاه = پایان؛ رسیدن به سقف = ناقص', async () => {
  const noCount = (rows) => ({
    from: () => {
      const st = {};
      const b = { select: () => b, eq: () => b, not: () => b, gte: () => b, order: () => b, range: (f, t) => { st.f = f; st.t = t; return b; },
        then: (res, rej) => Promise.resolve({ data: rows.slice(st.f, st.t + 1), error: null, count: null }).then(res, rej) };
      return b;
    },
  });
  const a = await run(noCount(mkRows(1500)));
  assert.equal(a.complete, true);
  assert.equal(a.rows.length, 1500);
  const b = await run(noCount(mkRows(3000)), { maxRows: 2000 });
  assert.equal(b.complete, false);
});

test('استخر خالی ⇒ کامل با صفر ردیف', async () => {
  const r = await run(makeDb({ tables: { ads: [] } }));
  assert.equal(r.rows.length, 0);
  assert.equal(r.complete, true);
});
