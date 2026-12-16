// مقایسه‌ی فقط‌خواندنیِ v1 و v2 روی داده‌ی واقعی. هیچ چیزی در دیتابیس نمی‌نویسد و پیام نمی‌فرستد.
//   /api/shadow?key=رمز_ادمین            ← خلاصه‌ی همه‌ی دیده‌بان‌ها
//   /api/shadow?key=رمز_ادمین&watch=4    ← یک دیده‌بان، با فهرست آگهی‌ها
import { db } from '@/lib/db';
import { analyzeWatch, STATUS_FA, PRICING_VERSION } from '@/lib/pricing';
import { legacyEvaluate } from '@/lib/pricing_legacy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(req) {
  const url = new URL(req.url);
  if (!process.env.ADMIN_PASSWORD || url.searchParams.get('key') !== process.env.ADMIN_PASSWORD)
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const only = url.searchParams.get('watch');
    let q = db().from('watches').select('*').order('id');
    if (only) q = q.eq('id', Number(only));
    const { data: watches, error } = await q;
    if (error) throw new Error(error.message);

    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const result = [];
    for (const w of watches) {
      const { data } = await db()
        .from('ads')
        .select('token,title,price,km,year,condition,is_deal,created_at')
        .eq('watch_id', w.id)
        .eq('excluded', false)
        .not('price', 'is', null)
        .gte('created_at', since)
        .order('created_at')
        .limit(2000);
      const ads = data || [];
      const A = analyzeWatch(ads, w);
      let v1Deals = 0, v1AndV2 = 0, v1NotV2 = 0, v2NotV1 = 0;
      const list = [];
      for (const a of ads) {
        const l = legacyEvaluate(a, ads, w);
        const v = A.byToken.get(a.token);
        const v2Deal = v && (v.status === 'strong' || v.status === 'review');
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
            },
          });
      }
      result.push({
        watch: w.label,
        ads: ads.length,
        v2Stats: Object.fromEntries(Object.entries(A.stats).map(([k, n]) => [STATUS_FA[k], n])),
        v1Deals,
        v1AndV2,
        v1NotV2,
        v2NotV1,
        list: only ? list : list.slice(0, 15),
      });
    }
    return Response.json({ ok: true, engine: PRICING_VERSION, readOnly: true, result });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 500 });
  }
}
