// بررسی آگهی‌ها با موتور قیمت‌گذاری v2 (موتور پیش‌فرض و اصلی؛ از scanner.js صدا زده می‌شود مگر PRICING_ENGINE=v1 صریحاً تنظیم شده باشد).
// فقط ستون‌های موجود را می‌نویسد: is_deal, median_price (=قیمت مرجع), sample_count, deal_reason, notified.
import { db } from './db';
import { postUrl } from './divar';
import { notifyAll } from './users';
import { analyzeWatch, reasonText, alertText, STATUS } from './pricing';
import { hasSplitModes, gateAd, engineCondition, statesLine } from './condGate';

const LEGACY_DMG_REASON = 'بدنه/شاسی آسیب‌دیده (حالت «همه»)';
const UNREAD_LINE = '❔ وضعیت بدنه/شاسی اعلام نشده';

export async function checkV2(w, toCheck, all, deadline, recips = [process.env.BALE_CHAT_ID].filter(Boolean)) {
  // دیده‌بان با شرط جدای بدنه/شاسی: موتور فقط «ورودی وضعیت» را از condGate می‌گیرد (فرمول‌ها دست‌نخورده)
  // و فیلتر بدنه/شاسی بعد از تحلیل، با gateAd اعمال می‌شود. دیده‌بان قدیمی دقیقاً مثل قبل.
  const split = hasSplitModes(w);
  const poolRows = split ? all.map((r) => ({ ...r, condition: engineCondition(r) })) : all;
  const A = analyzeWatch(poolRows, split ? { ...w, condition_mode: 'any' } : w);
  let deals = 0;
  for (const row of toCheck) {
    const a = A.byToken.get(row.token);
    if (!a) continue;
    const y = a.spec.year; // سال از آگهی یا عنوان (v1 فقط سالِ ثبت‌شده را می‌دید)
    if (w.year_min && (y == null || y < w.year_min)) continue;
    if (w.year_max && (y == null || y > w.year_max)) continue;
    if (w.km_max && row.km != null && row.km > w.km_max) continue;
    if (row.condition == null) continue; // هنوز خوانده نشده؛ اسکن بعدی

    const gate = split ? gateAd(w, row) : null;
    const isDeal = (a.status === STATUS.STRONG || a.status === STATUS.REVIEW) && (!split || gate.allowed);
    let reason = reasonText(a);
    if (split) {
      reason = reason.split(LEGACY_DMG_REASON).join(statesLine(row));
      if (!gate.allowed && (a.status === STATUS.STRONG || a.status === STATUS.REVIEW))
        reason = `رد شد: ${gate.reasons.join(' · ')} · ${reason}`;
    }
    if (Date.now() > deadline + 8000) break;
    await db()
      .from('ads')
      .update({ is_deal: isDeal, median_price: a.ref, sample_count: a.nComps, deal_reason: reason })
      .eq('token', row.token)
      .eq('watch_id', w.id);

    if (isDeal) {
      deals++;
      let text = alertText(split ? { ...row, condition: null } : row, a, postUrl(row.token));
      if (split) text = text.replace(UNREAD_LINE, statesLine(row)).split(LEGACY_DMG_REASON).join('طبق شرط بدنه/شاسی تو');
      const ok = await notifyAll(recips, text);
      if (ok) await db().from('ads').update({ notified: true }).eq('token', row.token).eq('watch_id', w.id);
    }
  }
  return deals;
}
