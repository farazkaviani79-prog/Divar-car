// فروش اشتراک در ربات بله (کارت‌به‌کارت). بدون تغییر دیتابیس: وضعیت کاربر در app_users.note
//   note = 'trial' ⇒ ثبت‌نام‌شده، هنوز نخریده (فقط ۱۰ نمونه + خرید)  |  'paid' ⇒ اشتراک پرداخت‌شده  |  null ⇒ کاربر دستیِ مدیر
// فیش پرداخت در بله برای مدیر ارسال می‌شود (عکس + دکمه‌ی تأیید/رد)؛ تأیید ⇒ ۳۰ روز اشتراک.
import { db } from './db';
import { postUrl } from './divar';
import { fmtToman, fmtNum } from './persian';
import { cleanName, isExpired } from './users';

const DAY = 86400_000;
export const TRIAL = 'trial';
export const PAID = 'paid';
export const SAMPLE_COUNT = 10;
export const MEMBER_DAYS = 30;

// تنظیمات از env: SALES_CARD_NUMBER (الزامی برای فعال شدن فروش)، SALES_CARD_HOLDER، SALES_PRICE (پیش‌فرض ۳۹۰۰۰۰ تومان)، SALES_SUPPORT (اختیاری)
export function salesConfig(env = process.env) {
  const card = String(env.SALES_CARD_NUMBER ?? '').replace(/\D/g, '');
  const price = Number(String(env.SALES_PRICE ?? '').replace(/\D/g, '')) || 390_000;
  return {
    card: card.length >= 12 ? card : null,
    holder: cleanName(env.SALES_CARD_HOLDER),
    price,
    support: cleanName(env.SALES_SUPPORT),
    days: MEMBER_DAYS,
  };
}
export const fmtCard = (c) => String(c).replace(/(\d{4})(?=\d)/g, '$1-');

export const isTrial = (u) => u?.note === TRIAL;
// کاربری که هنوز محتوای کامل ندارد: آزمایشی یا اشتراکِ تمام‌شده (مالک هرگز)
export const isLocked = (u) => !!u && !u.owner && (isTrial(u) || u.expired);

// ثبت‌نام اولیه. خروجی: 'created' | 'exists' | 'blocked' (مدیر غیرفعالش کرده) | 'error'
export async function ensureTrial(chat, from = {}) {
  const id = String(chat);
  const { data: ex, error: e0 } = await db().from('app_users').select('chat_id,active').eq('chat_id', id).maybeSingle();
  if (e0) return 'error';
  if (ex) return ex.active ? 'exists' : 'blocked';
  const name = cleanName([from.first_name, from.last_name].filter(Boolean).join(' ') || (from.username ? `@${from.username}` : ''));
  const now = new Date().toISOString();
  const { error } = await db().from('app_users').upsert(
    { chat_id: id, name, role: 'viewer', active: true, expires_at: null, note: TRIAL, updated_at: now },
    { onConflict: 'chat_id', ignoreDuplicates: true }
  );
  return error ? 'error' : 'created';
}

// تأیید پرداخت ⇒ ۳۰ روز از «انقضای فعلی یا الان (هرکدام دیرتر)». خروجی: { ok, expires_at } | { error }
export async function approvePayment(chat, now = Date.now()) {
  const id = String(chat);
  const { data: cur } = await db().from('app_users').select('*').eq('chat_id', id).maybeSingle();
  if (!cur) return { error: 'کاربر پیدا نشد' };
  const base = !isTrial(cur) && cur.expires_at && !isExpired(cur, now) ? new Date(cur.expires_at).getTime() : now;
  const expires_at = new Date(base + MEMBER_DAYS * DAY).toISOString();
  const { error } = await db().from('app_users').update({ note: PAID, active: true, expires_at, updated_at: new Date(now).toISOString() }).eq('chat_id', id);
  if (error) return { error: error.message };
  return { ok: true, expires_at };
}

const mainWatchIds = async () => {
  const { data } = await db().from('watches').select('id,owner_chat_id');
  return (data || []).filter((w) => !w.owner_chat_id).map((w) => w.id);
};

// ۱۰ فرصت اخیرِ لیست اصلی. tokens داده شود ⇒ همان‌ها (نمونه‌ی ثابتِ هر کاربر؛ با درخواست دوباره آگهی تازه نمی‌گیرد)
export async function sampleDeals(tokens = null, limit = SAMPLE_COUNT) {
  const ids = await mainWatchIds();
  if (!ids.length) return [];
  let q = db().from('ads').select('*, watches(label)').in('watch_id', ids).eq('is_deal', true);
  if (tokens?.length) q = q.in('token', tokens);
  const { data } = await q.order('created_at', { ascending: false }).limit(tokens?.length ? 200 : 60);
  const seen = new Set();
  const out = [];
  for (const a of data || []) {
    if (seen.has(a.token)) continue;
    seen.add(a.token);
    out.push(a);
    if (out.length >= limit) break;
  }
  return out;
}

export function dealText(a) {
  const pct = a.median_price ? Math.round(((a.median_price - a.price) / a.median_price) * 100) : null;
  const yr = a.year ? fmtNum(a.year).replace(/٬/g, '') : '—';
  return [
    `🚗 ${a.title}`,
    `💰 ${fmtToman(a.price)}${pct > 0 ? ` · ${fmtNum(pct)}٪ زیر بازار` : ''}`,
    `📅 ${yr} · 🛣 ${a.km != null ? fmtNum(a.km) : '—'} km`,
    a.condition === 'healthy' ? '🛡 بدنه و شاسی سالم' : a.condition === 'damaged' ? '⚠️ آسیب‌دیده' : '❔ وضعیت اعلام نشده',
    postUrl(a.token),
  ].join('\n');
}

// ---------- متن‌ها ----------
export const T = {
  welcome: (name) =>
    `سلام ${name || ''} 👋\nبه «ماشین‌یاب دیوار» خوش آمدی 🚗\n\nمن آگهی‌های خودروی دیوار تهران را هر ۲۰ دقیقه بررسی می‌کنم، قیمتشان را با بازار مقایسه می‌کنم و فقط ماشین‌هایی را می‌فرستم که زیر قیمت بازارند و بدنه و شاسی سالم دارند؛ بی‌آنکه خودت ساعت‌ها دیوار را بگردی.\n\n🎁 برای آشنایی، این‌ها ${fmtNum(SAMPLE_COUNT)} فرصت اخیری است که پیدا کرده‌ام:`,
  noSamples: 'فعلاً فرصتی برای نمایش نیست؛ ربات هر ۲۰ دقیقه بازار را می‌گردد.',
  afterSamples: 'این‌ها فقط نمونه بودند. اعضا هر فرصت جدید را همان لحظه‌ی پیدا شدن، خودکار در همین چت می‌گیرند 👇',
  offer: (c) =>
    [
      '💎 اشتراک ماشین‌یاب',
      '',
      '✅ هشدار خودکار هر فرصت جدید در همین ربات (اسکن هر ۲۰ دقیقه)',
      '✅ مقایسه‌ی قیمت با میانه‌ی بازار و درصد زیر قیمت',
      '✅ فیلتر بدنه و شاسی سالم (از ارزیابی فروشنده و متن آگهی)',
      '✅ حذف آگهی‌های قسطی/مشکوک و قیمت‌های غیرواقعی',
      '✅ لینک مستقیم آگهی دیوار',
      '',
      `💰 ${fmtToman(c.price)} برای ${fmtNum(c.days)} روز (روزی حدود ${fmtNum(Math.round(c.price / c.days / 1000) * 1000)} تومان)`,
      '',
      `به‌عنوان مثال: ۵٪ تخفیف روی یک ماشین ۵۰۰ میلیونی یعنی ۲۵ میلیون تومان؛ ${fmtNum(Math.round(25_000_000 / c.price))} برابر هزینه‌ی اشتراک.`,
      'فرصت‌های خوب سریع فروخته می‌شوند؛ هرچه زودتر خبردار شوی شانس بیشتری داری.',
      '',
      'ℹ️ ربات قیمت را بررسی می‌کند؛ بازدید فنی و تصمیم نهایی خرید با خودت است.',
    ].join('\n'),
  pay: (c) =>
    [
      '💳 پرداخت کارت‌به‌کارت',
      '',
      `مبلغ: ${fmtToman(c.price)}`,
      `شماره کارت: ${fmtCard(c.card)}`,
      c.holder ? `به نام: ${c.holder}` : null,
      '',
      '۱) مبلغ را واریز کن.',
      '۲) عکس فیش (رسید) را همین‌جا برای من بفرست.',
      `۳) بعد از بررسی، اشتراک ${fmtNum(c.days)} روزه‌ات فعال می‌شود و خبرت می‌کنم.`,
      c.support ? `\nمشکل داشتی: ${c.support}` : null,
    ].filter((x) => x !== null).join('\n'),
  payOff: 'خرید اشتراک به‌زودی فعال می‌شود. همین‌جا بمان؛ وقتی فعال شد خبرت می‌کنم 🙏',
  receiptOk: '🧾 فیشت دریافت شد و برای بررسی رفت. بعد از تأیید همین‌جا خبرت می‌کنم.',
  receiptHint: 'عکس فیش (رسید پرداخت) را بفرست؛ یا اگر عکس نداری، چهار رقم آخر کارت مبدأ و ساعت واریز را بنویس.',
  activated: (until) => `✅ اشتراکت فعال شد تا ${until}\nاز این به بعد هر فرصت جدید را خودکار همین‌جا می‌گیری. آخرین فرصت‌ها:`,
  rejected: (c) => `❌ پرداختت تأیید نشد.\nاگر واریز کرده‌ای، عکس واضح فیش را دوباره بفرست${c.support ? ` یا با ${c.support} در تماس باش` : ''}.`,
  expired: 'اشتراکت تمام شده است ⏳\nبرای ادامه‌ی دریافت فرصت‌ها، اشتراک را تمدید کن 👇',
  help: (c) =>
    `ℹ️ راهنما\n\n• «🎁 نمونه آگهی‌ها» ${fmtNum(SAMPLE_COUNT)} فرصت اخیر را نشان می‌دهد.\n• «💳 خرید اشتراک» روش پرداخت کارت‌به‌کارت (${fmtToman(c.price)} / ${fmtNum(c.days)} روز).\n• بعد از پرداخت فیش را بفرست؛ پس از تأیید، همه‌ی فرصت‌ها خودکار می‌رسد.${c.support ? `\n• پشتیبانی: ${c.support}` : ''}`,
};
