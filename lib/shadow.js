// منطق /api/shadow — مقایسه‌ی فقط‌خواندنیِ v1 و v2.
// جدا از route.js تا بدون Next و بدون دیتابیس واقعی قابل تست باشد (وابستگی‌ها تزریق می‌شوند).
// هیچ نوشتنی ندارد: فقط select.
import { analyzeWatch, STATUS_FA, PRICING_VERSION } from './pricing.js';
import { legacyEvaluate } from './pricing_legacy.js';

export const PAGE_SIZE = 1000; // سقف پیش‌فرض ردیف در هر درخواست PostgREST
export const MAX_ROWS = 20000; // سقف مطلق (برای جلوگیری از مصرف بی‌پایان)
const ADS_COLS = 'token,title,price,km,year,condition,is_deal,created_at';
const SECRET_PARAMS = ['key', 'password', 'pass', 'secret', 'token', 'admin_key', 'adminkey', 'x-admin-key'];

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// همه‌ی آگهی‌های یک دیده‌بان را صفحه‌به‌صفحه می‌خواند. خطا ⇒ throw (هیچ‌وقت نتیجه‌ی ناقص را کامل جا نمی‌زند).
// خروجی: { rows, complete, total, pages }
export async function fetchAllAds(client, watchId, since, { pageSize = PAGE_SIZE, maxRows = MAX_ROWS } = {}) {
  const rows = [];
  let total = null;
  let pages = 0;
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1;
    const { data, error, count } = await client
      .from('ads')
      .select(ADS_COLS, { count: 'exact' })
      .eq('watch_id', watchId)
      .eq('excluded', false)
      .not('price', 'is', null)
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .order('token', { ascending: true })
      .range(from, to);
    if (error) {
      const e = new Error(error.message || String(error));
      e.code = 'ads_fetch_failed';
      e.watch = watchId;
      throw e;
    }
    pages++;
    const got = data || [];
    rows.push(...got);
    if (typeof count === 'number') total = count;
    if (!got.length) break; // سرور چیزی نداد
    if (total != null && rows.length >= total) break; // کامل
    if (total == null && got.length < pageSize) break; // بدون count: صفحه‌ی آخر
  }
  const complete = total != null ? rows.length >= total : rows.length < maxRows;
  return { rows, complete, total: total ?? rows.length, pages };
}

export function compareWatch(w, ads) {
  const A = analyzeWatch(ads, w);
  let v1Deals = 0, v1AndV2 = 0, v1NotV2 = 0, v2NotV1 = 0;
  const list = [];
  for (const a of ads) {
    const l = legacyEvaluate(a, ads, w);
    const v = A.byToken.get(a.token);
    const v2Deal = !!v && (v.status === 'strong' || v.status === 'review');
    if (l.isDeal) v1Deals++;
    if (l.isDeal && v2Deal) v1AndV2++;
    if (l.isDeal && !v2Deal) v1NotV2++;
    if (!l.isDeal && v2Deal) v2NotV1++;
    if (l.isDeal || v2Deal || v?.status === 'suspicious')
      list.push({
        token: a.token,
        title: a.title,
        price: a.price,
        v1: l.isDeal ? { med: l.med, pctBelow: l.pctBelow } : l.skipped ? `skipped:${l.skipped}` : false,
        v2: v && {
          status: STATUS_FA[v.status],
          ref: v.ref,
          diff: v.diff,
          pctBelow: v.pctBelow != null ? Math.round(v.pctBelow * 1000) / 10 : null,
          nComps: v.nComps,
          confidence: Math.round(v.confidence * 100) / 100,
          z: v.z != null ? Math.round(v.z * 10) / 10 : null,
          reasons: v.reasons,
          flags: v.flags,
          model: v.model,
        },
      });
  }
  return {
    v2Stats: Object.fromEntries(Object.entries(A.stats).map(([k, n]) => [STATUS_FA[k], n])),
    v1Deals,
    v1AndV2,
    v1NotV2,
    v2NotV1,
    list,
  };
}

// deps: { isAdmin(req)→bool, getDb()→client, now?: Date }
export async function handleShadow(req, deps) {
  // ۱) احراز هویت فقط با هدر (Authorization: Bearer … یا x-admin-key) از طریق isAdmin موجود
  if (!deps.isAdmin(req)) return json({ error: 'unauthorized' }, 401);

  const url = new URL(req.url);
  // ۲) هیچ رمزی نباید در URL بیاید؛ اگر آمد، درخواست رد می‌شود (و مقدارش هرگز در پاسخ تکرار نمی‌شود)
  for (const k of url.searchParams.keys()) {
    if (SECRET_PARAMS.includes(k.toLowerCase()))
      return json({ error: 'secrets_in_url_not_allowed', hint: 'رمز را فقط در هدر x-admin-key یا Authorization بفرست، نه در URL.' }, 400);
  }
  const onlyRaw = url.searchParams.get('watch');
  let only = null;
  if (onlyRaw != null) {
    if (!/^\d+$/.test(onlyRaw)) return json({ error: 'bad_watch_id' }, 400);
    only = Number(onlyRaw);
  }

  let client;
  try {
    client = deps.getDb();
  } catch (e) {
    return json({ error: 'db_unavailable', detail: String(e.message || e) }, 500);
  }

  // ۳) دیده‌بان‌ها
  let q = client.from('watches').select('*').order('id');
  if (only != null) q = q.eq('id', only);
  const { data: watches, error: wErr } = await q;
  if (wErr) return json({ error: 'watches_fetch_failed', detail: wErr.message || String(wErr) }, 502);
  if (only != null && !(watches || []).length) return json({ error: 'watch_not_found' }, 404);

  const since = new Date((deps.now ?? new Date()).getTime() - 30 * 86400_000).toISOString();
  const result = [];
  let partial = false;
  for (const w of watches || []) {
    let got;
    try {
      got = await fetchAllAds(client, w.id, since);
    } catch (e) {
      // خطای دریافت آگهی‌ها: پاسخِ صریحِ خطا؛ هیچ نتیجه‌ی ناقصی به‌عنوان موفق برنمی‌گردد
      return json({ error: 'ads_fetch_failed', watch: w.id, detail: String(e.message || e) }, 502);
    }
    if (!got.complete) partial = true;
    const cmp = compareWatch(w, got.rows);
    result.push({
      watch: w.label,
      watchId: w.id,
      ads: got.rows.length,
      totalInDb: got.total,
      complete: got.complete,
      pages: got.pages,
      ...(got.complete ? {} : { warning: `فقط ${got.rows.length} از ${got.total} آگهی خوانده شد؛ نتیجه‌ی این دیده‌بان ناقص است.` }),
      ...cmp,
      list: only != null ? cmp.list : cmp.list.slice(0, 15),
    });
  }
  return json({ ok: true, engine: PRICING_VERSION, readOnly: true, partial, result });
}
