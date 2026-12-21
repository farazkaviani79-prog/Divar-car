// تاریخ‌های واقعی آگهی دیوار (شواهد: پاسخ واقعی /v8/posts-v2/web/<token>، آذر ۱۴۰۵).
// یک متن چندخطی نمایشی در جزئیات آگهی هست:
//   «انتشار آگهی: ۱۹ آذر ۱۴۰۵، ۱۷:۰۵ / آخرین نردبان: … / آخرین به‌روز‌رسانی: …»
// (شمسی، رقم فارسی، دقیقه، ساعت تهران +۰۳:۳۰). مسیر JSON موقعیتی است ⇒ فقط با «برچسب» پیدا می‌شود.
// پایه‌ی سن و وزن زمانی فقط «انتشار آگهی» است؛ به‌روزرسانی/نردبان هرگز جایگزین آن نمی‌شود.
// هر ناتوانی در خواندن ⇒ null (حدس نمی‌زنیم؛ مصرف‌کننده به created_at برمی‌گردد).
import { toEnDigits } from './persian';

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const TEHRAN_OFFSET_MIN = 210; // ایران از ۱۴۰۱ ساعت تابستانی ندارد

const norm = (s) =>
  toEnDigits(String(s ?? ''))
    .replace(/[\u200c\u200f\u200e\u202a-\u202e]/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ \t\u00a0]+/g, ' ');

// تبدیل جلالی→میلادی (الگوریتم حسابیِ ۳۳ساله؛ برای سال‌های ۱۳۰۰–۱۴۹۹ درست است)
export function jalaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm;
  for (gm = 0; gm < 13 && gd > sal[gm]; gm++) gd -= sal[gm];
  return [gy, gm, gd];
}

// «۱۹ آذر ۱۴۰۵، ۱۷:۰۵» → ISO UTC؛ ناقص/نامعتبر ⇒ null
export function parseJalaliDateTime(s) {
  const m = norm(s).match(/(\d{1,2}) ([^\d\s،,:]+) (\d{4}) ?[،,] ?(\d{1,2}):(\d{2})(?!\d)/);
  if (!m) return null;
  const mi = MONTHS.indexOf(m[2].replace(/\s/g, ''));
  const jy = +m[3], jd = +m[1], hh = +m[4], mm = +m[5];
  if (mi < 0 || jy < 1300 || jy > 1499 || jd < 1 || jd > (mi < 6 ? 31 : mi < 11 ? 30 : 29) || hh > 23 || mm > 59) return null;
  const [gy, gm, gd] = jalaliToGregorian(jy, mi + 1, jd);
  const t = Date.UTC(gy, gm - 1, gd, hh, mm) - TEHRAN_OFFSET_MIN * 60_000;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

const LABELS = {
  publishedAt: 'انتشار ?آگهی',
  ladderAt: 'آخرین ?نردبان',
  editedAt: 'آخرین ?به ?روز ?رسانی',
};

// texts: همه‌ی رشته‌های متنی جزئیات آگهی. now: برای اعتبارسنجی (تست‌پذیری)
export function extractAdDates(texts, now = Date.now(), { maxAgeDays = 400 } = {}) {
  const out = { publishedAt: null, editedAt: null, ladderAt: null };
  const blob = (Array.isArray(texts) ? texts : [texts]).map(norm).join('\n');
  for (const [k, lab] of Object.entries(LABELS)) {
    const m = blob.match(new RegExp(`${lab} ?: ?([^\\n]{0,60})`));
    if (m) out[k] = parseJalaliDateTime(m[1]);
  }
  const ts = (v) => (v ? Date.parse(v) : NaN);
  const ok = (v) => {
    const t = ts(v);
    return Number.isFinite(t) && t <= now + 10 * 60_000 && t >= now - maxAgeDays * 86400_000;
  };
  for (const k of Object.keys(out)) if (out[k] && !ok(out[k])) out[k] = null; // آینده/خیلی قدیمی ⇒ غیرقابل‌اعتماد
  // به‌روزرسانی/نردبانِ قبل از انتشار ناممکن است ⇒ همان فیلد کنار گذاشته می‌شود (خودِ انتشار دست‌نخورده)
  for (const k of ['editedAt', 'ladderAt']) if (out[k] && out.publishedAt && ts(out[k]) < ts(out.publishedAt) - 60_000) out[k] = null;
  return out;
}
