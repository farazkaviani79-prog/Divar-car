// API ربات بله شبیه تلگرام است: https://tapi.bale.ai/bot<TOKEN>/<method>
export async function baleCall(method, payload) {
  const token = process.env.BALE_BOT_TOKEN;
  if (!token) return { ok: false, description: 'BALE_BOT_TOKEN missing' };
  try {
    const r = await fetch(`https://tapi.bale.ai/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await r.json();
  } catch (e) {
    return { ok: false, description: String(e.message || e) };
  }
}

export async function sendBale(text, extra = {}, chatId = process.env.BALE_CHAT_ID) {
  if (!chatId) return false;
  const r = await baleCall('sendMessage', { chat_id: chatId, text, ...extra });
  return !!r?.ok;
}
