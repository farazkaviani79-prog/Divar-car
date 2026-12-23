// بازخورد 👍/👎 مشتری زیر هشدار. مشتری فقط رأی می‌دهد؛ هیچ آماری یا رأیی را نمی‌بیند. فقط ادمین (صفحه‌ی /feedback) می‌بیند.
// تا وقتی جدول ad_feedback ساخته نشده یا FEEDBACK_BUTTONS=on نباشد، دکمه‌ای نشان داده نمی‌شود و هیچ‌چیز برای مشتری عوض نمی‌شود.
import { db } from './db';

export const REASONS = {
  p: 'قیمت اشتباه بود',
  b: 'وضعیت بدنه اشتباه بود',
  a: 'تبلیغاتی یا قیمت فیک',
  s: 'فروخته شده یا حذف شده',
};
export const feedbackEnabled = () => process.env.FEEDBACK_BUTTONS === 'on';
const TOKEN_RE = /^[A-Za-z0-9_-]{3,40}$/;

// extra برای notifyAll؛ وقتی غیرفعال است {} برمی‌گرداند (پیام دقیقاً مثل قبل)
export function feedbackExtra(token, watchId) {
  if (!feedbackEnabled() || !TOKEN_RE.test(String(token)) || !Number.isInteger(Number(watchId))) return {};
  return {
    reply_markup: {
      inline_keyboard: [[
        { text: '👍 دقیق بود', callback_data: `fb:y:${token}:${watchId}` },
        { text: '👎 مشکل داشت', callback_data: `fb:n:${token}:${watchId}` },
      ]],
    },
  };
}

export const thanksMarkup = { inline_keyboard: [[{ text: '🙏 ممنون از بازخوردت', callback_data: 'fb:z' }]] };
export const reasonsMarkup = (token, watchId) => ({
  inline_keyboard: [
    ...Object.entries(REASONS).map(([k, t]) => [{ text: t, callback_data: `fb:r:${k}:${token}:${watchId}` }]),
    [{ text: 'بی‌خیال', callback_data: 'fb:z' }],
  ],
});

export function parseFeedback(data) {
  const p = String(data || '').split(':');
  if (p[0] !== 'fb') return null;
  if (p[1] === 'z') return { kind: 'noop' };
  if (p[1] === 'y' || p[1] === 'n') {
    const [, , token, wid] = p;
    if (!TOKEN_RE.test(token || '') || !/^\d{1,9}$/.test(wid || '')) return null;
    return { kind: 'vote', vote: p[1] === 'y' ? 1 : -1, token, watch_id: Number(wid) };
  }
  if (p[1] === 'r') {
    const [, , reason, token, wid] = p;
    if (!REASONS[reason] || !TOKEN_RE.test(token || '') || !/^\d{1,9}$/.test(wid || '')) return null;
    return { kind: 'reason', reason, token, watch_id: Number(wid) };
  }
  return null;
}

// هرگز throw نمی‌کند. اگر جدول نبود {ok:false}.
export async function recordFeedback({ token, watch_id, chat_id, vote, reason }) {
  try {
    const { data: ad } = await db()
      .from('ads')
      .select('title,price,median_price,deal_reason,condition,body_state,chassis_state')
      .eq('token', token)
      .eq('watch_id', watch_id)
      .maybeSingle();
    const row = {
      token,
      watch_id,
      chat_id: String(chat_id),
      title: ad?.title ?? null,
      price: ad?.price ?? null,
      median_price: ad?.median_price ?? null,
      deal_reason: ad?.deal_reason ?? null,
      body_state: ad?.body_state ?? null,
      updated_at: new Date().toISOString(),
    };
    if (vote !== undefined) row.vote = vote;
    if (reason !== undefined) row.reason = reason;
    else if (vote === 1) row.reason = null;
    const { error } = await db().from('ad_feedback').upsert(row, { onConflict: 'token,watch_id,chat_id' });
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

// برای ادمین: خلاصه و آخرین 👎‌ها
export async function feedbackSummary(days = 30) {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { data, error } = await db().from('ad_feedback').select('*').gte('updated_at', since).order('updated_at', { ascending: false }).limit(2000);
  if (error) return { error: error.message };
  const rows = data || [];
  const up = rows.filter((r) => r.vote === 1);
  const down = rows.filter((r) => r.vote === -1);
  const byReason = {};
  for (const r of down) byReason[r.reason || 'none'] = (byReason[r.reason || 'none'] || 0) + 1;
  const byWatch = {};
  for (const r of rows) {
    const w = (byWatch[r.watch_id] ||= { up: 0, down: 0 });
    if (r.vote === 1) w.up++;
    else if (r.vote === -1) w.down++;
  }
  return {
    days,
    total: rows.length,
    up: up.length,
    down: down.length,
    accuracy: rows.length ? Math.round((up.length / rows.length) * 100) : null,
    byReason: Object.entries(byReason).map(([k, n]) => ({ reason: k, label: REASONS[k] || 'بدون علت', n })).sort((a, b) => b.n - a.n),
    byWatch: Object.entries(byWatch).map(([id, v]) => ({ watch_id: Number(id), ...v })).sort((a, b) => b.down - a.down),
    recentDown: down.slice(0, 50).map((r) => ({
      token: r.token, watch_id: r.watch_id, title: r.title, price: r.price, median_price: r.median_price,
      reason: REASONS[r.reason] || null, body_state: r.body_state, deal_reason: r.deal_reason, at: r.updated_at,
    })),
  };
}
