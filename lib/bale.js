// API ربات بله شبیه تلگرام است: https://tapi.bale.ai/bot<TOKEN>/<method>
const seen = new Set();
// علت شکست ارسال را (بدون توکن) یک‌بار برای هر نوع خطا در لاگ می‌نویسد؛ قبلاً شکست‌ها کاملاً بی‌صدا بودند.
function logFail(method, status, desc, token) {
  let d = String(desc ?? '');
  if (token) d = d.split(token).join('***');
  const key = `${method}|${status}|${d}`;
  if (seen.has(key)) return;
  seen.add(key);
  console.error(`bale ${method} failed: http=${status ?? '-'} ${d}`.slice(0, 300));
}

export async function baleCall(method, payload) {
  const token = process.env.BALE_BOT_TOKEN;
  if (!token) {
    logFail(method, null, 'BALE_BOT_TOKEN missing');
    return { ok: false, description: 'BALE_BOT_TOKEN missing' };
  }
  try {
    const r = await fetch(`https://tapi.bale.ai/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const j = await r.json();
    if (!j?.ok) logFail(method, r.status, j?.description || j?.error_code, token);
    return j;
  } catch (e) {
    logFail(method, null, e?.cause?.code || e?.cause?.message || e?.message || e, token);
    return { ok: false, description: String(e.message || e) };
  }
}

export async function sendBale(text, extra = {}, chatId = process.env.BALE_CHAT_ID) {
  if (!chatId) {
    logFail('sendMessage', null, 'BALE_CHAT_ID/chat missing');
    return false;
  }
  const r = await baleCall('sendMessage', { chat_id: chatId, text, ...extra });
  return !!r?.ok;
}
