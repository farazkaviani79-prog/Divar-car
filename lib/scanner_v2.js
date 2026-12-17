// بررسی آگهی‌ها با موتور قیمت‌گذاری v2 (موتور پیش‌فرض و اصلی؛ از scanner.js صدا زده می‌شود مگر PRICING_ENGINE=v1 صریحاً تنظیم شده باشد).
// فقط ستون‌های موجود را می‌نویسد: is_deal, median_price (=قیمت مرجع), sample_count, deal_reason, notified.
import { db } from './db';
import { postUrl } from './divar';
import { sendBale } from './bale';
import { analyzeWatch, reasonText, alertText, STATUS } from './pricing';

export async function checkV2(w, toCheck, all, deadline) {
  const A = analyzeWatch(all, w);
  let deals = 0;
  for (const row of toCheck) {
    const a = A.byToken.get(row.token);
    if (!a) continue;
    const y = a.spec.year; // سال از آگهی یا عنوان (v1 فقط سالِ ثبت‌شده را می‌دید)
    if (w.year_min && (y == null || y < w.year_min)) continue;
    if (w.year_max && (y == null || y > w.year_max)) continue;
    if (w.km_max && row.km != null && row.km > w.km_max) continue;
    if (row.condition == null) continue; // هنوز خوانده نشده؛ اسکن بعدی

    const isDeal = a.status === STATUS.STRONG || a.status === STATUS.REVIEW;
    if (Date.now() > deadline + 8000) break;
    await db()
      .from('ads')
      .update({ is_deal: isDeal, median_price: a.ref, sample_count: a.nComps, deal_reason: reasonText(a) })
      .eq('token', row.token);

    if (isDeal) {
      deals++;
      const ok = await sendBale(alertText(row, a, postUrl(row.token)));
      if (ok) await db().from('ads').update({ notified: true }).eq('token', row.token);
    }
  }
  return deals;
}
