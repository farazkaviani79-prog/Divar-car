// الگوریتم قدیمی (v1) — عیناً همان منطق lib/scanner.js، بیرون کشیده شده تا
// به‌عنوان خط پایه (baseline) برای مقایسه با موتور جدید نگه داشته شود.
// هیچ‌جا در مسیر اصلی اسکن از این فایل استفاده نمی‌شود؛ فقط برای تست و /api/shadow.

export const MIN_SAMPLES = 5;
export const YEAR_WINDOW = 1;

export function median(nums) {
  const a = [...nums].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
}

// all: آگهی‌های غیر-excluded همین دیده‌بان (با price غیرتهی)
// row: آگهیِ هدف؛ w: دیده‌بان.
// خروجی: { skipped, isDeal, med, n, pctBelow, suspicious, reasons }
export function legacyEvaluate(row, all, w) {
  if (w.year_min && (row.year == null || row.year < w.year_min)) return { skipped: 'year' };
  if (w.year_max && (row.year == null || row.year > w.year_max)) return { skipped: 'year' };
  if (w.km_max && row.km != null && row.km > w.km_max) return { skipped: 'km' };
  if (row.condition == null) return { skipped: 'condition_unread' };

  const mode = w.condition_mode || 'strict';
  const condOk = (c) => (mode === 'any' ? true : mode === 'lenient' ? c !== 'damaged' : c === 'healthy');

  const prices = all
    .filter(
      (a) =>
        a.token !== row.token &&
        a.condition !== 'damaged' &&
        (row.year != null ? a.year != null && Math.abs(a.year - row.year) <= YEAR_WINDOW : a.year == null)
    )
    .map((a) => Number(a.price));
  const enough = prices.length >= MIN_SAMPLES;
  const med = enough ? median(prices) : null;

  const underCap = w.max_price ? row.price <= w.max_price : null;
  const pctBelow = med ? Math.round(((med - row.price) / med) * 100) : null;
  const underMarket = med ? pctBelow >= (w.discount_pct ?? 10) : null;
  const suspicious = med ? row.price < med * 0.5 : false;

  let isDeal = false;
  if (!suspicious && condOk(row.condition)) {
    if (enough) isDeal = underMarket && underCap !== false;
    else isDeal = underCap === true;
  }
  return { skipped: null, isDeal, med, n: prices.length, pctBelow, suspicious };
}
