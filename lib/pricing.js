// موتور قیمت‌گذاری نسخه‌ی ۲ (v2) — «ماشین‌یاب دیوار»
//
// ماژول خالص (بدون دیتابیس/شبکه): ورودی = آگهی‌های یک دیده‌بان، خروجی = تحلیل هر آگهی.
// الگوریتم و دلیل هر انتخاب در docs/PRICING_V2.md توضیح داده شده است.
//
// خلاصه:
//  ۱) استخراج مشخصات (سال از عنوان، کارکرد، گیربکس، بدنه، سوخت) + پرچم‌های مشکوک
//  ۲) پاک‌سازی استخر: تکراری‌ها، قیمت‌های غیرواقعی (خطای فاحش)، قیمت‌هایی که قیمت ماشین نیستند
//  ۳) جداسازی «صفر/نو» از «کارکرده» (دو بازار متفاوت)
//  ۴) قیمت مرجع = رگرسیون مقاوم (Huber) روی ln(قیمت) با سال، کارکرد، گیربکس و وضعیت بدنه
//     و در صورت کمبود داده: میانه‌ی وزنی همسایه‌ها؛ و در نبود هر دو: «مرجع ندارد»
//  ۵) عدم‌قطعیت: σ بازار (MAD باقی‌مانده‌ها) و SE مرجع → z-score → وضعیت
import { fmtToman, fmtNum } from './persian.js';

export const PRICING_VERSION = 'v2';

export const STATUS = {
  STRONG: 'strong',
  REVIEW: 'review',
  INSUFFICIENT: 'insufficient',
  SUSPICIOUS: 'suspicious',
  NONE: 'none',
};
export const STATUS_FA = {
  strong: 'فرصت قوی',
  review: 'فرصت قابل بررسی',
  insufficient: 'اطلاعات ناکافی',
  suspicious: 'مشکوک',
  none: 'بدون فرصت',
};
export const STATUS_ICON = { strong: '🟢', review: '🟡', insufficient: '⚪️', suspicious: '🔴', none: '' };

// آستانه‌ها — هرکدام مبنای آماری دارد (توضیح در docs/PRICING_V2.md)
export const CFG = {
  Z_STRONG: 1.645, // ۹۵٪ یک‌طرفه
  Z_REVIEW: 1.0, // ≈۸۴٪ یک‌طرفه
  Z_SUSPICIOUS: 3.5, // قاعده‌ی z اصلاح‌شده‌ی Iglewicz–Hoaglin
  RATIO_SUSPICIOUS: 0.5, // همان قاعده‌ی v1 (زیر نصفِ مرجع)
  GROSS_LO: 0.25, // قیمت زیر ۰٫۲۵× یا بالای ۴× میانه‌ی بازار = اشتباه تایپی / غیرواقعی
  GROSS_HI: 4,
  MIN_FIT_ROWS: 12, // کف تعداد ردیف برای رگرسیون
  MIN_NEFF: 8, // کف «تعداد مؤثر» (Kish)
  MIN_NEIGHBORS: 5, // کف همسایه برای روش جایگزین
  SIGMA_FLOOR: 0.03, // کف پراکندگی (جلوگیری از اطمینان کاذب)
  SIGMA_SUSPICIOUS_FLOOR: 0.08, // برای «مشکوک»: ناهمگنیِ مدل‌نشده (تیپ/آپشن/چانه) حداقل ۸٪ فرض می‌شود تا بازار یک‌دست، هر تخفیفِ معقول را «فیک» نکند
  CONF_STRONG: 0.5,
  CONF_MIN: 0.25,
  KM_PER_YEAR_SOFT: 60000,
  KM_PER_YEAR_HARD: 120000,
  NEW_KM_MAX: 500,
};

// ───────────────────────── ابزار عددی ─────────────────────────
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function mad(a) {
  const m = median(a);
  return m == null ? null : median(a.map((x) => Math.abs(x - m)));
}
function wMedian(vals, ws) {
  const idx = vals.map((_, i) => i).sort((i, j) => vals[i] - vals[j]);
  const tot = ws.reduce((s, x) => s + x, 0);
  let acc = 0;
  for (const i of idx) {
    acc += ws[i];
    if (acc >= tot / 2) return vals[i];
  }
  return vals[idx[idx.length - 1]];
}

function invert(M) {
  const n = M.length;
  const A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f) for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j];
    }
  }
  return A.map((r) => r.slice(n));
}

function wls(X, y, w) {
  const p = X[0].length;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const wi = w[i];
    for (let j = 0; j < p; j++) {
      b[j] += wi * X[i][j] * y[i];
      for (let k = 0; k < p; k++) A[j][k] += wi * X[i][j] * X[i][k];
    }
  }
  for (let j = 0; j < p; j++) A[j][j] += 1e-9;
  const inv = invert(A);
  if (!inv) return null;
  const beta = inv.map((row) => row.reduce((s, v, k) => s + v * b[k], 0));
  return { beta, inv };
}

// رگرسیون وزنی با وزن‌های Huber (IRLS)
function huberFit(X, y, w0) {
  let w = w0.slice();
  let f = wls(X, y, w);
  if (!f) return null;
  for (let it = 0; it < 30; it++) {
    const res = y.map((yi, i) => yi - X[i].reduce((s, v, j) => s + v * f.beta[j], 0));
    const s = Math.max(1.4826 * mad(res), CFG.SIGMA_FLOOR);
    const hw = res.map((r) => {
      const u = Math.abs(r) / (1.345 * s);
      return u <= 1 ? 1 : 1 / u;
    });
    w = w0.map((x, i) => x * hw[i]);
    const nf = wls(X, y, w);
    if (!nf) return null;
    const delta = Math.max(...nf.beta.map((b, j) => Math.abs(b - f.beta[j])));
    f = nf;
    if (delta < 1e-7) break;
  }
  const res = y.map((yi, i) => yi - X[i].reduce((s, v, j) => s + v * f.beta[j], 0));
  const sigma = Math.max(1.4826 * mad(res), CFG.SIGMA_FLOOR);
  const sw = w.reduce((s, x) => s + x, 0);
  const sw2 = w.reduce((s, x) => s + x * x, 0);
  return { beta: f.beta, inv: f.inv, sigma, nEff: (sw * sw) / sw2 };
}

// ───────────────────────── تاریخ شمسی و متن ─────────────────────────
const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';
export function normText(s) {
  return String(s ?? '')
    .replace(/[۰-۹]/g, (d) => FA.indexOf(d))
    .replace(/[٠-٩]/g, (d) => AR.indexOf(d))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[‌‎‏]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function currentJalaliYear(now = new Date()) {
  try {
    const y = parseInt(new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { year: 'numeric' }).format(now), 10);
    if (y > 1300 && y < 1600) return y;
  } catch {}
  const g = now.getFullYear();
  const beforeNowruz = now.getMonth() < 2 || (now.getMonth() === 2 && now.getDate() < 21);
  return g - 621 - (beforeNowruz ? 1 : 0);
}

const validYear = (y, cur) => Number.isFinite(y) && y >= 1340 && y <= cur + 1;

function toYear(tok) {
  const n = Number(tok);
  if (tok.length === 4) return n;
  if (tok.length === 3 && n >= 400 && n <= 409) return 1000 + n; // «۴۰۴» → ۱۴۰۴
  if (tok.length === 2) return n >= 50 ? 1300 + n : 1400 + n;
  return null;
}

// سال از عنوان. strong = «مدل ۹۵» یا چهاررقمی؛ weak = عدد دو رقمی ۷۰–۹۹ یا ۴۰۰–۴۰۵ تنها
export function titleYear(t, cur) {
  t = normText(t);
  let m;
  const reStrong = /(?:مدل|سال)\s*(\d{2,4})(?!\d)/g;
  while ((m = reStrong.exec(t))) {
    const y = toYear(m[1]);
    if (validYear(y, cur)) return { year: y, strength: 'strong' };
  }
  const re4 = /(?<!\d)(1[34]\d{2})(?!\d)/g;
  while ((m = re4.exec(t))) {
    if (validYear(+m[1], cur)) return { year: +m[1], strength: 'strong' };
  }
  const reWeak = /(?<!\d)(\d{2}|40[0-5])(?!\d)/g;
  while ((m = reWeak.exec(t))) {
    const before = t.slice(0, m.index);
    const after = t.slice(m.index + m[1].length);
    if (/استاندارد\s*$/.test(before) || /گانه\s*$/.test(before)) continue;
    if (/^\s*(?:گانه|هزار|تا\b|کار)/.test(after)) continue;
    if (m[1].length === 2 && (+m[1] < 70 || +m[1] > 99)) continue;
    const y = toYear(m[1]);
    if (validYear(y, cur)) return { year: y, strength: 'weak' };
  }
  return { year: null, strength: null };
}

const RE_NON_CAR = /سهمیه|بیعانه|ودیعه|پیش\s?پرداخت|پیش\s?قسط|فروش\s?حواله/;
const RE_SWAP = /معاوضه/;
const RE_LATER =
  /تحویل\s*(?:روز|بروز|ب\s*روز|اسفند|بهمن|دی\b|آذر|اذر|آبان|مهر|شهریور|مرداد|تیر|خرداد|اردیبهشت|فروردین|\d)/;
const RE_NEWWORD = /صفر|خشک/;

// ───────────────────────── مشخصات آگهی ─────────────────────────
// ad: {token,title,price,km,year,condition}  — watch: ردیف دیده‌بان (برای استنتاج سال در دیده‌بان تک‌سال)
export function specOf(ad, watch = {}, cur = currentJalaliYear()) {
  const t = normText(ad.title);
  const ty = titleYear(t, cur);
  const flags = []; // پرچم‌های سخت (hard) و نرم (soft) با پیشوند h: / s:

  let year = null;
  let yearSrc = null;
  if (validYear(ad.year, cur)) {
    year = ad.year;
    yearSrc = 'ad';
  } else if (ty.year) {
    year = ty.year;
    yearSrc = 'title';
  } else if (watch.year_min && watch.year_min === watch.year_max) {
    year = watch.year_min;
    yearSrc = 'watch';
    flags.push('s:year_inferred');
  }
  if (yearSrc === 'ad' && ty.strength === 'strong' && Math.abs(ty.year - year) >= 2) flags.push('h:year_conflict');

  let age = year != null ? Math.max(0, cur - year) : null;

  let km = ad.km == null || ad.km < 0 ? null : Number(ad.km);
  if (km === 0) {
    const looksNew = age == null ? RE_NEWWORD.test(t) : age <= 2;
    if (!looksNew) {
      km = null; // کیلومتر صفر روی ماشین قدیمی یعنی کارکرد وارد نشده
      flags.push('s:km_unknown');
    }
  }
  if (km == null && !flags.includes('s:km_unknown')) flags.push('s:km_unknown');

  const usage = km != null && km <= CFG.NEW_KM_MAX && (age == null || age <= 2) ? 'new' : 'used';

  // ماشینِ صفرِ بدون سال: سال جاری (در بازار صفر، سال اثر کمی دارد؛ ولی پرچم نرم می‌خورد)
  if (year == null && usage === 'new') {
    year = cur;
    yearSrc = 'new';
    age = 0;
    flags.push('s:year_inferred');
  }

  if (usage === 'used' && km != null && age != null) {
    const per = km / Math.max(age, 1);
    if ((age >= 4 && km <= 5000) || per > CFG.KM_PER_YEAR_HARD) flags.push('h:km_implausible');
    else if (per > CFG.KM_PER_YEAR_SOFT || (age >= 5 && per < 2000)) flags.push('s:km_unusual');
  }

  if (RE_NON_CAR.test(t)) flags.push('h:non_car');
  if (RE_SWAP.test(t)) flags.push('s:swap');
  if (RE_LATER.test(t)) flags.push('s:delivery_later');

  const gear = /اتومات|اتوماتیک|پلاس|plus|amt/i.test(t)
    ? 'auto'
    : /دنده\s?ای|دنده\s?ایی|دستی|\bmt\b|manual/i.test(t)
    ? 'manual'
    : null;
  const body = /تاکسی/.test(t) ? 'taxi' : /وانت/.test(t) ? 'pickup' : /هاچ|\b111\b/.test(t) ? 'hatch' : null;
  const fuel = /دوگانه|cng|گاز\s?سوز/i.test(t) ? 'dual' : null;

  const cond = ad.condition === 'healthy' ? 'healthy' : ad.condition === 'damaged' ? 'damaged' : 'unknown';
  if (ad.condition == null) flags.push('s:condition_unread');

  return { t, year, yearSrc, titleYear: ty, km, age, usage, gear, body, fuel, cond, flags };
}

const compat = (a, b) => (a.body === b.body ? 1 : 0.5) * (a.fuel === b.fuel ? 1 : 0.75);

// ───────────────────────── آماده‌سازی استخر ─────────────────────────
export function preparePool(ads, watch = {}, ctx = {}) {
  const cur = ctx.cur ?? currentJalaliYear(ctx.now ?? new Date());
  const list = ads
    .filter((a) => a.price != null && Number(a.price) > 0)
    .map((a, i) => ({
      i,
      ad: a,
      token: a.token ?? `#${i}`,
      price: Number(a.price),
      spec: specOf(a, watch, cur),
      dupOf: null,
      bad: false,
    }));
  list.sort((x, y) => (x.ad.created_at || '').localeCompare(y.ad.created_at || '') || x.i - y.i); // قدیمی‌تر = اصل

  // تکراری: هم‌قیمت + هم‌کارکرد + هم‌سال. برای ماشین‌های صفر (کارکرد بی‌اطلاعات) عنوان هم باید یکی باشد.
  // اصل = قدیمی‌ترین آگهی‌ای که وضعیت بدنه‌اش خوانده شده؛ اگر هیچ‌کدام نداشت، قدیمی‌ترین.
  const groups = new Map();
  for (const it of list) {
    const { km, year, t, usage } = it.spec;
    const key = [it.price, km ?? 'n', year ?? 'n', km == null || usage === 'new' ? t : ''].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const canon = g.find((x) => x.ad.condition != null) || g[0];
    for (const x of g) if (x !== canon) x.dupOf = canon.token;
  }

  // خطای فاحش: نسبت به میانه‌ی بازارِ هم‌گروه (نو/کارکرده)
  for (const seg of ['new', 'used']) {
    const g = list.filter((x) => !x.dupOf && x.spec.usage === seg);
    if (g.length < 10) continue;
    const m = median(g.map((x) => x.price));
    for (const x of g) if (x.price < m * CFG.GROSS_LO || x.price > m * CFG.GROSS_HI) x.bad = true;
  }
  for (const it of list) {
    it.hard = it.spec.flags.filter((f) => f.startsWith('h:'));
    it.fitOk =
      !it.dupOf && !it.bad && !it.hard.length && it.spec.year != null && it.spec.km != null;
  }
  return { cur, list };
}

// ───────────────────────── مرجع قیمت ─────────────────────────
const COLS = [
  { name: 'year', get: (s, c) => s.year - c.year },
  { name: 'km', get: (s, c) => s.km / 1e5 - c.km },
  { name: 'auto', get: (s) => (s.gear === 'auto' ? 1 : 0), dummy: true },
  { name: 'dmg', get: (s) => (s.cond === 'damaged' ? 1 : 0), dummy: true },
  { name: 'unk', get: (s) => (s.cond === 'unknown' ? 1 : 0), dummy: true },
];

function varies(vals, dummy) {
  if (dummy) {
    const ones = vals.filter((v) => v === 1).length;
    return ones >= 3 && vals.length - ones >= 3;
  }
  const m = median(vals);
  return vals.filter((v) => Math.abs(v - m) > 1e-9).length >= 3;
}

// بازگشت: {ref, se, sigma, n, nEff, method, used[], note}
export function estimateReference(target, rows) {
  const ts = target.spec;
  const pool = rows.filter((r) => r.token !== target.token && r.token !== target.dupOf && r.spec.usage === ts.usage);
  if (ts.year == null) return { ref: null, why: 'سال خودرو نامشخص است' };

  const yrs = pool.map((r) => r.spec.year);
  if (pool.length && (ts.year < Math.min(...yrs) || ts.year > Math.max(...yrs)))
    return { ref: null, why: 'سالِ این خودرو بیرون از بازه‌ی آگهی‌های مقایسه است' };

  // انتخاب ستون‌هایی که در داده تغییر می‌کنند
  const cols = COLS.filter((c) => {
    const vals = pool.map((r) => c.get(r.spec, { year: 0, km: 0 }));
    return pool.length >= CFG.MIN_FIT_ROWS && varies(vals, c.dummy);
  });
  const ctr = {
    year: pool.length ? pool.reduce((s, r) => s + r.spec.year, 0) / pool.length : 0,
    km: pool.length ? pool.reduce((s, r) => s + r.spec.km / 1e5, 0) / pool.length : 0,
  };
  const p = cols.length + 1;

  if (pool.length >= Math.max(CFG.MIN_FIT_ROWS, 4 * p)) {
    const X = pool.map((r) => [1, ...cols.map((c) => c.get(r.spec, ctr))]);
    const y = pool.map((r) => Math.log(r.price));
    const w0 = pool.map((r) => compat(ts, r.spec));
    const f = huberFit(X, y, w0);
    if (f && f.nEff >= CFG.MIN_NEFF) {
      // کارکرد نامشخص هدف: با میانه‌ی همان سال‌ها جایگزین و عدم‌قطعیتش به واریانس افزوده می‌شود
      let kmImp = false;
      let extraVar = 0;
      const spec0 = { ...ts };
      const kmIdx = cols.findIndex((c) => c.name === 'km');
      if (spec0.km == null && kmIdx >= 0) {
        const near = pool.filter((r) => Math.abs(r.spec.year - ts.year) <= 1);
        const kms = (near.length >= 5 ? near : pool).map((r) => r.spec.km);
        spec0.km = median(kms);
        const sd = 1.4826 * mad(kms);
        extraVar = (f.beta[kmIdx + 1] * (sd / 1e5)) ** 2;
        kmImp = true;
      } else if (spec0.km == null) {
        spec0.km = 0;
      }
      const x0 = [1, ...cols.map((c) => c.get(spec0, ctr))];
      const mu = x0.reduce((s, v, j) => s + v * f.beta[j], 0);
      const lev = x0.reduce((s, v, j) => s + v * f.inv[j].reduce((a, b, k) => a + b * x0[k], 0), 0);
      const se = Math.sqrt(f.sigma * f.sigma * lev + extraVar);
      return {
        ref: Math.exp(mu),
        lnRef: mu,
        se,
        sigma: f.sigma,
        n: pool.length,
        nEff: f.nEff,
        method: 'huber',
        used: cols.map((c) => c.name),
        kmImputed: kmImp,
      };
    }
  }

  // روش جایگزین: میانه‌ی وزنیِ همسایه‌ها
  const nb = pool.filter((r) => {
    if (Math.abs(r.spec.year - ts.year) > 1) return false;
    if (ts.cond !== 'damaged' && r.spec.cond === 'damaged') return false;
    if (ts.km != null && ts.usage === 'used' && r.spec.km != null) {
      const lo = ts.km * 0.5 - 10000;
      const hi = ts.km * 1.5 + 10000;
      if (r.spec.km < lo || r.spec.km > hi) return false;
    }
    return true;
  });
  if (nb.length >= CFG.MIN_NEIGHBORS) {
    const lp = nb.map((r) => Math.log(r.price));
    const w = nb.map((r) => compat(ts, r.spec));
    const mu = wMedian(lp, w);
    const sigma = Math.max(1.4826 * mad(lp), CFG.SIGMA_FLOOR);
    return {
      ref: Math.exp(mu),
      lnRef: mu,
      se: (1.2533 * sigma) / Math.sqrt(nb.length),
      sigma,
      n: nb.length,
      nEff: nb.length,
      method: 'neighbors',
      used: ['year±1', 'km±50%'],
    };
  }
  return { ref: null, why: `آگهی مشابه کافی نیست (${fmtNum(nb.length)} از حداقل ${fmtNum(CFG.MIN_NEIGHBORS)})` };
}

// ───────────────────────── ارزیابی یک آگهی ─────────────────────────
const FLAG_FA = {
  duplicate: 'آگهی تکراری (هم‌قیمت و هم‌کارکرد با آگهیِ قدیمی‌تر)',
  bad_price: 'قیمت با بازار هم‌ردیف نیست (احتمال اشتباه تایپی یا قیمت غیرواقعی)',
  non_car: 'قیمت احتمالاً سهمیه/بیعانه/پیش‌پرداخت است، نه قیمت خودرو',
  year_conflict: 'سالِ ثبت‌شده با سالِ عنوان نمی‌خواند',
  km_implausible: 'کارکرد با سن خودرو جور نیست',
  km_unknown: 'کارکرد نامشخص',
  km_unusual: 'کارکرد غیرعادی نسبت به سن',
  year_inferred: 'سال در آگهی نیامده و حدس زده شده',
  swap: 'آگهی معاوضه است (قیمت ممکن است واقعی نباشد)',
  delivery_later: 'تحویل در آینده (قیمت ممکن است پیش‌فروش باشد)',
  condition_unread: 'وضعیت بدنه هنوز خوانده نشده',
};
const flagName = (f) => f.slice(2);

export function evaluateOne(item, rows, watch = {}) {
  const s = item.spec;
  const mode = watch.condition_mode || 'strict';
  const d = (watch.discount_pct ?? 10) / 100;
  const tau = -Math.log(1 - d);
  const reasons = [];
  const out = {
    token: item.token,
    version: PRICING_VERSION,
    price: item.price,
    ref: null,
    diff: null,
    pctBelow: null,
    nComps: 0,
    nEff: null,
    confidence: 0,
    sigma: null,
    z: null,
    method: null,
    status: STATUS.NONE,
    score: 0,
    flags: s.flags.map(flagName),
    reasons,
    spec: { year: s.year, yearSrc: s.yearSrc, km: s.km, usage: s.usage, cond: s.cond, gear: s.gear },
  };
  const finish = (status) => {
    out.status = status;
    return out;
  };

  // ۱) رد/برچسب‌های سخت
  if (item.dupOf) {
    out.flags.push('duplicate');
    reasons.push(FLAG_FA.duplicate);
    return finish(STATUS.SUSPICIOUS);
  }
  if (item.hard.length) {
    for (const h of item.hard) reasons.push(FLAG_FA[flagName(h)]);
    return finish(STATUS.SUSPICIOUS);
  }
  if (item.bad) {
    out.flags.push('bad_price');
    reasons.push(FLAG_FA.bad_price);
    return finish(STATUS.SUSPICIOUS);
  }

  // ۲) مرجع
  const est = estimateReference(item, rows);
  const capOk = watch.max_price ? item.price <= watch.max_price : null;
  const condDamagedBlocks = s.cond === 'damaged' && mode !== 'any';
  const condUnknownBlocks = s.cond === 'unknown' && mode === 'strict';

  if (!est.ref) {
    reasons.push(est.why || 'مرجع قیمت قابل‌اعتماد ساخته نشد');
    // رفتار v1 برای سقف قیمتِ دستی: زیر سقف ⇒ بررسی، ولی نه «قوی»
    if (capOk === true && !condDamagedBlocks && !condUnknownBlocks) {
      reasons.push('زیر سقف قیمتِ تو (بدون مرجع بازار)');
      return finish(STATUS.REVIEW);
    }
    return finish(STATUS.INSUFFICIENT);
  }

  const lnP = Math.log(item.price);
  const totalSd = Math.sqrt(est.sigma ** 2 + est.se ** 2);
  const z = (lnP - est.lnRef) / totalSd;
  const pct = 1 - item.price / est.ref;
  Object.assign(out, {
    ref: Math.round(est.ref),
    diff: Math.round(est.ref - item.price),
    pctBelow: pct,
    nComps: est.n,
    nEff: est.nEff,
    sigma: est.sigma,
    z,
    method: est.method,
  });

  const yearScore = s.yearSrc === 'ad' || s.yearSrc === 'title' ? 1 : s.yearSrc === 'watch' || s.yearSrc === 'new' ? 0.5 : 0;
  const kmScore = s.km != null ? 1 : 0;
  const condScore = s.cond === 'unknown' ? 0 : 1;
  const completeness = (yearScore + kmScore + condScore) / 3;
  const precision = clamp(1 - est.se / tau, 0, 1);
  let conf = precision * completeness;
  if (est.method === 'neighbors') conf *= 0.7;
  out.confidence = conf;

  // آسیب‌دیده‌ی اعلام‌شده (حالت strict/lenient): ارزانی‌اش توضیح دارد؛ نه مشکوک است نه فرصت
  if (condDamagedBlocks) {
    reasons.push('بدنه/شاسی آسیب‌دیده (طبق حالت فیلتر)');
    return finish(STATUS.NONE);
  }

  // ۳) مشکوک: خیلی ارزان‌تر از آنچه بازار توضیح می‌دهد
  const zSusp = (lnP - est.lnRef) / Math.sqrt(Math.max(est.sigma, CFG.SIGMA_SUSPICIOUS_FLOOR) ** 2 + est.se ** 2);
  if (pct > 0 && (zSusp <= -CFG.Z_SUSPICIOUS || item.price < est.ref * CFG.RATIO_SUSPICIOUS)) {
    reasons.push(
      `قیمت ${fmtNum(Math.round(pct * 100))}٪ زیر مرجع است؛ این‌قدر پایین با پراکندگی عادی بازار جور نیست (z=${z.toFixed(1)}) — احتمال آگهی‌ی فیک، پیش‌پرداخت، یا ایرادِ پنهان`
    );
    return finish(STATUS.SUSPICIOUS);
  }

  const attractive = pct >= d - 1e-9;
  const soft = s.flags.filter((f) => f.startsWith('s:') && f !== 's:condition_unread').map(flagName);
  const softBlocking = soft; // هر پرچم نرم، «قوی» را به «قابل بررسی» تنزل می‌دهد

  if (!attractive) {
    return finish(STATUS.NONE);
  }
  if (capOk === false) {
    reasons.push('بالاتر از سقف قیمتِ تو');
    return finish(STATUS.NONE);
  }
  if (z > -CFG.Z_REVIEW) {
    reasons.push(
      `${fmtNum(Math.round(pct * 100))}٪ زیر مرجع است ولی در حدِ نوسان عادی بازار (±${fmtNum(Math.round(est.sigma * 100))}٪) و قابل‌تشخیص از نویز نیست`
    );
    return finish(STATUS.NONE);
  }
  if (condUnknownBlocks) {
    reasons.push('قیمت جذاب است ولی وضعیت بدنه/شاسی اعلام نشده (حالت «فقط سالم»)');
    return finish(STATUS.INSUFFICIENT);
  }
  if (conf < CFG.CONF_MIN) {
    reasons.push('قیمت جذاب است ولی اطمینان به مرجع پایین است (داده‌ی ناقص یا نمونه‌ی کم)');
    return finish(STATUS.INSUFFICIENT);
  }

  // ۴) فرصت
  const strong =
    z <= -CFG.Z_STRONG &&
    s.cond === 'healthy' &&
    conf >= CFG.CONF_STRONG &&
    !softBlocking.length &&
    (s.yearSrc === 'ad' || s.yearSrc === 'title');

  reasons.push(
    `${fmtNum(Math.round(pct * 100))}٪ (${fmtToman(out.diff)}) زیر مرجع ${fmtToman(out.ref)}؛ z=${z.toFixed(1)} نسبت به ${fmtNum(est.n)} آگهی مشابه`
  );
  if (s.cond === 'unknown') reasons.push('وضعیت بدنه/شاسی نامشخص');
  if (s.cond === 'damaged') reasons.push('بدنه/شاسی آسیب‌دیده (حالت «همه»)');
  for (const f of softBlocking) reasons.push(FLAG_FA[f]);
  if (!strong && z <= -CFG.Z_STRONG && s.cond === 'healthy' && conf < CFG.CONF_STRONG)
    reasons.push('اطمینان به مرجع برای «قوی» کافی نیست');
  if (pct >= 0.3) reasons.push('تخفیف خیلی بزرگ است؛ پیش از تماس قیمت و مشخصات را دوباره راستی‌آزمایی کن');
  if (est.method === 'neighbors') reasons.push('مرجع از روش همسایه‌ها (داده‌ی کم)');
  if (est.kmImputed) reasons.push('کارکرد نامشخص؛ با کارکردِ معمول همان سال‌ها جایگزین شد');

  out.score = Math.round(100 * conf * clamp(-z / 3, 0, 1));
  return finish(strong ? STATUS.STRONG : STATUS.REVIEW);
}

// ───────────────────────── کل دیده‌بان ─────────────────────────
// ads: همه‌ی آگهی‌های غیر-excluded دیده‌بان (حداکثر ۳۰ روز اخیر)
// خروجی: { byToken: Map, items, cur, stats }
export function analyzeWatch(ads, watch = {}, ctx = {}) {
  const pool = preparePool(ads, watch, ctx);
  const rowsAll = pool.list.filter((x) => x.fitOk);
  const byToken = new Map();
  for (const it of pool.list) {
    byToken.set(it.token, evaluateOne(it, rowsAll, watch));
  }
  const stats = {};
  for (const a of byToken.values()) stats[a.status] = (stats[a.status] || 0) + 1;
  return { byToken, cur: pool.cur, stats, poolSize: rowsAll.length, total: pool.list.length };
}

// دلیل کوتاه برای ستون deal_reason
export function reasonText(a) {
  return [STATUS_FA[a.status], ...a.reasons].join(' · ');
}

// متن پیام بله
export function alertText(row, a, url) {
  const condLine =
    row.condition === 'healthy'
      ? '🛡 بدنه و شاسی سالم'
      : row.condition === 'damaged'
      ? '⚠️ بدنه/شاسی آسیب‌دیده'
      : '❔ وضعیت بدنه/شاسی اعلام نشده';
  return [
    `${STATUS_ICON[a.status]} ${STATUS_FA[a.status]}`,
    `🚗 ${row.title}`,
    `💰 ${fmtToman(row.price)}`,
    a.ref
      ? `📊 قیمت مرجع: ${fmtToman(a.ref)}  |  اختلاف: ${fmtToman(a.diff)} (${fmtNum(Math.round(a.pctBelow * 100))}٪ زیر مرجع)`
      : null,
    `🎯 اطمینان: ${fmtNum(Math.round(a.confidence * 100))}٪  |  مقایسه با ${fmtNum(a.nComps)} آگهی`,
    `📅 سال: ${row.year ? fmtNum(row.year) : a.spec.year ? `${fmtNum(a.spec.year)} (از عنوان)` : '—'}   🛣 کارکرد: ${row.km != null ? fmtNum(row.km) : '—'}`,
    condLine,
    row.body_note ? `   بدنه: ${row.body_note}` : null,
    row.chassis_note ? `   شاسی: ${row.chassis_note}` : null,
    `ℹ️ ${a.reasons.join(' · ')}`,
    url,
  ]
    .filter(Boolean)
    .join('\n');
}
