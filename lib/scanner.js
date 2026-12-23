import { feedbackExtra } from './feedback';
import { db } from './db';
import { searchCars, getPost, postUrl, isPromo } from './divar';
import { parsePrice, parseInt0, fmtToman, fmtNum } from './persian';
import { recipientsFor, notifyAll, inactiveOwnerSet, inScope } from './users';
import { checkV2 } from './scanner_v2';
import { fetchPool } from './pool';
import { hasSplitModes, gateAd, statesLine } from './condGate';

const MIN_SAMPLES = 5;          // حداقل تعداد آگهی هم‌مدل و هم‌سال برای محاسبه‌ی میانه
const MIN_VALID_PRICE = 50_000_000; // زیر این عدد یعنی قیمت واقعی نیست (پیش‌قسط و ...)
const EXCLUDE_RE = /قسط|اقساط|حواله|پیش[\s‌]?فروش|لیزینگ|وام|اجاره/;
const MARKET_COLS = 'token,title,price,km,year,is_deal,notified,created_at,condition,body_note,chassis_note,body_state,chassis_state';
const MAX_NEW_PER_WATCH = 40;   // برای ماندن در محدودیت زمانی Vercel
const SEARCH_PAGES = 3;         // هر صفحه حدود ۲۴ آگهی
const YEAR_WINDOW = 1;          // مقایسه با آگهی‌های همان سال ± ۱
// موتور قیمت‌گذاری — تصمیم دائمی پروژه: V2 موتور اصلی و پیش‌فرض است (Preview و Production).
// V1 فقط مسیر بازگشت اضطراری است و فقط با تنظیم صریح PRICING_ENGINE=v1 انتخاب می‌شود.
// متغیر نبودن / مقدار نامعتبر ⇒ V2. (جزئیات: AGENTS.md و docs/PRICING_V2.md بخش ۱۱)
// V2.1 (lib/pricing_v21.js) فقط با تنظیم صریح PRICING_ENGINE=v21 (یا v2.1) روشن می‌شود؛ بازگشت به V2 = حذف/پاک‌کردن متغیر.
export function pricingEngine(env = process.env) {
  const v = String(env.PRICING_ENGINE ?? '').trim().toLowerCase();
  return v === 'v1' ? 'v1' : v === 'v21' || v === 'v2.1' ? 'v21' : 'v2';
}

// ستون‌های تاریخ واقعی آگهی (migration پیشنهادی supabase/proposed/…ads_published_at). تا وقتی اجرا نشده:
// نوشتن بدون این ستون‌ها تکرار می‌شود و خواندن‌شان نادیده گرفته می‌شود؛ هیچ‌چیز خراب نمی‌شود.
const DATE_COLS = ['published_at', 'edited_at', 'ladder_at'];
const isMissingDateCol = (e) => /(published_at|edited_at|ladder_at)/.test(e?.message || '') && /column|schema cache/i.test(e?.message || '');
let dateColsMissing = false; // بعد از اولین خطا تا پایان عمر همین پردازش دوباره تلاش نمی‌شود (پردازش‌ها کوتاه‌عمرند)
export function _resetDateColsFlag() { dateColsMissing = false; }
const stripDateCols = (rows) => rows.map((r) => { const o = { ...r }; DATE_COLS.forEach((c) => delete o[c]); return o; });

async function upsertAds(rows) {
  const run = async (rs) => {
    let { error } = await db().from('ads').upsert(rs, { onConflict: 'token,watch_id', ignoreDuplicates: true });
    // قبل از migration کلید اصلی فقط token است؛ همان رفتار قبلی
    if (error && /no unique or exclusion constraint/i.test(error.message || '')) {
      ({ error } = await db().from('ads').upsert(rs, { onConflict: 'token', ignoreDuplicates: true }));
    }
    return error;
  };
  if (dateColsMissing) return run(stripDateCols(rows));
  let error = await run(rows);
  if (error && isMissingDateCol(error)) {
    dateColsMissing = true;
    error = await run(stripDateCols(rows));
  }
  return error;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function median(nums) {
  const a = [...nums].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
}

export async function scanWatch(w, deadline) {
  const posts = [];
  const seenTok = new Set();
  for (let page = 1; page <= SEARCH_PAGES; page++) {
    if (Date.now() > deadline) break;
    try {
      const r = await searchCars(w.query, w.city_id, page);
      const fresh = r.posts.filter((p) => !seenTok.has(p.token));
      fresh.forEach((p) => seenTok.add(p.token));
      posts.push(...fresh);
      if (!fresh.length) break;
    } catch (e) {
      if (page === 1) throw e;
      break;
    }
    await sleep(300);
  }
  const tokens = posts.map((p) => p.token);
  if (!tokens.length) return { watch: w.label, found: 0, new: 0, deals: 0 };

  // «شناخته‌شده» یعنی همین مالک این آگهی را قبلاً (زیر هر ماشینِ خودش) دارد. مالکان مختلف نسخه‌ی جدا دارند
  // (برای ماشینِ کاربر با مدل مشترک با لیست اصلی؛ بعد از migration کلید ads = (token, watch_id)).
  const { data: allW } = await db().from('watches').select('id,owner_chat_id');
  const scope = w.owner_chat_id || null;
  const sameOwnerIds = (allW || []).filter((x) => inScope(x, scope)).map((x) => x.id);
  if (!sameOwnerIds.includes(w.id)) sameOwnerIds.push(w.id);
  const { data: existing } = await db().from('ads').select('token').in('token', tokens).in('watch_id', sameOwnerIds);
  const known = new Set((existing || []).map((e) => e.token));
  const fresh = posts.filter((p) => !known.has(p.token)).slice(0, MAX_NEW_PER_WATCH);

  // ۱) جزئیات آگهی‌های جدید را بگیر و ذخیره کن
  const rows = [];
  for (const p of fresh) {
    if (Date.now() > deadline) break;
    let d = null;
    try {
      d = await getPost(p.token);
    } catch {}
    const price = d?.price ?? parsePrice(p.priceText);
    const km = d?.km ?? (/کیلومتر|کارکرد/.test(p.topText) ? parseInt0(p.topText) : null);
    const text = `${p.title} ${p.priceText} ${d?.description || ''}`;
    rows.push({
      token: p.token,
      watch_id: w.id,
      title: p.title,
      price,
      km,
      year: d?.year ?? null,
      image: p.image,
      condition: d ? d.condition : null,
      body_note: d?.bodyNote ?? null,
      chassis_note: d?.chassisNote ?? null,
      body_state: d?.bodyState ?? null,
      chassis_state: d?.chassisState ?? null,
      excluded: !price || price < MIN_VALID_PRICE || EXCLUDE_RE.test(text) || isPromo(text),
      // تاریخ‌های واقعی آگهی (null اگر خوانده نشد؛ created_at = اولین دیده‌شدن مستقل می‌ماند)
      published_at: d?.publishedAt ?? null,
      edited_at: d?.editedAt ?? null,
      ladder_at: d?.ladderAt ?? null,
    });
    await sleep(300);
  }
  if (rows.length) {
    const error = await upsertAds(rows);
    if (error) throw new Error(error.message);
  }

  // ۲) همه‌ی آگهی‌های ۳۰ روز اخیر این مدل را یک‌جا بخوان (برای میانه)
  let deals = 0;
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  // خواندن با صفحه‌بندی کامل (count:'exact' + بازه‌های متوالی)؛ خطا ⇒ throw (پیش‌تر بی‌صدا «استخر خالی» می‌شد)
  // published_at فقط برای V2.1 خوانده می‌شود؛ مسیر V2 دقیقاً مثل قبل است. ستون نبود ⇒ بدون آن (V2.1 به created_at برمی‌گردد)
  const engine = pricingEngine();
  let pool;
  if (engine === 'v21' && !dateColsMissing) {
    try {
      pool = await fetchPool(db(), w.id, since, { cols: `${MARKET_COLS},published_at` });
    } catch (e) {
      if (!isMissingDateCol({ message: String(e.message || e) })) throw e;
      dateColsMissing = true;
    }
  }
  pool ||= await fetchPool(db(), w.id, since, { cols: MARKET_COLS });
  const all = pool.rows;
  const poolInfo = { rows: all.length, total: pool.total, complete: pool.complete, pages: pool.pages };
  if (!pool.complete) {
    // استخر ناقص را «کل بازار» حساب نکن: این دور قیمت‌گذاری نمی‌شود (چیزی در is_deal نوشته نمی‌شود و پیامی نمی‌رود)
    return {
      watch: w.label,
      found: posts.length,
      new: rows.length,
      checked: 0,
      deals: 0,
      poolIncomplete: true,
      pool: poolInfo,
      error: `استخر مقایسه ناقص است (${all.length} از ${pool.total} آگهی)؛ قیمت‌گذاری این دور انجام نشد`,
    };
  }

  const recent = Date.now() - 7 * 86400_000;
  const toCheck = all.filter((a) => !a.notified && new Date(a.created_at).getTime() > recent);

  // ۳) آگهی‌هایی که وضعیت بدنه/شاسی‌شان خوانده نشده (حداکثر ۱۵ تا در هر اسکن).
  //    برای دیده‌بانِ دارای شرط جدای بدنه/شاسی، آگهی‌های قدیمیِ بدون وضعیت جدا هم به‌تدریج دوباره خوانده می‌شوند.
  const split = hasSplitModes(w);
  const needsRead = (a) => a.condition == null || (split && a.body_state == null && a.chassis_state == null);
  const backfill = all
    .filter((a) => needsRead(a) && (a.is_deal || toCheck.includes(a)))
    .sort((x, y) => (x.condition == null ? 0 : 1) - (y.condition == null ? 0 : 1)) // اول خوانده‌نشده‌ها
    .slice(0, 15);
  for (const a of backfill) {
    if (Date.now() > deadline) break;
    try {
      const d = await getPost(a.token);
      a.condition = d.condition;
      a.body_note = d.bodyNote;
      a.chassis_note = d.chassisNote;
      a.body_state = d.bodyState;
      a.chassis_state = d.chassisState;
      const upd = {
        condition: a.condition,
        body_note: a.body_note,
        chassis_note: a.chassis_note,
        body_state: a.body_state,
        chassis_state: a.chassis_state,
      };
      const stillOk = split ? gateAd(w, a).allowed : a.condition !== 'damaged';
      if (a.is_deal && !stillOk) {
        upd.is_deal = false;
        a.is_deal = false;
      }
      await db().from('ads').update(upd).eq('token', a.token).eq('watch_id', w.id);
    } catch {}
    await sleep(300);
  }

  const mode = w.condition_mode || 'strict';
  const condOk = (c) =>
    mode === 'any' ? true : mode === 'lenient' ? c !== 'damaged' : c === 'healthy';
  // دیده‌بان با شرط جدای بدنه/شاسی ⇒ گیت جدا؛ وگرنه همان منطق قدیمی
  const okFor = (row) => (split ? gateAd(w, row).allowed : condOk(row.condition));

  const recips = await recipientsFor(w); // گیرنده‌های هشدار این ماشین (مالک/کاربر/مشاهده‌کننده‌ها)

  if (engine === 'v2' || engine === 'v21') {
    const r = await checkV2(w, toCheck, all, deadline, recips, engine);
    return { watch: w.label, found: posts.length, new: rows.length, checked: toCheck.length, deals: r.deals ?? r, engine: r.engine ?? engine, pool: poolInfo };
  }

  for (const row of toCheck) {
    if (w.year_min && (row.year == null || row.year < w.year_min)) continue;
    if (w.year_max && (row.year == null || row.year > w.year_max)) continue;
    if (w.km_max && row.km != null && row.km > w.km_max) continue;
    if (row.condition == null) continue; // هنوز خوانده نشده؛ اسکن بعدی

    // میانه فقط از ماشین‌های غیرتصادفی (سالم + نامشخص)
    const prices = all
      .filter(
        (a) =>
          a.token !== row.token &&
          a.condition !== 'damaged' &&
          (row.year != null
            ? a.year != null && Math.abs(a.year - row.year) <= YEAR_WINDOW
            : a.year == null)
      )
      .map((a) => Number(a.price));
    const enough = prices.length >= MIN_SAMPLES;
    const med = enough ? median(prices) : null;

    const underCap = w.max_price ? row.price <= w.max_price : null;
    const pctBelow = med ? Math.round(((med - row.price) / med) * 100) : null;
    const underMarket = med ? pctBelow >= w.discount_pct : null;
    const suspicious = med ? row.price < med * 0.5 : false; // احتمالاً قیمت فیک / قسطی

    let isDeal = false;
    if (!suspicious && okFor(row)) {
      if (enough) isDeal = underMarket && underCap !== false;
      else isDeal = underCap === true;
    }

    const reasons = [];
    if (underMarket) reasons.push(`${fmtNum(pctBelow)}٪ زیر میانه‌ی بازار (${fmtNum(prices.length)} آگهی)`);
    if (underCap) reasons.push('زیر سقف قیمت تو');
    if (suspicious) reasons.push('قیمت مشکوک (خیلی پایین)');
    if (!okFor(row))
      reasons.push(split ? gateAd(w, row).reasons.join(' · ') : row.condition === 'damaged' ? 'بدنه/شاسی آسیب‌دیده' : 'وضعیت بدنه/شاسی نامشخص');

    if (Date.now() > deadline + 8000) break;
    await db()
      .from('ads')
      .update({ is_deal: isDeal, median_price: med, sample_count: prices.length, deal_reason: reasons.join(' · ') })
      .eq('token', row.token)
      .eq('watch_id', w.id);

    if (isDeal) {
      deals++;
      const condLine = split
        ? statesLine(row)
        : row.condition === 'healthy'
          ? '🛡 بدنه و شاسی سالم'
          : row.condition === 'damaged'
          ? '⚠️ بدنه/شاسی آسیب‌دیده'
          : '❔ وضعیت بدنه/شاسی اعلام نشده';
      const ok = await notifyAll(
        recips,
        [
          `🚗 ${row.title}`,
          `💰 ${fmtToman(row.price)}`,
          med ? `📊 میانه‌ی بازار: ${fmtToman(med)}` : null,
          `📅 سال: ${row.year ? fmtNum(row.year) : '—'}   🛣 کارکرد: ${row.km != null ? fmtNum(row.km) : '—'}`,
          condLine,
          row.body_note ? `   بدنه: ${row.body_note}` : null,
          row.chassis_note ? `   شاسی: ${row.chassis_note}` : null,
          `✅ ${reasons.join(' · ')}`,
          postUrl(row.token),
        ]
          .filter(Boolean)
          .join('\n'),
        feedbackExtra(row.token, w.id)
      );
      if (ok) await db().from('ads').update({ notified: true }).eq('token', row.token).eq('watch_id', w.id);
    }
  }

  return { watch: w.label, found: posts.length, new: rows.length, checked: toCheck.length, deals, pool: poolInfo };
}

// اسکن همه‌ی مدل‌های فعال (برای cron و دکمه‌ی ربات)
// ترتیب اسکن: چرخشی و عادلانه. ماشینی که هرگز اسکن نشده (یا قدیمی‌ترین اسکن را دارد) اول می‌آید؛ هر ماشین بعد از تلاش
// (موفق یا خطا) last_scanned_at می‌گیرد تا یک ماشین سنگین یا خراب جلوی بقیه را نگیرد. ماشینی که به‌خاطر زمان رد شود
// last_scanned_at نمی‌گیرد و دور بعد جلو می‌افتد. اگر ستون هنوز در دیتابیس نباشد، ترتیب همان id قبلی است.
export function scanOrder(watches) {
  const t = (w) => (w.last_scanned_at ? new Date(w.last_scanned_at).getTime() : -Infinity);
  return [...watches].sort((a, b) => (t(a) === t(b) ? Number(a.id) - Number(b.id) : t(a) < t(b) ? -1 : 1));
}
// سهم زمانی هر ماشین: بودجه‌ی باقی‌مانده تقسیم بر ماشین‌های باقی‌مانده (حداقل ۲۰ ثانیه)؛ سقفِ نرم است (محاسبه‌ی قیمت وسط کار قطع نمی‌شود)
const PER_WATCH_MIN_MS = 20_000;

export async function runAll(budgetMs = 100_000) {
  const deadline = Date.now() + budgetMs;
  const { data: watches, error } = await db().from('watches').select('*').eq('active', true).order('id');
  if (error) throw new Error(error.message);
  const bad = await inactiveOwnerSet(); // ماشین‌های کاربرانِ منقضی/غیرفعال/حذف‌شده اسکن نمی‌شوند
  const queue = scanOrder((watches || []).filter((x) => !x.owner_chat_id || !bad.has(String(x.owner_chat_id))));
  const summary = [];
  for (let i = 0; i < queue.length; i++) {
    const w = queue[i];
    if (Date.now() > deadline) {
      summary.push({ watch: w.label, skipped: 'time limit' });
      continue;
    }
    const share = Math.max(PER_WATCH_MIN_MS, Math.floor((deadline - Date.now()) / (queue.length - i)));
    const wDeadline = Math.min(deadline, Date.now() + share);
    try {
      summary.push(await scanWatch(w, wDeadline));
    } catch (e) {
      summary.push({ watch: w.label, error: String(e.message || e) });
    }
    // خطای نوشتن (مثلاً ستون هنوز ساخته نشده) نادیده گرفته می‌شود؛ اسکن را خراب نمی‌کند
    try {
      await db().from('watches').update({ last_scanned_at: new Date().toISOString() }).eq('id', w.id);
    } catch {}
  }
  return summary;
}
