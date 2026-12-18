import { db } from './db';
import { baleCall } from './bale';
import { postUrl } from './divar';
import { toEnDigits, fmtToman, fmtNum } from './persian';
import {
  BODY_MODES, CHASSIS_MODES, BODY_MODE_LABEL, CHASSIS_MODE_LABEL,
  nextBodyMode, nextChassisMode, effectiveModes, legacyModeFrom,
} from './condGate';

// مدل‌های آماده — متن دوم همان عبارتی است که در دیوار جستجو می‌شود
export const PRESETS = [
  ['پراید ۱۳۱', 'پراید 131'],
  ['پراید ۱۱۱', 'پراید 111'],
  ['پراید ۱۳۲', 'پراید 132'],
  ['پراید صبا', 'پراید صبا'],
  ['تیبا', 'تیبا'],
  ['ساینا', 'ساینا'],
  ['کوییک', 'کوییک'],
  ['شاهین', 'شاهین'],
  ['پژو ۲۰۶ تیپ ۲', 'پژو 206 تیپ 2'],
  ['پژو ۲۰۶ تیپ ۵', 'پژو 206 تیپ 5'],
  ['پژو ۲۰۷ دنده‌ای', 'پژو 207 دنده ای'],
  ['پژو ۲۰۷ اتومات', 'پژو 207 اتوماتیک'],
  ['پژو ۴۰۵', 'پژو 405'],
  ['پژو پارس', 'پژو پارس'],
  ['سمند', 'سمند'],
  ['دنا پلاس', 'دنا پلاس'],
  ['رانا', 'رانا'],
  ['تارا', 'تارا'],
  ['رنو ال ۹۰', 'ال 90'],
  ['هایما', 'هایما'],
];

const YEARS = [1380, 1385, 1390, 1393, 1395, 1397, 1398, 1400, 1401, 1402, 1403, 1404];

const BTN = {
  add: '➕ افزودن ماشین',
  list: '📋 ماشین‌های من',
  deals: '🔥 فرصت‌های اخیر',
  scan: '🔍 اسکن الان',
};

const MAIN_KB = {
  keyboard: [
    [{ text: BTN.add }, { text: BTN.list }],
    [{ text: BTN.deals }, { text: BTN.scan }],
  ],
  resize_keyboard: true,
};

const CANCEL_ROW = [{ text: '❌ لغو', callback_data: 'x' }];

const MODES = {
  strict: '🛡 فقط بدنه و شاسی سالم',
  lenient: '🛡 سالم یا اعلام‌نشده',
  any: '⚪️ وضعیت بدنه مهم نیست',
};
const NEXT_MODE = { strict: 'lenient', lenient: 'any', any: 'strict' };

// ---------- helpers ----------
const send = (chat, text, reply_markup) => baleCall('sendMessage', { chat_id: chat, text, reply_markup });
const edit = (chat, message_id, text, reply_markup) =>
  baleCall('editMessageText', { chat_id: chat, message_id, text, reply_markup });

async function getState(chat) {
  const { data } = await db().from('bot_state').select('*').eq('chat_id', String(chat)).maybeSingle();
  return data || { chat_id: String(chat), step: null, draft: {} };
}
async function setState(chat, step, draft = {}) {
  await db()
    .from('bot_state')
    .upsert({ chat_id: String(chat), step, draft, updated_at: new Date().toISOString() });
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

function yearsKb(prefix, min = 0) {
  const btns = YEARS.filter((y) => y >= min).map((y) => ({ text: fmtNum(y).replace(/٬/g, ''), callback_data: `${prefix}:${y}` }));
  return { inline_keyboard: [...chunk(btns, 4), [{ text: 'مهم نیست', callback_data: `${prefix}:0` }], CANCEL_ROW] };
}

function parseMoney(text) {
  const n = Number(toEnDigits(text).replace(/[^\d.]/g, ''));
  if (!n) return null;
  if (/میلیارد/.test(text)) return Math.round(n * 1e9);
  return n < 100_000 ? Math.round(n * 1e6) : Math.round(n); // «850» یعنی ۸۵۰ میلیون
}

const yr = (y) => (y ? fmtNum(y).replace(/٬/g, '') : '—');

function watchLine(w, i) {
  return `${fmtNum(i + 1)}. ${w.active ? '🟢' : '⏸'} ${w.label}\n    سال ${yr(w.year_min)} تا ${yr(w.year_max)} · سقف ${w.max_price ? fmtToman(w.max_price) : 'ندارد'}\n    ${BODY_MODE_LABEL[effectiveModes(w).body]}\n    ${CHASSIS_MODE_LABEL[effectiveModes(w).chassis]}`;
}

async function listPayload() {
  const { data: ws } = await db().from('watches').select('*').order('id');
  if (!ws?.length) return { text: 'هنوز ماشینی اضافه نکرده‌ای. «➕ افزودن ماشین» را بزن.', kb: undefined };
  const rows = ws.map((w) => [
    { text: `${w.active ? '⏸' : '▶️'} ${w.label}`, callback_data: `w:t:${w.id}` },
    { text: '🎨 بدنه', callback_data: `w:b:${w.id}` },
    { text: '🔩 شاسی', callback_data: `w:s:${w.id}` },
    { text: '🗑', callback_data: `w:d:${w.id}` },
  ]);
  return { text: `ماشین‌هایی که دنبالشان می‌گردم:\n\n${ws.map(watchLine).join('\n')}\n\n⏸/▶️ توقف یا فعال · 🎨 تغییر شرط بدنه (رنگ) · 🔩 تغییر شرط شاسی · 🗑 حذف`, kb: { inline_keyboard: rows } };
}

// ---------- flows ----------
async function startAdd(chat) {
  await setState(chat, 'pick_model', {});
  const btns = PRESETS.map(([label], i) => ({ text: label, callback_data: `m:${i}` }));
  await send(chat, 'کدام ماشین؟', {
    inline_keyboard: [...chunk(btns, 2), [{ text: '✍️ نوشتن دستی', callback_data: 'm:custom' }], CANCEL_ROW],
  });
}

async function askYearMin(chat, draft, msgId) {
  await setState(chat, 'year_min', draft);
  const text = `${draft.label}\n\nاز چه سالی به بعد؟`;
  msgId ? await edit(chat, msgId, text, yearsKb('y1')) : await send(chat, text, yearsKb('y1'));
}

async function askPrice(chat, draft, msgId) {
  await setState(chat, 'price', draft);
  const text = `${draft.label} · سال ${yr(draft.year_min)} تا ${yr(draft.year_max)}\n\nسقف قیمت را به میلیون تومان بنویس.\nمثلاً: 850  (یعنی ۸۵۰ میلیون)\nیا: 1.7 میلیارد`;
  const kb = { inline_keyboard: [[{ text: 'بدون سقف (فقط زیر قیمت بازار)', callback_data: 'p:0' }], CANCEL_ROW] };
  msgId ? await edit(chat, msgId, text, kb) : await send(chat, text, kb);
}

async function askCondition(chat, draft, msgId) {
  await setState(chat, 'body_mode', draft);
  const text = `${draft.label} · سقف ${draft.max_price ? fmtToman(draft.max_price) : 'ندارد'}\n\n🎨 وضعیت بدنه (رنگ)؟\n(اگر در دیوار پر نشده باشد، توضیحات آگهی خوانده می‌شود. شاسی را در مرحله بعد جدا تعیین می‌کنی)`;
  const kb = {
    inline_keyboard: [...BODY_MODES.map((m) => [{ text: BODY_MODE_LABEL[m], callback_data: `bm:${m}` }]), CANCEL_ROW],
  };
  msgId ? await edit(chat, msgId, text, kb) : await send(chat, text, kb);
}

async function askChassis(chat, draft, msgId) {
  await setState(chat, 'chassis_mode', draft);
  const text = `${draft.label}\n${BODY_MODE_LABEL[draft.body_mode]}\n\n🔩 وضعیت شاسی؟`;
  const kb = {
    inline_keyboard: [...CHASSIS_MODES.map((m) => [{ text: CHASSIS_MODE_LABEL[m], callback_data: `sm:${m}` }]), CANCEL_ROW],
  };
  msgId ? await edit(chat, msgId, text, kb) : await send(chat, text, kb);
}

async function saveWatch(chat, draft) {
  const row = {
    label: draft.label,
    query: draft.query,
    city_id: '1',
    year_min: draft.year_min || null,
    year_max: draft.year_max || null,
    max_price: draft.max_price || null,
    discount_pct: 10,
    condition_mode: 'strict',
  };
  if (draft.body_mode || draft.chassis_mode) {
    const bm = BODY_MODES.includes(draft.body_mode) ? draft.body_mode : 'strict';
    const cm = CHASSIS_MODES.includes(draft.chassis_mode) ? draft.chassis_mode : 'strict';
    row.body_mode = bm;
    row.chassis_mode = cm;
    row.condition_mode = legacyModeFrom(bm, cm);
  } else {
    row.condition_mode = draft.condition_mode || 'strict';
  }
  const { error } = await db().from('watches').insert(row);
  await setState(chat, null, {});
  if (error) return send(chat, `خطا در ذخیره: ${error.message}`, MAIN_KB);
  await send(
    chat,
    `✅ اضافه شد: ${row.label}\nسال ${yr(row.year_min)} تا ${yr(row.year_max)} · سقف ${row.max_price ? fmtToman(row.max_price) : 'ندارد'}\n${row.body_mode ? `${BODY_MODE_LABEL[row.body_mode]}\n${CHASSIS_MODE_LABEL[row.chassis_mode]}` : MODES[row.condition_mode]}\n\nهر ۲۰ دقیقه دیوار تهران را می‌گردم و آگهی‌های ارزان را همین‌جا می‌فرستم.`,
    MAIN_KB
  );
}

async function showDeals(chat) {
  const { data } = await db()
    .from('ads')
    .select('*, watches(label)')
    .eq('is_deal', true)
    .order('created_at', { ascending: false })
    .limit(8);
  if (!data?.length) return send(chat, 'فعلاً فرصتی پیدا نشده. هر وقت پیدا شود خودم خبر می‌دهم.', MAIN_KB);
  const text = data
    .map(
      (a) =>
        `🚗 ${a.title}\n💰 ${fmtToman(a.price)}${a.median_price ? ` · میانه ${fmtToman(a.median_price)}` : ''}\n📅 ${yr(a.year)} · 🛣 ${a.km != null ? fmtNum(a.km) : '—'} km\n${a.condition === 'healthy' ? '🛡 بدنه و شاسی سالم' : a.condition === 'damaged' ? '⚠️ آسیب‌دیده' : '❔ وضعیت اعلام نشده'}\n${postUrl(a.token)}`
    )
    .join('\n\n');
  return send(chat, text, MAIN_KB);
}

// ---------- entry ----------
// خروجی: اگر 'scan' برگرداند، route بعد از پاسخ، اسکن را اجرا می‌کند
export async function handleUpdate(u) {
  const owner = String(process.env.BALE_CHAT_ID || '');

  // ----- دکمه‌های شیشه‌ای -----
  if (u.callback_query) {
    const cq = u.callback_query;
    const chat = cq.message?.chat?.id;
    const msgId = cq.message?.message_id;
    const data = cq.data || '';
    await baleCall('answerCallbackQuery', { callback_query_id: cq.id });
    if (String(chat) !== owner) return;

    const st = await getState(chat);
    const draft = st.draft || {};

    if (data === 'x') {
      await setState(chat, null, {});
      await edit(chat, msgId, 'لغو شد.');
      return;
    }
    if (data.startsWith('m:')) {
      const v = data.slice(2);
      if (v === 'custom') {
        await setState(chat, 'custom_query', {});
        await edit(chat, msgId, 'اسم ماشین را دقیقاً همان‌طور که در دیوار جستجو می‌کنی بنویس.\nمثلاً: پژو 206 صندوق دار', { inline_keyboard: [CANCEL_ROW] });
        return;
      }
      const p = PRESETS[Number(v)];
      if (!p) return;
      return askYearMin(chat, { label: p[0], query: p[1] }, msgId);
    }
    if (data.startsWith('y1:')) {
      const y = Number(data.slice(3));
      const d = { ...draft, year_min: y || null };
      await setState(chat, 'year_max', d);
      await edit(chat, msgId, `${d.label} · از سال ${yr(d.year_min)}\n\nتا چه سالی؟`, yearsKb('y2', y || 0));
      return;
    }
    if (data.startsWith('y2:')) {
      const y = Number(data.slice(3));
      return askPrice(chat, { ...draft, year_max: y || null }, msgId);
    }
    if (data === 'p:0') {
      return askCondition(chat, { ...draft, max_price: null }, msgId);
    }
    if (data.startsWith('bm:')) {
      const m = data.slice(3);
      return askChassis(chat, { ...draft, body_mode: BODY_MODES.includes(m) ? m : 'strict' }, msgId);
    }
    if (data.startsWith('sm:')) {
      const m = data.slice(3);
      const cm = CHASSIS_MODES.includes(m) ? m : 'strict';
      await edit(chat, msgId, `${draft.label}\n${BODY_MODE_LABEL[draft.body_mode] || ''}\n${CHASSIS_MODE_LABEL[cm]}`);
      return saveWatch(chat, { ...draft, chassis_mode: cm });
    }
    if (data.startsWith('c:')) {
      const mode = data.slice(2);
      await edit(chat, msgId, `${draft.label} · ${MODES[mode] || ''}`);
      return saveWatch(chat, { ...draft, condition_mode: MODES[mode] ? mode : 'strict' });
    }
    if (data.startsWith('w:')) {
      const [, action, id] = data.split(':');
      if (action === 't') {
        const { data: w } = await db().from('watches').select('active').eq('id', id).single();
        if (w) await db().from('watches').update({ active: !w.active }).eq('id', id);
      } else if (action === 'c') {
        const { data: w } = await db().from('watches').select('condition_mode').eq('id', id).single();
        if (w) await db().from('watches').update({ condition_mode: NEXT_MODE[w.condition_mode || 'strict'] }).eq('id', id);
      } else if (action === 'b' || action === 's') {
        const { data: w } = await db().from('watches').select('condition_mode,body_mode,chassis_mode').eq('id', id).single();
        if (w) {
          const m = effectiveModes(w);
          const body = action === 'b' ? nextBodyMode(m.body) : m.body;
          const chassis = action === 's' ? nextChassisMode(m.chassis) : m.chassis;
          await db().from('watches').update({ body_mode: body, chassis_mode: chassis, condition_mode: legacyModeFrom(body, chassis) }).eq('id', id);
        }
      } else if (action === 'd') {
        await db().from('watches').delete().eq('id', id);
      }
      const { text, kb } = await listPayload();
      await edit(chat, msgId, text, kb);
      return;
    }
    return;
  }

  // ----- پیام متنی -----
  const m = u.message;
  if (!m?.chat) return;
  const chat = m.chat.id;
  const text = (m.text || '').trim();

  if (String(chat) !== owner) {
    await send(chat, `این ربات خصوصی است.\nشناسه‌ی شما: ${chat}`);
    return;
  }

  if (text === '/start' || text === 'منو' || text === '/menu') {
    await setState(chat, null, {});
    await send(chat, 'سلام 👋\nاز منوی پایین انتخاب کن.', MAIN_KB);
    return;
  }
  if (text === BTN.add) return startAdd(chat);
  if (text === BTN.list) {
    await setState(chat, null, {});
    const { text: t, kb } = await listPayload();
    await send(chat, t, kb);
    return;
  }
  if (text === BTN.deals) return showDeals(chat);
  if (text === BTN.scan) {
    await send(chat, '⏳ در حال اسکن دیوار… (تا یک دقیقه)', MAIN_KB);
    return 'scan';
  }

  // ورودی‌های مرحله‌ای
  const st = await getState(chat);
  if (st.step === 'custom_query' && text) {
    return askYearMin(chat, { label: text, query: text });
  }
  if (st.step === 'price' && text) {
    const n = parseMoney(text);
    if (!n) return send(chat, 'عدد را متوجه نشدم. مثلاً بنویس 850');
    return askCondition(chat, { ...st.draft, max_price: n });
  }

  await send(chat, 'از منوی پایین انتخاب کن.', MAIN_KB);
}

export async function reportScan(summary) {
  const lines = summary.map((s) =>
    s.error
      ? `⚠️ ${s.watch}: خطا (${s.error})`
      : s.skipped
      ? `⏭ ${s.watch}: نوبت بعد`
      : `• ${s.watch}: ${fmtNum(s.found)} آگهی، ${fmtNum(s.new)} جدید، ${fmtNum(s.deals)} فرصت`
  );
  await send(process.env.BALE_CHAT_ID, `✅ اسکن تمام شد\n\n${lines.join('\n') || 'هیچ ماشین فعالی نداری.'}`, MAIN_KB);
}
