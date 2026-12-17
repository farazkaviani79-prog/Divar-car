// خواندن «استخر مقایسه» (آگهی‌های ۳۰ روز اخیر یک دیده‌بان) با صفحه‌بندی کامل.
//
// چرا: PostgREST در Supabase بیش از max-rows (پیش‌فرض ۱۰۰۰) ردیف در هر درخواست برنمی‌گرداند و
// `.limit(2000)` بی‌صدا به ۱۰۰۰ بریده می‌شد؛ نتیجه‌ی ناقص مثل «کل بازار» محاسبه می‌شد.
// اینجا: count:'exact' + بازه‌های متوالی؛ هر صفحه از «تعداد ردیف‌های تا حالا دریافت‌شده» ادامه می‌یابد
// (پس اگر سرور کمتر از pageSize بدهد هم ردیفی جا نمی‌ماند). خطا ⇒ throw. بیش از سقف ایمن ⇒ complete=false.
export const POOL_PAGE_SIZE = 1000;
export const POOL_MAX_ROWS = 10000; // سقف ایمن (زمان اجرای Vercel و حافظه)

export async function fetchPool(client, watchId, sinceISO, { cols, pageSize = POOL_PAGE_SIZE, maxRows = POOL_MAX_ROWS } = {}) {
  const rows = [];
  let total = null;
  let pages = 0;
  let endedShort = false; // بدون count: صفحه‌ی کوتاه = آخر داده
  while (rows.length < maxRows) {
    const from = rows.length;
    const to = Math.min(from + pageSize, maxRows) - 1;
    const { data, error, count } = await client
      .from('ads')
      .select(cols, { count: 'exact' })
      .eq('watch_id', watchId)
      .eq('excluded', false)
      .not('price', 'is', null)
      .gte('created_at', sinceISO)
      .order('created_at', { ascending: true })
      .order('token', { ascending: true })
      .range(from, to);
    if (error) {
      const e = new Error(`pool fetch failed (watch ${watchId}): ${error.message || error}`);
      e.code = 'pool_fetch_failed';
      throw e;
    }
    pages++;
    const got = data || [];
    rows.push(...got);
    if (typeof count === 'number') total = count;
    if (!got.length) break;
    if (total != null && rows.length >= total) break;
    if (total == null && got.length < to - from + 1) {
      endedShort = true;
      break;
    }
  }
  const complete = total != null ? rows.length >= total : endedShort;
  return { rows, total: total ?? rows.length, complete, pages, maxRows };
}
