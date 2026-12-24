// analyzeScoped باید برای هر آگهیِ داخل بازه دقیقاً همان خروجی analyzeWatch را بدهد (فقط کارِ بیرون از بازه حذف می‌شود).
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
const { analyzeScoped, scopedEnabled } = await import('../lib/scanner_v2.js');
const P2 = await import('../lib/pricing.js');
const P21 = await import('../lib/pricing_v21.js');

// V2.1 وزن‌ها را از «اکنون» (میلی‌ثانیه) حساب می‌کند؛ اختلاف ~1e-8 بین دو فراخوانی از رانش ساعت است، نه از منطق ⇒ مقایسه با ۴ رقم معنی‌دار
const norm = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(4)) : v)));
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const mkRows = (n) => Array.from({ length: n }, (_, i) => {
  const year = 1385 + Math.floor(rnd() * 20);
  const km = Math.round(20000 + (1404 - year) * 14000 * (0.6 + rnd()));
  const price = Math.round(Math.max(4e8, 2.2e9 - (1404 - year) * 5e7 - km * 2000) * (0.85 + rnd() * 0.3));
  return { token: `t${i}`, title: `پژو ۲۰۶ ${year}`, price, km, year, condition: rnd() < 0.7 ? 'healthy' : rnd() < 0.5 ? 'damaged' : 'unknown', created_at: new Date(Date.now() - i * 3600_000).toISOString(), notified: false };
});
const W = { year_min: 1390, year_max: 1399, condition_mode: 'lenient' };

for (const [name, P, ctx] of [['v2', P2, {}], ['v2.1', P21, { watchCreatedAt: new Date(Date.now() - 20 * 86400_000).toISOString() }]]) {
  test(`${name}: خروجی هر آگهیِ داخل بازه با analyzeWatch یکی است و بیرون از بازه ارزیابی نمی‌شود`, () => {
    const rows = mkRows(160);
    const toCheck = rows.filter((r) => !r.notified);
    const full = P.analyzeWatch(rows, W, ctx);
    const sc = analyzeScoped(P, rows, W, ctx, W, toCheck);
    let inScope = 0;
    for (const r of toCheck) {
      const f = full.byToken.get(r.token);
      const s = sc.byToken.get(r.token);
      const y = f.spec.year;
      const inRange = y != null && y >= W.year_min && y <= W.year_max;
      if (inRange) { inScope++; assert.deepEqual(norm(s), norm(f), r.token); }
      else assert.equal(s, undefined, `${r.token} نباید ارزیابی شود`);
    }
    assert.ok(inScope > 30 && inScope < toCheck.length);
    assert.equal(sc.poolSize, full.poolSize);
  });
}
test('SCAN_SCOPED=off ⇒ همان analyzeWatch کامل', () => {
  process.env.SCAN_SCOPED = 'off';
  try {
    assert.equal(scopedEnabled(), false);
    const rows = mkRows(60);
    const sc = analyzeScoped(P2, rows, W, {}, W, rows);
    assert.equal(sc.byToken.size, P2.analyzeWatch(rows, W, {}).byToken.size);
  } finally { delete process.env.SCAN_SCOPED; }
});
