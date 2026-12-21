import { db } from '@/lib/db';
import { fmtNum } from '@/lib/persian';
import { salesConfig } from '@/lib/sales';
import { fmtToman } from '@/lib/persian';

export const dynamic = 'force-dynamic';

// صفحه‌ی عمومیِ معرفی. فهرست فرصت‌ها (قیمت/لینک آگهی) عمداً اینجا نیست؛ فقط برای اعضا در ربات بله ارسال می‌شود.
export default async function Home() {
  let count = 0;
  try {
    const r = await db().from('ads').select('token', { count: 'exact', head: true });
    count = r.count || 0;
  } catch {}
  const c = salesConfig();
  const bot = String(process.env.BALE_BOT_USERNAME || '').replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
  return (
    <>
      <h1>ماشین‌یاب دیوار</h1>
      <p className="sub">آگهی‌های خودروی دیوار تهران، با قیمت زیر بازار و بدنه و شاسی سالم؛ مستقیم در بله.</p>
      <div className="card" style={{ padding: 20, lineHeight: 2 }}>
        <p>✅ بررسی خودکار دیوار هر ۲۰ دقیقه ({fmtNum(count)} آگهی بررسی‌شده)</p>
        <p>✅ مقایسه‌ی قیمت با میانه‌ی بازار</p>
        <p>✅ فقط ماشین‌های با بدنه و شاسی سالم</p>
        <p>✅ هشدار فوری در ربات بله</p>
        <p>💰 {fmtToman(c.price)} برای {fmtNum(c.days)} روز · پرداخت کارت‌به‌کارت</p>
        <p>🎁 با اولین ورود به ربات، ۱۰ فرصت نمونه را رایگان می‌بینی.</p>
        {bot ? (
          <p><a className="badge" href={`https://ble.ir/${bot}`} target="_blank" rel="noreferrer">ورود به ربات در بله</a></p>
        ) : (
          <p>برای شروع، ربات را در بله باز کن و /start بفرست.</p>
        )}
      </div>
    </>
  );
}
