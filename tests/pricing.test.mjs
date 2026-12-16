import test from 'node:test';
import assert from 'node:assert/strict';
import { specOf, titleYear, analyzeWatch, estimateReference, preparePool, CFG } from '../lib/pricing.js';
import { legacyEvaluate } from '../lib/pricing_legacy.js';

const CUR = 1405;
const W = { id: 1, year_min: 1390, year_max: 1404, discount_pct: 10, condition_mode: 'strict' };
let seq = 0;
const ad = (o) => ({ token: `t${seq++}`, title: 'کوییک', price: 1.6e9, km: 60000, year: 1401, condition: 'healthy', created_at: String(seq).padStart(6, '0'), ...o });

// بازار مصنوعی با قیمت واقعیِ شناخته‌شده: ln p = ln 1.7e9 − 0.06·(سن−4) − 0.25·(km/1e5−0.6) + نویز
function market(n, seed = 7, sd = 0.04) {
  let s = seed;
  const r = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const ads = [];
  for (let i = 0; i < n; i++) {
    const year = 1398 + Math.floor(r() * 6);
    const km = Math.round((10 + r() * 130 + (CUR - year) * 5) * 1000);
    const truth = 1.7e9 * Math.exp(-0.06 * (CUR - year - 4) - 0.25 * (km / 1e5 - 0.6));
    ads.push(ad({ year, km, price: Math.round((truth * Math.exp(sd * gauss())) / 1e6) * 1e6, _truth: truth, title: `کوییک ${i}` }));
  }
  return ads;
}

test('استخراج سال از عنوان', () => {
  assert.equal(titleYear('پراید 131 مدل 95', CUR).year, 1395);
  assert.equal(titleYear('کوییک gxr 404 پارس', CUR).year, 1404);
  assert.equal(titleYear('کوییک S استاندارد 85 گانه', CUR).year, null); // ۸۵ استاندارد گاز است نه سال
  assert.equal(titleYear('کوییک /sr/ گانه85', CUR).year, null);
  assert.equal(titleYear('پراید85141 سرحال', CUR).year, null);
  assert.equal(titleYear('کوییک1402s', CUR).year, 1402);
  assert.equal(titleYear('پراید ۹۵', CUR).year, 1395); // رقم فارسی
  assert.equal(titleYear('کوییک 27تا کار', CUR).year, null);
});

test('سال آینده‌ی معتبر: ۱۴۰۵ سال جاری است، نه آینده', () => {
  assert.equal(specOf(ad({ year: 1405, km: 0 }), W, CUR).year, 1405);
  assert.equal(specOf(ad({ year: 1407, km: 0 }), W, CUR).yearSrc, null);
});

test('کارکرد: صفر روی ماشین قدیمی = نامعلوم؛ صفر روی ماشین نو = نو', () => {
  const old = specOf(ad({ year: 1385, km: 0 }), W, CUR);
  assert.equal(old.km, null);
  assert.ok(old.flags.includes('s:km_unknown'));
  const nw = specOf(ad({ year: 1405, km: 0 }), W, CUR);
  assert.equal(nw.usage, 'new');
});

test('کارکرد ۵۷۹ هزار برای مدل ۸۵ عادی است؛ ۴ هزار غیرواقعی', () => {
  const w85 = { year_min: 1385, year_max: 1385 };
  assert.ok(!specOf(ad({ year: 1385, km: 579000 }), w85, CUR).flags.some((f) => f.startsWith('h:')));
  assert.ok(specOf(ad({ year: 1385, km: 4000 }), w85, CUR).flags.includes('h:km_implausible'));
});

test('تناقض سال: ثبت‌شده ۱۳۸۵ ولی عنوان «مدل ۸۸»', () => {
  assert.ok(specOf(ad({ year: 1385, title: 'پراید مدل 88' }), W, CUR).flags.includes('h:year_conflict'));
});

test('سهمیه/بیعانه قیمت خودرو نیست', () => {
  assert.ok(specOf(ad({ title: 'فروش سهمیه کوییک' }), W, CUR).flags.includes('h:non_car'));
});

test('تکراری: همان قیمت/کارکرد/سال؛ اصل = قدیمی‌ترین (یا اولین با وضعیت خوانده‌شده)', () => {
  const a = ad({ price: 1.5e9, km: 70000, condition: null });
  const b = ad({ price: 1.5e9, km: 70000, condition: 'healthy' });
  const c = ad({ price: 1.5e9, km: 71000 });
  const { list } = preparePool([a, b, c], W, { cur: CUR });
  const byTok = Object.fromEntries(list.map((x) => [x.token, x]));
  assert.equal(byTok[a.token].dupOf, b.token);
  assert.equal(byTok[b.token].dupOf, null);
  assert.equal(byTok[c.token].dupOf, null);
});

test('دو ماشین صفرِ هم‌قیمت با عنوان متفاوت تکراری نیستند', () => {
  const a = ad({ price: 2e9, km: 0, year: 1405, title: 'کوییک S صفر' });
  const b = ad({ price: 2e9, km: 0, year: 1405, title: 'کوییک GX صفر' });
  const { list } = preparePool([a, b], W, { cur: CUR });
  assert.ok(list.every((x) => !x.dupOf));
});

test('خطای فاحش (۱۰× یا قیمت میلیاردی) از مرجع بیرون می‌ماند و خودش مشکوک می‌شود', () => {
  const m = market(80);
  const bad = ad({ year: 1401, km: 50000, price: 1.9e10, title: 'تایپی' });
  const A = analyzeWatch([...m, bad], W, { cur: CUR });
  assert.equal(A.byToken.get(bad.token).status, 'suspicious');
  assert.ok(A.byToken.get(bad.token).flags.includes('bad_price'));
});

test('مرجع در برابر آلودگی مقاوم است', () => {
  const m = market(120);
  const target = ad({ year: 1401, km: 60000, price: 1.6e9, title: 'هدف' });
  const clean = estimateReference(preparePool([...m, target], W, { cur: CUR }).list.find((x) => x.token === target.token), preparePool([...m, target], W, { cur: CUR }).list.filter((x) => x.token !== target.token && x.fitOk));
  // ۱۰٪ آلودگیِ متوسط (قیمت‌های ۳۰٪ بالا/پایین که از فیلتر خطای فاحش رد می‌شوند)
  const dirty = m.map((a, i) => (i % 10 === 0 ? { ...a, price: a.price * (i % 20 === 0 ? 0.7 : 1.35) } : a));
  const P = preparePool([...dirty, target], W, { cur: CUR });
  const est = estimateReference(P.list.find((x) => x.token === target.token), P.list.filter((x) => x.token !== target.token && x.fitOk));
  assert.ok(Math.abs(est.ref / clean.ref - 1) < 0.03, `ref moved ${(est.ref / clean.ref - 1) * 100}%`);
});

test('نمونه‌ی کم ⇒ مرجع قطعی نمی‌دهد', () => {
  const few = market(4);
  const t = ad({ year: 1401, km: 60000, price: 1.2e9 });
  const A = analyzeWatch([...few, t], W, { cur: CUR });
  assert.equal(A.byToken.get(t.token).status, 'insufficient');
  assert.equal(A.byToken.get(t.token).ref, null);
});

test('سال نامشخص ⇒ اطلاعات ناکافی (نه مقایسه‌ی بی‌قیدوشرط)', () => {
  const m = market(80);
  const t = ad({ year: null, title: 'کوییک', km: 60000, price: 1.0e9 });
  assert.equal(analyzeWatch([...m, t], W, { cur: CUR }).byToken.get(t.token).status, 'insufficient');
});

test('وضعیت بدنه: strict+نامشخص ⇒ ناکافی؛ آسیب‌دیده ⇒ بدون فرصت', () => {
  const m = market(150, 7, 0.06);
  const cheap = (cond) => ad({ year: 1401, km: 60000 + 500 * (seq % 3), price: 1.5e9, condition: cond, title: 'هدف ' + cond });
  const u = cheap('unknown'), d = cheap('damaged'), h = cheap('healthy');
  const A = analyzeWatch([...m, u, d, h], W, { cur: CUR });
  assert.equal(A.byToken.get(u.token).status, 'insufficient');
  assert.equal(A.byToken.get(d.token).status, 'none');
  assert.ok(['strong', 'review', 'suspicious'].includes(A.byToken.get(h.token).status));
  const L = analyzeWatch([...m, u], { ...W, condition_mode: 'lenient' }, { cur: CUR });
  assert.notEqual(L.byToken.get(u.token).status, 'strong'); // نامشخص هرگز «قوی» نمی‌شود
});

test('اثر کارکرد و سال: ماشینِ پرکارکردتر نباید به‌خاطر ارزان‌تر بودن فرصت شود', () => {
  const m = market(200);
  // قیمتِ منطقیِ ماشین با ۱۸۰ هزار km ≈ ۱۵٪ کمتر از ۶۰ هزار
  const t = ad({ year: 1401, km: 180000, price: Math.round(1.6e9 * 0.88 / 1e6) * 1e6, title: 'پرکارکرد' });
  const A = analyzeWatch([...m, t], W, { cur: CUR });
  assert.ok(!['strong', 'review'].includes(A.byToken.get(t.token).status), JSON.stringify(A.byToken.get(t.token).reasons));
  // در حالی که v1 (میانه‌ی ساده) آن را «دیل» می‌داند
  const L = legacyEvaluate(t, [...m, t], W);
  assert.equal(L.isDeal, true);
});

test('هر خروجی همه‌ی فیلدهای لازم را دارد', () => {
  const m = market(100);
  const t = ad({ year: 1401, km: 60000, price: 1.3e9 });
  const v = analyzeWatch([...m, t], W, { cur: CUR }).byToken.get(t.token);
  for (const k of ['price', 'ref', 'diff', 'pctBelow', 'nComps', 'confidence', 'reasons', 'status', 'z', 'sigma'])
    assert.ok(k in v, k);
  assert.ok(v.reasons.length > 0);
});

test('سقف قیمت دستی حفظ می‌شود', () => {
  const m = market(150, 7, 0.06);
  const t = ad({ year: 1401, km: 60000, price: 1.5e9 });
  const A = analyzeWatch([...m, t], { ...W, max_price: 1.0e9 }, { cur: CUR });
  assert.equal(A.byToken.get(t.token).status, 'none');
});
