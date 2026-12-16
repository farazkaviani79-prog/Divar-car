// مقایسه‌ی الگوریتم قدیمی (v1) و جدید (v2) روی اسنپ‌شات واقعی. فقط‌خواندنی؛ هیچ ارتباطی با دیتابیس ندارد.
import { loadSnapshot } from './load.mjs';
import { analyzeWatch, STATUS_FA, specOf } from '../lib/pricing.js';
import { legacyEvaluate } from '../lib/pricing_legacy.js';

const CUR = 1405;
const snap = loadSnapshot();
const M = (n) => (n == null ? '—' : Math.round(n / 1e6));
const out = [];
const log = (...a) => { console.log(...a); out.push(a.join(' ')); };

const tot = { stored: 0, legacy: 0, legacyAndStored: 0 };
const legacyToV2 = {}; const storedToV2 = {};
const dupAmongLegacy = [];
const lines = [];

for (const { watch, ads } of snap) {
  const A = analyzeWatch(ads, watch, { cur: CUR });
  const pool = ads.filter((a) => a.price != null);
  const L = new Map();
  for (const a of ads) L.set(a.token, legacyEvaluate(a, pool, watch));
  const legacyDeals = ads.filter((a) => L.get(a.token).isDeal);
  const stored = ads.filter((a) => a.is_deal);
  for (const a of legacyDeals) { const st = A.byToken.get(a.token).status; legacyToV2[st] = (legacyToV2[st] || 0) + 1; }
  tot.stored += stored.length; tot.legacy += legacyDeals.length;
  tot.legacyAndStored += stored.filter((a) => L.get(a.token).isDeal).length;

  log(`\n══ ${watch.label} (n=${ads.length}) ══`);
  log('v2 وضعیت‌ها:', JSON.stringify(A.stats), ' | ردیف‌های برازش:', A.poolSize);

  const show = (tag, list) => {
    for (const a of list) {
      const v2 = A.byToken.get(a.token);
      const l = L.get(a.token);
      
      if (tag === 'stored') storedToV2[v2.status] = (storedToV2[v2.status] || 0) + 1;
      log(`[${tag}] ${M(a.price)}م km=${a.km == null ? '?' : a.km / 1000}k y=${a.year ?? '?'} c=${a.condition ?? 'null'} «${a.title.slice(0, 26)}» v1med=${M(l.med)} → v2=${STATUS_FA[v2.status]} ref=${M(v2.ref)} z=${v2.z?.toFixed(1)} conf=${v2.confidence.toFixed(2)} | ${v2.reasons[0]?.slice(0, 70) ?? ''}`);
    }
  };
  log('-- دیل‌های ذخیره‌شده‌ی قدیمی --'); show('stored', stored);
  log('-- دیل‌های بازتولیدشده با v1 روی استخر فعلی (غیر از ذخیره‌شده‌ها) --');
  show('legacy', legacyDeals.filter((a) => !a.is_deal));

  log('-- فرصت‌های v2 (قوی/بررسی) --');
  for (const a of ads) {
    const v = A.byToken.get(a.token);
    if (v.status === 'strong' || v.status === 'review')
      log(`[v2:${STATUS_FA[v.status]}] ${M(a.price)}م ref=${M(v.ref)} (${Math.round(v.pctBelow * 100)}٪) z=${v.z.toFixed(1)} conf=${v.confidence.toFixed(2)} n=${v.nComps} km=${a.km == null ? '?' : a.km / 1000}k y=${v.spec.year}(${v.spec.yearSrc}) c=${a.condition} «${a.title.slice(0, 22)}» v1=${L.get(a.token).isDeal ? 'دیل' : L.get(a.token).skipped ? 'رد:' + L.get(a.token).skipped : 'نه'}`);
  }

  // مشکوک‌ها بر اساس دلیل
  const susp = {};
  for (const a of ads) { const v = A.byToken.get(a.token); if (v.status === 'suspicious') { const k = v.reasons[0].slice(0, 40); susp[k] = (susp[k] || 0) + 1; } }
  log('-- مشکوک‌ها --', JSON.stringify(susp));
  const ins = {};
  for (const a of ads) { const v = A.byToken.get(a.token); if (v.status === 'insufficient') { const k = v.reasons[0].slice(0, 45); ins[k] = (ins[k] || 0) + 1; } }
  log('-- اطلاعات ناکافی --', JSON.stringify(ins));

  // کالیبراسیون: روی آگهی‌های تمیز (غیرمشکوک، دارای مرجع) سهم z≤-1.645 باید نزدیک ۵٪ باشد
  const clean = ads.map((a) => A.byToken.get(a.token)).filter((v) => v.z != null && v.status !== 'suspicious');
  const tail = clean.filter((v) => v.z <= -1.645).length, tail1 = clean.filter((v) => v.z <= -1).length;
  log(`-- کالیبراسیون z: n=${clean.length}  P(z≤-1.645)=${(tail / clean.length * 100).toFixed(1)}٪ (انتظار ≈۵٪)  P(z≤-1)=${(tail1 / clean.length * 100).toFixed(1)}٪ (انتظار ≈۱۶٪)`);

  // پایداری: ۲۰٪ مقایسه‌شونده‌ها را تصادفی حذف کن (۲۰ بار)؛ چند درصد از فرصت‌ها/دیل‌ها وضعیتشان را حفظ می‌کنند؟
  let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const base2 = new Set(ads.filter((a) => ['strong', 'review'].includes(A.byToken.get(a.token).status)).map((a) => a.token));
  const base1 = new Set(legacyDeals.map((a) => a.token));
  let keep2 = 0, tot2 = 0, keep1 = 0, tot1 = 0;
  for (let r = 0; r < 20; r++) {
    const drop = new Set(ads.filter((a) => !base2.has(a.token) && !base1.has(a.token) && rnd() < 0.2).map((a) => a.token));
    const sub = ads.filter((a) => !drop.has(a.token));
    const B = analyzeWatch(sub, watch, { cur: CUR });
    const subPool = sub.filter((a) => a.price != null);
    for (const t of base2) { tot2++; if (['strong', 'review'].includes(B.byToken.get(t)?.status)) keep2++; }
    for (const t of base1) { tot1++; if (legacyEvaluate(ads.find((a) => a.token === t), subPool, watch).isDeal) keep1++; }
  }
  log(`-- پایداری با حذف تصادفی ۲۰٪ مقایسه‌شونده‌ها: v1 ${tot1 ? (keep1 / tot1 * 100).toFixed(0) : '—'}٪ | v2 ${tot2 ? (keep2 / tot2 * 100).toFixed(0) : '—'}٪`);

  // تکراری‌ها بین دیل‌های قدیمی
  for (const a of legacyDeals) if (A.byToken.get(a.token).flags.includes('duplicate')) dupAmongLegacy.push(a.token);

  // مقایسه‌ی توزیع تخفیف: چند آگهی v1 «زیر میانه ≥۱۰٪» می‌دانست (بدون فیلتر وضعیت) و v2 چند تا؟
  let v1attr = 0, v2attr = 0;
  for (const a of ads) { const l = L.get(a.token); if (l.med && l.pctBelow >= 10) v1attr++; const v = A.byToken.get(a.token); if (v.pctBelow != null && v.pctBelow >= .1) v2attr++; }
  log(`-- آگهی‌هایی که «≥۱۰٪ زیر مرجع» حساب شدند (بدون فیلتر شرایط): v1=${v1attr}  v2=${v2attr}`);
}
log('\n══ جمع کل ══');
log(`دیل‌های ذخیره‌شده: ${tot.stored} | بازتولید v1 روی استخر فعلی: ${tot.legacy} | اشتراک: ${tot.legacyAndStored}`);
log('وضعیت v2 برای دیل‌های ذخیره‌شده:', JSON.stringify(storedToV2));
log('وضعیت v2 برای دیل‌های v1 بازتولیدشده روی استخر فعلی:', JSON.stringify(legacyToV2));
log('دیل‌های v1 که تکراری‌اند:', dupAmongLegacy.length);
