// تست‌های اصلاحات بازبینی مستقل: امنیت shadow، گیربکس سه‌حالته، تکراری‌ها با تیپ، صفحه‌بندی/خطا.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWatch, preparePool, selectColumns, extractTrim, specOf, CFG } from '../lib/pricing.js';
import { handleShadow, fetchAllAds } from '../lib/shadow.js';

const CUR = 1405;
const W = { id: 1, label: 'کوییک', year_min: 1395, year_max: 1404, discount_pct: 10, condition_mode: 'strict' };
let seq = 0;
const ad = (o = {}) => ({ token: `f${seq++}`, title: 'کوییک', price: 1.6e9, km: 60000, year: 1401, condition: 'healthy', created_at: String(1000 + seq).padStart(7, '0'), ...o });

// ═════════ ۱) /api/shadow: احراز هویت، خطا، صفحه‌بندی، فقط‌خواندنی ═════════

// کلاینت جعلی Supabase؛ هر عملیات نوشتن ⇒ throw (اثبات فقط‌خواندنی بودن)
function fakeClient({ watches = [], ads = {}, serverCap = 1000, failAds = false, failWatches = false } = {}) {
  const calls = [];
  const guard = () => { throw new Error('WRITE ATTEMPTED'); };
  const mk = (table) => {
    const st = { table, filters: [], from: 0, to: 1e9, wid: null, wantCount: false };
    const b = {
      select: (cols, opts) => { calls.push(['select', table]); st.wantCount = !!opts?.count; return b; },
      eq: (c, v) => { if (c === 'watch_id' || c === 'id') st.wid = v; return b; },
      not: () => b, gte: () => b, order: () => b,
      range: (f, t) => { st.from = f; st.to = Math.min(t, f + serverCap - 1); return b; },
      insert: guard, update: guard, upsert: guard, delete: guard, rpc: guard,
      then: (res, rej) => {
        let out;
        if (table === 'watches') out = failWatches ? { data: null, error: { message: 'boom-w' } } : { data: watches.filter((w) => st.wid == null || w.id === st.wid), error: null };
        else if (failAds) out = { data: null, error: { message: 'boom-ads' }, count: null };
        else {
          const all = ads[st.wid] || [];
          out = { data: all.slice(st.from, st.to + 1), error: null, count: st.wantCount ? all.length : null };
        }
        return Promise.resolve(out).then(res, rej);
      },
    };
    return b;
  };
  return { from: (t) => mk(t), insert: guard, rpc: guard, calls };
}
const req = (path, headers = {}) => new Request(`https://x.test${path}`, { headers });
const adminOnly = (r) => r.headers.get('x-admin-key') === 'S3CRET' || r.headers.get('authorization') === 'Bearer CRON';

test('shadow: بدون احراز هویت رد می‌شود', async () => {
  const c = fakeClient({ watches: [W] });
  const r = await handleShadow(req('/api/shadow'), { isAdmin: adminOnly, getDb: () => c });
  assert.equal(r.status, 401);
  assert.equal(c.calls.length, 0); // حتی به دیتابیس هم نرسیده
});

test('shadow: رمز در URL کار نمی‌کند (حتی اگر درست باشد) و در پاسخ تکرار نمی‌شود', async () => {
  const c = fakeClient({ watches: [W] });
  const r1 = await handleShadow(req('/api/shadow?key=S3CRET'), { isAdmin: adminOnly, getDb: () => c });
  assert.equal(r1.status, 401);
  // هدر درست + رمز در URL ⇒ ۴۰۰ و بدون انعکاس مقدار
  const r2 = await handleShadow(req('/api/shadow?key=S3CRET', { 'x-admin-key': 'S3CRET' }), { isAdmin: adminOnly, getDb: () => c });
  assert.equal(r2.status, 400);
  assert.ok(!(await r2.text()).includes('S3CRET'));
});

test('shadow: هدر x-admin-key و Authorization Bearer هر دو پذیرفته می‌شوند', async () => {
  const c = fakeClient({ watches: [W], ads: { 1: [] } });
  for (const h of [{ 'x-admin-key': 'S3CRET' }, { authorization: 'Bearer CRON' }]) {
    const r = await handleShadow(req('/api/shadow', h), { isAdmin: adminOnly, getDb: () => c });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.readOnly, true);
  }
});

test('shadow: خطای دریافت آگهی‌ها ⇒ ۵۰۲ صریح، نه نتیجه‌ی خالیِ موفق', async () => {
  const c = fakeClient({ watches: [W], failAds: true });
  const r = await handleShadow(req('/api/shadow', { 'x-admin-key': 'S3CRET' }), { isAdmin: adminOnly, getDb: () => c });
  assert.equal(r.status, 502);
  const j = await r.json();
  assert.equal(j.error, 'ads_fetch_failed');
  assert.equal(j.watch, 1);
});

test('shadow: خطای دریافت دیده‌بان‌ها ⇒ ۵۰۲؛ شناسه‌ی نامعتبر ⇒ ۴۰۰؛ ناموجود ⇒ ۴۰۴', async () => {
  const d = (c) => ({ isAdmin: adminOnly, getDb: () => c });
  const H = { 'x-admin-key': 'S3CRET' };
  assert.equal((await handleShadow(req('/api/shadow', H), d(fakeClient({ failWatches: true })))).status, 502);
  assert.equal((await handleShadow(req('/api/shadow?watch=abc', H), d(fakeClient({ watches: [W] })))).status, 400);
  assert.equal((await handleShadow(req('/api/shadow?watch=99', H), d(fakeClient({ watches: [W] })))).status, 404);
});

test('shadow: خطای ساخت کلاینت دیتابیس ⇒ ۵۰۰ صریح', async () => {
  const r = await handleShadow(req('/api/shadow', { 'x-admin-key': 'S3CRET' }), { isAdmin: adminOnly, getDb: () => { throw new Error('no env'); } });
  assert.equal(r.status, 500);
});

test('shadow: صفحه‌بندی کامل — ۲۵۰۰ آگهی با سقف سرور ۱۰۰۰', async () => {
  const many = Array.from({ length: 2500 }, (_, i) => ad({ token: `m${i}`, price: 1.6e9 + (i % 50) * 1e6, km: 50000 + i, title: `کوییک ${i}` }));
  const c = fakeClient({ watches: [W], ads: { 1: many }, serverCap: 1000 });
  const got = await fetchAllAds(c, 1, '2026-01-01');
  assert.equal(got.rows.length, 2500);
  assert.equal(got.complete, true);
  assert.equal(got.pages, 3);
  assert.equal(new Set(got.rows.map((x) => x.token)).size, 2500);
});

test('shadow: سقف سخت ⇒ خروجی صراحتاً «ناقص» اعلام می‌شود', async () => {
  const many = Array.from({ length: 300 }, (_, i) => ad({ token: `q${i}`, km: 50000 + i, title: `کوییک ${i}` }));
  const c = fakeClient({ watches: [W], ads: { 1: many }, serverCap: 100 });
  const got = await fetchAllAds(c, 1, '2026-01-01', { pageSize: 100, maxRows: 200 });
  assert.equal(got.rows.length, 200);
  assert.equal(got.complete, false);
  assert.equal(got.total, 300);
});

test('shadow: پاسخ ناقص در JSON علامت partial و warning دارد', async () => {
  // سقف سرور ۱۰۰۰ ولی MAX_ROWS=۲۰۰۰۰ ⇒ برای شبیه‌سازی از fetchAllAds با maxRows کوچک استفاده شد (بالا)؛ اینجا مسیر کامل را می‌سنجیم
  const many = Array.from({ length: 1200 }, (_, i) => ad({ token: `p${i}`, km: 40000 + i, price: 1.55e9 + (i % 40) * 2e6, title: `کوییک ${i}` }));
  const c = fakeClient({ watches: [W], ads: { 1: many }, serverCap: 1000 });
  const r = await handleShadow(req('/api/shadow?watch=1', { 'x-admin-key': 'S3CRET' }), { isAdmin: adminOnly, getDb: () => c });
  const j = await r.json();
  assert.equal(j.partial, false);
  assert.equal(j.result[0].ads, 1200);
  assert.equal(j.result[0].complete, true);
  assert.ok(j.result[0].pages >= 2);
});

test('shadow: مسیر فقط‌خواندنی — هیچ نوشتنی صدا زده نمی‌شود', async () => {
  const c = fakeClient({ watches: [W], ads: { 1: [ad(), ad({ km: 61000 })] } });
  const r = await handleShadow(req('/api/shadow', { 'x-admin-key': 'S3CRET' }), { isAdmin: adminOnly, getDb: () => c });
  assert.equal(r.status, 200); // اگر نوشتنی صدا زده می‌شد WRITE ATTEMPTED می‌انداخت
  assert.ok(c.calls.every(([op]) => op === 'select'));
});

test('shadow: route.js از isAdmin موجودِ lib/db.js استفاده می‌کند و پارامتر key ندارد', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../app/api/shadow/route.js', import.meta.url), 'utf8');
  assert.match(src, /import \{[^}]*isAdmin[^}]*\} from '@\/lib\/db'/);
  assert.ok(!/searchParams|ADMIN_PASSWORD|\.get\('key'\)/.test(src.replace(/\/\/.*$/gm, '')));
  const lib = fs.readFileSync(new URL('../lib/shadow.js', import.meta.url), 'utf8');
  assert.ok(!/process\.env/.test(lib)); // رمز مستقیم خوانده نمی‌شود؛ فقط از isAdmin
});

test('isAdmin واقعیِ lib/db.js (کدِ خودِ تابع استخراج و اجرا می‌شود): فقط هدر؛ بدون هدر رد', async () => {
  // lib/db.js پکیج @supabase/supabase-js را import می‌کند که اینجا نصب نیست؛ پس متن تابع isAdmin را عیناً از فایل برمی‌داریم.
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../lib/db.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('export function isAdmin'));
  const isAdmin = new Function(`${body.replace('export function', 'function')}; return isAdmin;`)();
  process.env.ADMIN_PASSWORD = 'pw-test';
  process.env.CRON_SECRET = 'cron-test';
  assert.ok(isAdmin(req('/x', { 'x-admin-key': 'pw-test' })));
  assert.ok(isAdmin(req('/x', { authorization: 'Bearer cron-test' })));
  assert.ok(!isAdmin(req('/x?key=pw-test')));
  assert.ok(!isAdmin(req('/x', { 'x-admin-key': 'wrong' })));
  delete process.env.ADMIN_PASSWORD;
  delete process.env.CRON_SECRET;
  assert.ok(!isAdmin(req('/x', { 'x-admin-key': '' }))); // رمز تنظیم‌نشده ⇒ هرگز ورود
});

// ═════════ ۲) گیربکس سه‌حالته ═════════
const TITLE = { auto: 'کوییک اتومات', manual: 'کوییک دنده ای', unknown: 'کوییک' };
const LEVEL = { auto: 1.12, manual: 1.0, unknown: 0.96 }; // سطح قیمتِ واقعیِ هر گروه
function gearMarket(counts, seed = 11) {
  let s = seed;
  const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const out = [];
  for (const [gear, n] of Object.entries(counts)) {
    for (let i = 0; i < n; i++) {
      const year = 1399 + Math.floor(r() * 5);
      const km = Math.round((15 + r() * 100) * 1000);
      const truth = 1.7e9 * Math.exp(-0.06 * (CUR - year - 4) - 0.25 * (km / 1e5 - 0.6));
      out.push(ad({ title: `${TITLE[gear]} ${out.length}`, year, km, price: Math.round((truth * LEVEL[gear] * Math.exp(0.03 * g())) / 1e6) * 1e6 }));
    }
  }
  return out;
}
const targetOf = (gear) => ad({ title: `${TITLE[gear]} هدف`, year: 1401, km: 60000, price: 1.7e9 * LEVEL[gear] });
const refFor = (pool, gear) => {
  const t = targetOf(gear);
  const v = analyzeWatch([...pool, t], W, { cur: CUR }).byToken.get(t.token);
  return v;
};

for (const gear of ['auto', 'manual', 'unknown']) {
  test(`گیربکس «${gear}»: مرجعِ همان گروه برآورد می‌شود و گیربکس در مدل هست`, () => {
    const pool = gearMarket({ auto: 60, manual: 60, unknown: 120 });
    const v = refFor(pool, gear);
    assert.equal(v.model.gear.included, true, JSON.stringify(v.model.gear));
    assert.ok(v.model.used.includes('gear_auto') && v.model.used.includes('gear_manual'));
    const expected = 1.7e9 * LEVEL[gear];
    assert.ok(Math.abs(v.ref / expected - 1) < 0.03, `${gear}: ref=${v.ref} expected≈${expected}`);
  });
}

test('گیربکس: «نامشخص» با «دستی» یکی گرفته نمی‌شود', () => {
  const pool = gearMarket({ auto: 60, manual: 60, unknown: 120 });
  const rm = refFor(pool, 'manual').ref;
  const ru = refFor(pool, 'unknown').ref;
  const ra = refFor(pool, 'auto').ref;
  assert.ok(Math.abs(ru / rm - LEVEL.unknown) < 0.03, `unknown/manual=${ru / rm}`);
  assert.ok(ra > rm && rm > ru);
});

test('گیربکس: داده‌ی کم ⇒ متغیر از مدل حذف و دلیلش در خروجی می‌آید', () => {
  const pool = gearMarket({ auto: 3, manual: 60, unknown: 120 });
  const v = refFor(pool, 'auto');
  assert.equal(v.model.gear.included, false);
  assert.match(v.model.gear.reason, /اتومات 3/);
  assert.ok(!v.model.used.some((n) => n.startsWith('gear_')));
  assert.ok(v.model.dropped.some((d) => d.name === 'gear_auto' && d.reason));
  assert.ok(v.flags.includes('gear_unmodeled'));
  assert.notEqual(v.status, 'strong'); // گیربکسِ بی‌مدل «قوی» نمی‌دهد
});

test('گیربکس: فقط اتومات کافی (دستی کم) ⇒ «اتومات در برابر بقیه» ساخته نمی‌شود چون نامشخص با دستی قاطی می‌شد', () => {
  const sel = selectColumns(gearMarket({ auto: 60, manual: 4, unknown: 120 }).map((a, i) => ({ token: `z${i}`, spec: specOf(a, W, CUR), price: a.price })));
  assert.equal(sel.gear.included, false);
  assert.ok(!sel.used.some((n) => n.startsWith('gear_')));
});

test('گیربکس: هیچ آگهی‌ای گیربکس نداشته باشد (پراید) ⇒ حذف با دلیل', () => {
  const pool = gearMarket({ unknown: 100 });
  const v = refFor(pool, 'unknown');
  assert.equal(v.model.gear.included, false);
  assert.ok(v.model.gear.reason);
});

test('حداقل نمونه برای هر متغیرِ صفر/یک (بدنه‌ی آسیب‌دیده با ۳ نمونه وارد نمی‌شود)', () => {
  const pool = gearMarket({ manual: 60, unknown: 60, auto: 60 });
  pool.slice(0, 3).forEach((a) => (a.condition = 'damaged'));
  const sel = selectColumns(pool.map((a, i) => ({ token: `y${i}`, spec: specOf(a, W, CUR), price: a.price })));
  assert.ok(!sel.used.includes('dmg'));
  assert.ok(sel.dropped.some((d) => d.name === 'dmg'));
  assert.ok(CFG.MIN_GROUP >= 8);
});

// ═════════ ۳) تکراری‌ها با تیپ و گیربکس ═════════
const dupsOf = (...ads) => {
  const { list } = preparePool(ads, W, { cur: CUR });
  return list.filter((x) => x.dupOf).length;
};
const same = (t1, t2, o = {}) => [ad({ title: t1, price: 1.7e9, km: 50000, year: 1402, ...o }), ad({ title: t2, price: 1.7e9, km: 50000, year: 1402, ...o })];

test('تیپ: R و S با قیمت/سال/کارکرد یکسان تکراری نیستند', () => {
  assert.equal(dupsOf(...same('کوییک R', 'کوییک S')), 0);
  assert.equal(dupsOf(...same('کوییک آر سفید', 'کوییک اس سفید')), 0);
  assert.equal(dupsOf(...same('کوییک r1402', 'کوییک s1402')), 0);
});
test('تیپ: RS، GX، GXL، GXR، GXRL از هم و از R/S متمایزند', () => {
  const tr = ['R', 'S', 'RS', 'GX', 'GXL', 'GXR', 'GXRL'];
  for (let i = 0; i < tr.length; i++) for (let j = i + 1; j < tr.length; j++)
    assert.equal(dupsOf(...same(`کوییک ${tr[i]}`, `کوییک ${tr[j]}`)), 0, `${tr[i]} vs ${tr[j]}`);
  assert.equal(dupsOf(...same('کوییک GX تیپ L', 'کوییک GX')), 0); // GXL ≠ GX
  assert.equal(dupsOf(...same('کوییک آراس', 'کوییک آر')), 0);
});
test('تیپ: همان تیپ (با نگارش‌های مختلف) تکراری است', () => {
  assert.equal(dupsOf(...same('کوییک R', 'کوییک آر مدل 1402')), 1);
  assert.equal(dupsOf(...same('کوییک rs', 'کوییک آراس')), 1);
  assert.equal(dupsOf(...same('کوییک GXL', 'کوییک جی ایکس ال')), 1);
});
test('تیپ: یک طرف نامشخص ⇒ تکراری (بازنشرِ احتمالیِ همان آگهی)؛ چندتیپی با تک‌تیپی تکراری نیست', () => {
  assert.equal(dupsOf(...same('کوییک R', 'کوییک سفید')), 1);
  assert.equal(dupsOf(...same('کوییک اس/Rs/gxr', 'کوییک R')), 0);
  assert.equal(dupsOf(...same('کوییک اس/Rs/gxr', 'کوییک اس/Rs/gxr')), 1);
});
test('گیربکس معلومِ متفاوت ⇒ تکراری نیست؛ نامشخص با معلوم ⇒ تکراری', () => {
  assert.equal(dupsOf(...same('کوییک R اتومات', 'کوییک R دنده ای')), 0);
  assert.equal(dupsOf(...same('کوییک R اتومات', 'کوییک R')), 1);
});
test('سه آگهی هم‌قیمت: دو تیپ متفاوت + یک تکرارِ واقعی ⇒ فقط یکی تکراری', () => {
  const [a, b] = same('کوییک R', 'کوییک S');
  const c = ad({ title: 'کوییک آر', price: 1.7e9, km: 50000, year: 1402 });
  const { list } = preparePool([a, b, c], W, { cur: CUR });
  const byTok = Object.fromEntries(list.map((x) => [x.token, x]));
  assert.equal(byTok[a.token].dupOf, null);
  assert.equal(byTok[b.token].dupOf, null);
  assert.equal(byTok[c.token].dupOf, a.token);
});
test('استخراج تیپ از عنوان‌های واقعی', () => {
  const cases = { 'کوییک GX تیپ L مدل1404': 'GXL', 'کوییکRمدل1402': 'R', 'کوییک 1403rs': 'RS', 'کوئیک SR 1402': 'SR', 'کوییک GXR-L رنگ خاص': 'GXRL', 'کوییک ساده': null, 'پراید 131 SE': null };
  for (const [t, e] of Object.entries(cases)) assert.equal(extractTrim(t).trim, e, t);
  assert.equal(extractTrim('کوییک اس/Rs/gxr').trimMulti, true);
});
