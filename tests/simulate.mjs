// شبیه‌سازی با «قیمت واقعیِ شناخته‌شده» (فقط برای سنجش منطق؛ این داده‌ی واقعی نیست).
// می‌پرسد: وقتی حقیقت را می‌دانیم، v1 و v2 چقدر فرصت‌های واقعی را پیدا می‌کنند و چند هشدار غلط می‌دهند؟
import { analyzeWatch } from '../lib/pricing.js';
import { legacyEvaluate } from '../lib/pricing_legacy.js';
const CUR = 1405;
const W = { year_min: 1395, year_max: 1404, discount_pct: 10, condition_mode: 'strict' };

function run(seed, sd) {
  let s = seed;
  const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const ads = [];
  for (let i = 0; i < 320; i++) {
    const year = 1398 + Math.floor(r() * 7);
    const km = Math.round((8 + r() * 120 + (CUR - year) * 6) * 1000);
    const c = r(); const cond = c < 0.4 ? 'healthy' : c < 0.85 ? 'unknown' : 'damaged';
    const truth = 1.7e9 * Math.exp(-0.06 * (CUR - year - 4) - 0.3 * (km / 1e5 - 0.6)); // مرجعِ سالمِ واقعی
    let p = truth * Math.exp(sd * g()) * (cond === 'damaged' ? 0.85 : cond === 'unknown' ? 0.97 : 1);
    let kind = 'normal';
    const u = r();
    if (cond === 'healthy' && u < 0.10) { p = truth * (0.74 + r() * 0.14); kind = 'bargain'; }         // ۱۲–۲۶٪ زیر مرجع (فرصت واقعی)
    else if (u > 0.97) { p = truth * (0.45 + r() * 0.2); kind = 'fake'; }                                 // قیمت فیک/پیش‌پرداخت
    else if (u > 0.95) { p = p * 10; kind = 'typo'; }                                                     // اشتباه تایپی
    ads.push({ token: `s${i}`, title: `کوییک ${i}`, price: Math.round(p / 1e6) * 1e6, km, year, condition: cond, created_at: String(i).padStart(5, '0'), _truth: truth, _kind: kind, _cond: cond });
  }
  // تکراری‌ها: ۳٪ آگهی‌ها دوباره منتشر می‌شوند
  const dups = ads.filter(() => r() < 0.03).map((a, j) => ({ ...a, token: `d${j}`, created_at: String(900 + j), _kind: a._kind === 'bargain' ? 'bargain-dup' : 'dup' }));
  return [...ads, ...dups];
}

const agg = { v1: { tp: 0, fn: 0, fp: 0, fakeHit: 0, dupHit: 0, alerts: 0 }, v2: { tp: 0, fn: 0, fp: 0, fakeHit: 0, dupHit: 0, alerts: 0 } };
let nBar = 0, nNormalHealthy = 0;
const brk = {}; const brkMod = {}; let nMod = 0;
for (let seed = 1; seed <= 30; seed++) {
  for (const sd of [0.05]) {
    const ads = run(seed * 97, sd);
    const A = analyzeWatch(ads, W, { cur: CUR });
    const pool = ads;
    for (const a of ads) {
      const l = legacyEvaluate(a, pool, W).isDeal === true;
      const v = A.byToken.get(a.token);
      const n2 = v.status === 'strong' || v.status === 'review';
      const bargain = a._kind === 'bargain';
      const normalHealthy = a._kind === 'normal' && a._cond === 'healthy';
      if (bargain) { nBar++; brk[v.status] = (brk[v.status] || 0) + 1; const mod = a.price > a._truth * 0.8; if (mod) { nMod++; brkMod[v.status] = (brkMod[v.status] || 0) + 1; } }
      if (normalHealthy) nNormalHealthy++;
      for (const [k, hit] of [['v1', l], ['v2', n2]]) {
        if (hit) agg[k].alerts++;
        if (bargain && hit) agg[k].tp++;
        if (bargain && !hit) agg[k].fn++;
        if (normalHealthy && hit) agg[k].fp++;
        if (a._kind === 'fake' && hit) agg[k].fakeHit++;
        if (a._kind === 'bargain-dup' && hit) agg[k].dupHit++;
        if (a._kind === 'dup' && hit) agg[k].dupHit++;
      }
    }
  }
}
const pct = (x, y) => (y ? (100 * x / y).toFixed(1) + '٪' : '—');
console.log(`۳۰ بازار مصنوعی؛ فرصت‌های واقعی=${nBar}، سالمِ عادی=${nNormalHealthy}`);
for (const k of ['v1', 'v2']) {
  const a = agg[k];
  console.log(k, `| کل هشدار=${a.alerts} | فرصت واقعی پیداشده (recall)=${pct(a.tp, nBar)} | هشدار غلط روی سالمِ عادی=${pct(a.fp, nNormalHealthy)} | هشدار روی فیک=${a.fakeHit} | هشدار روی تکراری=${a.dupHit} | دقت (precision)=${pct(a.tp, a.tp + a.fp + a.fakeHit)}`);
}

console.log('v2: وضعیت «فرصت‌های واقعی» (۱۲–۲۶٪ زیر مرجع):', JSON.stringify(brk));
console.log(`v2: فقط فرصت‌های متوسط (۱۲–۲۰٪ زیر مرجع، n=${nMod}):`, JSON.stringify(brkMod));
