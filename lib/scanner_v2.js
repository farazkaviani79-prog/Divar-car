// بررسی آگهی‌ها با موتور قیمت‌گذاری v2 (موتور پیش‌فرض و اصلی؛ از scanner.js صدا زده می‌شود مگر PRICING_ENGINE=v1 صریحاً تنظیم شده باشد).
// فقط ستون‌های موجود را می‌نویسد: is_deal, median_price (=قیمت مرجع), sample_count, deal_reason, notified.
import { feedbackExtra } from './feedback';
import { db } from './db';
import { postUrl, getPost, isPromo } from './divar';
import { notifyAll } from './users';
import * as P2 from './pricing';
import * as P21 from './pricing_v21';
import { hasSplitModes, gateAd, engineCondition, statesLine } from './condGate';

const LEGACY_DMG_REASON = 'بدنه/شاسی آسیب‌دیده (حالت «همه»)';
const UNREAD_LINE = '❔ وضعیت بدنه/شاسی اعلام نشده';

export const MIN_EVAL_MS = 20_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// بازخوانی آگهی قبل از هشدار (پیش‌فرض روشن). خاموش کردن: VERIFY_BEFORE_ALERT=off
export const verifyEnabled = (env = process.env) => String(env.VERIFY_BEFORE_ALERT ?? '').trim().toLowerCase() !== 'off';

// آگهی را یک بار دیگر از دیوار می‌خواند تا هشدار با قیمت/وضعیت «امروز» برود، نه لحظه‌ی اولین دیدن.
//  ok      ⇒ بدون تغییر، هشدار برود
//  skip    ⇒ خطای موقت؛ نه ثبت، نه هشدار؛ اسکن بعد دوباره
//  changed ⇒ قیمت یا وضعیت بدنه/شاسی فرق کرد؛ ردیف به‌روز شد (is_deal=false) و اسکن بعد با داده‌ی تازه ارزیابی می‌شود
//  drop    ⇒ حذف‌شده یا تبلیغاتی؛ هشدار نمی‌رود و دیگر بررسی نمی‌شود
export async function verifyFresh(w, row) {
  let d;
  try {
    d = await getPost(row.token);
  } catch (e) {
    if (/HTTP (404|410)\b/.test(String(e?.message))) return { action: 'drop', reason: 'آگهی در دیوار حذف شده', gone: true };
    return { action: 'skip' };
  }
  if (isPromo(`${row.title || ''} ${d.description || ''}`)) return { action: 'drop', reason: 'آگهی تبلیغاتی/نمایندگی (قیمت نمایشی)', promo: true };
  const upd = {}; // تغییر واقعی نسبت به داده‌ی ذخیره‌شده
  const fill = {}; // فقط پر کردن مقدارِ خالیِ قدیمی (تغییری در آگهی نیست)
  if (d.price && row.price && Math.abs(d.price - row.price) / row.price > 0.01) upd.price = d.price;
  for (const [k, nv] of [['condition', d.condition], ['body_state', d.bodyState], ['chassis_state', d.chassisState]]) {
    if (nv == null || nv === row[k]) continue;
    if (row[k] == null) fill[k] = nv;
    else upd[k] = nv;
  }
  if (!Object.keys(upd).length) {
    if (Object.keys(fill).length) await db().from('ads').update(fill).eq('token', row.token).eq('watch_id', w.id);
    return { action: 'ok' };
  }
  Object.assign(upd, fill);
  if ('condition' in upd || 'body_state' in upd || 'chassis_state' in upd) {
    upd.body_note = d.bodyNote ?? null;
    upd.chassis_note = d.chassisNote ?? null;
  }
  await db().from('ads').update({ ...upd, is_deal: false }).eq('token', row.token).eq('watch_id', w.id);
  return { action: 'changed', upd };
}

const { STATUS } = P2; // مقادیر وضعیت در دو موتور یکی‌اند (V2.1 فقط «volatile» را اضافه می‌کند و آن هرگز هشدار نیست)

// engine: 'v2' (پیش‌فرض و بدون تغییر) | 'v21' (اختیاری). خطای V2.1 ⇒ همین اسکن با V2 انجام می‌شود (بازگشت امن).
// خروجی: عدد (تعداد deal) برای V2؛ برای v21 شیء { deals, engine }
export async function checkV2(w, toCheck, all, deadline, recips = [process.env.BALE_CHAT_ID].filter(Boolean), engine = 'v2') {
  if (engine !== 'v21') return checkWith(P2, {}, w, toCheck, all, deadline, recips);
  try {
    const deals = await checkWith(P21, { watchCreatedAt: w.created_at }, w, toCheck, all, deadline, recips, true);
    return { deals, engine: 'v21' };
  } catch (e) {
    if (e?.v21Stage !== 'analysis') throw e;
    console.error('v21 analysis failed; falling back to v2:', e.message);
    return { deals: await checkWith(P2, {}, w, toCheck, all, deadline, recips), engine: 'v2-fallback' };
  }
}


// فقط آگهی‌هایی که همین اسکن واقعاً به آن‌ها نیاز دارد ارزیابی می‌شوند (همان شرط‌های `continue` حلقه‌ی پایین‌تر).
// استخر مقایسه کامل می‌ماند و خودِ توابع محاسبه (preparePool/evaluateOne) بدون تغییر صدا زده می‌شوند ⇒ خروجی هر آگهی
// دقیقاً همان analyzeWatch است (تست هم‌ارزی: tests/scoped.test.mjs)؛ فقط کار بیهوده برای آگهی‌های بیرون از بازه‌ی سال/کارکرد حذف می‌شود.
// بدون این، مدل‌های پرآگهی (۱۵۰۰+ ردیف) تحلیل کامل را ~۲۰ ثانیه طول می‌دادند و سهم زمانی تمام می‌شد پیش از اینکه حتی یک آگهی نوشته شود.
// خاموش کردن: SCAN_SCOPED=off
export const scopedEnabled = (env = process.env) => String(env.SCAN_SCOPED ?? '').trim().toLowerCase() !== 'off';
export function analyzeScoped(P, poolRows, watch, ctx, w, toCheck) {
  if (!scopedEnabled()) return P.analyzeWatch(poolRows, watch, ctx);
  const want = new Set(toCheck.map((r) => r.token));
  const inScope = (it) => {
    const y = it.spec.year;
    if (w.year_min && (y == null || y < w.year_min)) return false;
    if (w.year_max && (y == null || y > w.year_max)) return false;
    if (w.km_max && it.ad?.km != null && it.ad.km > w.km_max) return false;
    return true; // وضعیت بدنه عمداً بررسی نمی‌شود: حلقه‌ی پایین روی ردیف اصلی تصمیم می‌گیرد و نبودنِ نتیجه نباید هرگز آگهی را بی‌صدا حذف کند
  };
  if (P.PRICING_VERSION === 'v2.1') {
    // V2.1 خودش ctx.only را می‌شناسد؛ برای تعیین بازه نیاز به spec داریم ⇒ preparePool جدا فقط برای فیلتر
    const pre = P.preparePool(poolRows, watch, ctx);
    const only = new Set(pre.list.filter((it) => want.has(it.token) && inScope(it)).map((it) => it.token));
    return P.analyzeWatch(poolRows, watch, { ...ctx, only });
  }
  const pool = P.preparePool(poolRows, watch, ctx);
  const rowsAll = pool.list.filter((x) => x.fitOk);
  const byToken = new Map();
  for (const it of pool.list) if (want.has(it.token) && inScope(it)) byToken.set(it.token, P.evaluateOne(it, rowsAll, watch));
  const stats = {};
  for (const a of byToken.values()) stats[a.status] = (stats[a.status] || 0) + 1;
  return { byToken, cur: pool.cur, stats, poolSize: rowsAll.length, total: pool.list.length };
}

async function checkWith(P, ctx, w, toCheck, all, deadline, recips, markStage = false) {
  const { reasonText, alertText } = P;
  // دیده‌بان با شرط جدای بدنه/شاسی: موتور فقط «ورودی وضعیت» را از condGate می‌گیرد (فرمول‌ها دست‌نخورده)
  // و فیلتر بدنه/شاسی بعد از تحلیل، با gateAd اعمال می‌شود. دیده‌بان قدیمی دقیقاً مثل قبل.
  const split = hasSplitModes(w);
  const poolRows = split ? all.map((r) => ({ ...r, condition: engineCondition(r) })) : all;
  let A;
  try {
    A = analyzeScoped(P, poolRows, split ? { ...w, condition_mode: 'any' } : w, ctx, w, toCheck);
  } catch (e) {
    if (markStage) e.v21Stage = 'analysis'; // فقط خطای تحلیل (نه نوشتن/ارسال) باعث بازگشت به V2 می‌شود
    throw e;
  }
  let deals = 0;
  // پنجره‌ی نوشتن: بعد از تحلیلِ سنگین، دست‌کم MIN_EVAL_MS برای ثبت نتیجه و هشدار می‌ماند (قبلاً تحلیل کل سهم زمانی را می‌خورد و هیچ آگهی‌ای نوشته نمی‌شد).
  const evalUntil = Math.max(deadline + 8000, Date.now() + MIN_EVAL_MS);
  // جدیدترین آگهی‌ها اول: اگر زمان کم آمد، آگهی‌های تازه (که هشدار می‌شوند) نباید پشت صفِ قدیمی‌ها بمانند. نتیجه‌ی هر آگهی به ترتیب بستگی ندارد.
  const ordered = [...toCheck].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
  for (const row of ordered) {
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
    if (Date.now() > evalUntil) break;
    let dropped = null;
    if (isDeal && verifyEnabled()) {
      const v = await verifyFresh(w, row);
      await sleep(300);
      if (v.action === 'skip' || v.action === 'changed') continue; // اسکن بعد
      if (v.action === 'drop') dropped = v;
    }
    if (dropped) {
      await db()
        .from('ads')
        .update({ is_deal: false, notified: true, deal_reason: `رد شد: ${dropped.reason}`, ...(dropped.promo ? { excluded: true } : {}) })
        .eq('token', row.token)
        .eq('watch_id', w.id);
      continue;
    }
    await db()
      .from('ads')
      .update({ is_deal: isDeal, median_price: a.ref, sample_count: a.nComps, deal_reason: reason })
      .eq('token', row.token)
      .eq('watch_id', w.id);

    if (isDeal) {
      deals++;
      let text = alertText(split ? { ...row, condition: null } : row, a, postUrl(row.token));
      if (split) text = text.replace(UNREAD_LINE, statesLine(row)).split(LEGACY_DMG_REASON).join('طبق شرط بدنه/شاسی تو');
      const ok = await notifyAll(recips, text, feedbackExtra(row.token, w.id));
      if (ok) await db().from('ads').update({ notified: true }).eq('token', row.token).eq('watch_id', w.id);
    }
  }
  return deals;
}
