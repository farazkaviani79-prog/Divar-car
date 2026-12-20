import { db } from '@/lib/db';
import { postUrl } from '@/lib/divar';
import { fmtToman, fmtNum } from '@/lib/persian';

export const dynamic = 'force-dynamic';

function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${fmtNum(m)} دقیقه پیش`;
  const h = Math.round(m / 60);
  if (h < 24) return `${fmtNum(h)} ساعت پیش`;
  return `${fmtNum(Math.round(h / 24))} روز پیش`;
}

export default async function Home() {
  // این صفحه فقط فرصت‌های «لیست اصلی» را نشان می‌دهد؛ ماشین‌های کاربران (owner_chat_id) خصوصی‌اند
  const { data: ws } = await db().from('watches').select('id,owner_chat_id');
  const mainIds = (ws || []).filter((w) => !w.owner_chat_id).map((w) => w.id);
  const [{ data: deals, error }, { count }] = await Promise.all([
    mainIds.length
      ? db()
          .from('ads')
          .select('*, watches(label)')
          .in('watch_id', mainIds)
          .eq('is_deal', true)
          .order('created_at', { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
    db().from('ads').select('token', { count: 'exact', head: true }),
  ]);

  return (
    <>
      <h1>فرصت‌های خرید</h1>
      <p className="sub">
        آگهی‌هایی که از میانه‌ی بازار ارزان‌ترند یا زیر سقف قیمت تو هستند · {fmtNum(count || 0)} آگهی بررسی‌شده
      </p>
      {error && <p className="err">{error.message}</p>}
      {!deals?.length ? (
        <p className="empty">هنوز موردی پیدا نشده. از صفحه‌ی «مدل‌ها» ماشین‌هایت را اضافه کن.</p>
      ) : (
        <div className="grid">
          {deals.map((a) => {
            const pct = a.median_price ? Math.round(((a.median_price - a.price) / a.median_price) * 100) : null;
            return (
              <a key={`${a.token}-${a.watch_id}`} className="card" href={postUrl(a.token)} target="_blank" rel="noreferrer">
                {a.image ? <img src={a.image} alt="" loading="lazy" /> : null}
                <div className="body">
                  <span className="tag">{a.watches?.label} · {ago(a.created_at)}</span>
                  <span className="t">{a.title}</span>
                  <span className="price">{fmtToman(a.price)}</span>
                  <span className="meta">
                    سال {a.year ? fmtNum(a.year) : '—'} · کارکرد {a.km != null ? fmtNum(a.km) : '—'}
                    {a.median_price ? ` · میانه ${fmtToman(a.median_price)}` : ''}
                  </span>
                  {pct > 0 && <span className="badge">{fmtNum(pct)}٪ زیر بازار</span>}
                  <span className="meta">
                    {a.condition === 'healthy'
                      ? '🛡 بدنه و شاسی سالم'
                      : a.condition === 'damaged'
                      ? '⚠️ بدنه/شاسی آسیب‌دیده'
                      : '❔ وضعیت بدنه/شاسی اعلام نشده'}
                  </span>
                </div>
              </a>
            );
          })}
        </div>
      )}
    </>
  );
}
