import { db } from './db';
import { searchCars, getPost, postUrl } from './divar';
import { parsePrice, parseInt0, fmtToman, fmtNum } from './persian';
import { sendBale } from './bale';

const MIN_SAMPLES = 5;          // حداقل تعداد آگهی هم‌مدل و هم‌سال برای محاسبه‌ی میانه
const MIN_VALID_PRICE = 50_000_000; // زیر این عدد یعنی قیمت واقعی نیست (پیش‌قسط و ...)
const EXCLUDE_RE = /قسط|اقساط|حواله|پیش[\s‌]?فروش|لیزینگ|وام|اجاره/;
const MAX_NEW_PER_WATCH = 20;   // برای ماندن در محدودیت زمانی Vercel

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function median(nums) {
  const a = [...nums].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
}

export async function scanWatch(w, deadline) {
  const { posts } = await searchCars(w.query, w.city_id);
  const tokens = posts.map((p) => p.token);
  if (!tokens.length) return { watch: w.label, found: 0, new: 0, deals: 0 };

  const { data: existing } = await db().from('ads').select('token').in('token', tokens);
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
      excluded: !price || price < MIN_VALID_PRICE || EXCLUDE_RE.test(text),
    });
    await sleep(300);
  }
  if (rows.length) {
    const { error } = await db().from('ads').upsert(rows, { onConflict: 'token', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }

  // ۲) آگهی‌های جدید را ارزیابی کن
  let deals = 0;
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();

  for (const row of rows) {
    if (row.excluded) continue;
    if (w.year_min && (row.year == null || row.year < w.year_min)) continue;
    if (w.year_max && (row.year == null || row.year > w.year_max)) continue;
    if (w.km_max && row.km != null && row.km > w.km_max) continue;

    let q = db()
      .from('ads')
      .select('price')
      .eq('watch_id', w.id)
      .eq('excluded', false)
      .not('price', 'is', null)
      .gte('created_at', since)
      .neq('token', row.token);
    q = row.year != null ? q.eq('year', row.year) : q.is('year', null);
    const { data: peers } = await q.limit(500);
    const prices = (peers || []).map((x) => Number(x.price));
    const enough = prices.length >= MIN_SAMPLES;
    const med = enough ? median(prices) : null;

    const underCap = w.max_price ? row.price <= w.max_price : null;
    const pctBelow = med ? Math.round(((med - row.price) / med) * 100) : null;
    const underMarket = med ? pctBelow >= w.discount_pct : null;
    const suspicious = med ? row.price < med * 0.5 : false; // احتمالاً قیمت فیک / قسطی

    // قانون: اگر سقف قیمت تعیین شده، باید زیرش باشد.
    // اگر داده‌ی بازار کافی هست، باید حداقل discount_pct درصد زیر میانه باشد.
    let isDeal = false;
    if (!suspicious) {
      if (enough) isDeal = underMarket && underCap !== false;
      else isDeal = underCap === true;
    }

    const reasons = [];
    if (underMarket) reasons.push(`${fmtNum(pctBelow)}٪ زیر میانه‌ی بازار (${fmtNum(prices.length)} آگهی)`);
    if (underCap) reasons.push('زیر سقف قیمت تو');
    if (suspicious) reasons.push('قیمت مشکوک (خیلی پایین)');

    await db()
      .from('ads')
      .update({ is_deal: isDeal, median_price: med, sample_count: prices.length, deal_reason: reasons.join(' · ') })
      .eq('token', row.token);

    if (isDeal) {
      deals++;
      const ok = await sendBale(
        [
          `🚗 ${row.title}`,
          `💰 ${fmtToman(row.price)}`,
          med ? `📊 میانه‌ی بازار: ${fmtToman(med)}` : null,
          `📅 سال: ${row.year ? fmtNum(row.year) : '—'}   🛣 کارکرد: ${row.km != null ? fmtNum(row.km) : '—'}`,
          `✅ ${reasons.join(' · ')}`,
          postUrl(row.token),
        ]
          .filter(Boolean)
          .join('\n')
      );
      if (ok) await db().from('ads').update({ notified: true }).eq('token', row.token);
    }
  }

  return { watch: w.label, found: posts.length, new: rows.length, deals };
}
