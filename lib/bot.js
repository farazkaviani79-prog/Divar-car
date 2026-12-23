import { parseFeedback, recordFeedback, thanksMarkup, reasonsMarkup } from './feedback';
import { db } from './db';
import { baleCall } from './bale';
import { postUrl } from './divar';
import { toEnDigits, fmtToman, fmtNum } from './persian';
import {
  BODY_MODES, CHASSIS_MODES, BODY_MODE_LABEL, CHASSIS_MODE_LABEL,
  nextBodyMode, nextChassisMode, effectiveModes, legacyModeFrom,
} from './condGate';
import { salesConfig, isLocked, isTrial, ensureTrial, approvePayment, sampleDeals, dealText, T as ST, SAMPLE_COUNT } from './sales';
import {
  ROLES, ROLE_LABEL, NEXT_ROLE, DEFAULT_DAYS, getUser, can, scopeOf, inScope, watchesInScope,
  listUsers, addUser, updateUser, removeUser, ownerChat, validChatId,
} from './users';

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
  users: '👥 کاربران',
  buy: '💳 خرید اشتراک',
  renew: '💳 تمدید اشتراک',
  sample: '🎁 نمونه آگهی‌ها',
  help: 'ℹ️ راهنما',
};

// منوی اصلی بر اساس نقش: مشاهده = لیست/فرصت‌ها؛ کامل = + افزودن؛ ادمین = + اسکن و کاربران
export function kbFor(user) {
  if (isLocked(user)) return lockedKb(user);
  const role = user?.role || 'admin';
  const rows = [];
  if (role === 'viewer') rows.push([{ text: BTN.list }, { text: BTN.deals }]);
  else if (role === 'full') rows.push([{ text: BTN.add }, { text: BTN.list }], [{ text: BTN.deals }]);
  else rows.push([{ text: BTN.add }, { text: BTN.list }], [{ text: BTN.deals }, { text: BTN.scan }], [{ text: BTN.users }]);
  return { keyboard: rows, resize_keyboard: true };
}
const lockedKb = (user) => ({ keyboard: [[{ text: user?.expired && !isTrial(user) ? BTN.renew : BTN.buy }], [{ text: BTN.sample }, { text: BTN.help }]], resize_keyboard: true });
const MAIN_KB = kbFor({ role: 'admin' }); // برای reportScan (فقط به مالک)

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

async function listPayload(user) {
  const scope = scopeOf(user);
  const ws = await watchesInScope(scope);
  if (!ws.length)
    return {
      text: can(user, 'manageOwn') ? 'هنوز ماشینی اضافه نکرده‌ای. «➕ افزودن ماشین» را بزن.' : 'فعلاً ماشینی در لیست نیست.',
      kb: undefined,
    };
  if (!can(user, 'manageOwn')) {
    // نقش «مشاهده»: فقط‌خواندنی، بدون دکمه
    return { text: `ماشین‌هایی که دنبالشان می‌گردیم (فقط مشاهده):\n\n${ws.map(watchLine).join('\n')}`, kb: undefined };
  }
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

async function saveWatch(chat, draft, user) {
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
  if (scopeOf(user)) row.owner_chat_id = String(chat); // ماشین کاربر «کامل» مال خودش است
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
  if (error) return send(chat, `خطا در ذخیره: ${error.message}`, kbFor(user));
  await send(
    chat,
    `✅ اضافه شد: ${row.label}\nسال ${yr(row.year_min)} تا ${yr(row.year_max)} · سقف ${row.max_price ? fmtToman(row.max_price) : 'ندارد'}\n${row.body_mode ? `${BODY_MODE_LABEL[row.body_mode]}\n${CHASSIS_MODE_LABEL[row.chassis_mode]}` : MODES[row.condition_mode]}\n\nهر ۲۰ دقیقه دیوار تهران را می‌گردم و آگهی‌های ارزان را همین‌جا می‌فرستم.`,
    kbFor(user)
  );
}

async function showDeals(chat, user) {
  const ids = (await watchesInScope(scopeOf(user))).map((w) => w.id);
  const { data } = ids.length
    ? await db().from('ads').select('*, watches(label)').in('watch_id', ids).eq('is_deal', true).order('created_at', { ascending: false }).limit(8)
    : { data: [] };
  if (!data?.length) return send(chat, 'فعلاً فرصتی پیدا نشده. هر وقت پیدا شود خودم خبر می‌دهم.', kbFor(user));
  const text = data
    .map(
      (a) =>
        `🚗 ${a.title}\n💰 ${fmtToman(a.price)}${a.median_price ? ` · میانه ${fmtToman(a.median_price)}` : ''}\n📅 ${yr(a.year)} · 🛣 ${a.km != null ? fmtNum(a.km) : '—'} km\n${a.condition === 'healthy' ? '🛡 بدنه و شاسی سالم' : a.condition === 'damaged' ? '⚠️ آسیب‌دیده' : '❔ وضعیت اعلام نشده'}\n${postUrl(a.token)}`
    )
    .join('\n\n');
  return send(chat, text, kbFor(user));
}

// ---------- مدیریت کاربران (فقط ادمین) ----------
const ROLE_WORDS = { viewer: 'viewer', مشاهده: 'viewer', full: 'full', کامل: 'full', admin: 'admin', ادمین: 'admin' };
const fdate = (iso) => (iso ? new Date(iso).toLocaleDateString('fa-IR') : 'نامحدود');

function userLine(u, i) {
  const st = !u.active ? '⏸ غیرفعال' : u.note === 'trial' ? '🆓 آزمایشی (نخریده)' : u.expired ? '⛔ منقضی' : `تا ${fdate(u.expires_at)}`;
  return `${fmtNum(i + 1)}. ${ROLE_LABEL[u.role] || u.role} ${u.name ? `${u.name} · ` : ''}${u.chat_id}\n    ${st}`;
}

export async function usersPayload() {
  let us = [];
  try {
    us = (await listUsers()).slice(0, 20);
  } catch (e) {
    return { text: `جدول کاربران هنوز آماده نیست (${e.message}).`, kb: undefined };
  }
  const head = 'برای افزودن: /adduser شناسه [مشاهده|کامل|ادمین] [روز]\nمثال: /adduser 123456789 کامل 30';
  if (!us.length) return { text: `هنوز کاربری اضافه نشده.\n\n${head}`, kb: undefined };
  const rows = us.map((u) => [
    { text: `${ROLE_LABEL[NEXT_ROLE[u.role]] || '🔁'}`, callback_data: `u:r:${u.chat_id}` },
    { text: '➕۳۰ روز', callback_data: `u:e:${u.chat_id}` },
    { text: u.active ? '⏸' : '▶️', callback_data: `u:t:${u.chat_id}` },
    { text: '🗑', callback_data: `u:d:${u.chat_id}` },
  ]);
  return { text: `کاربران:\n\n${us.map(userLine).join('\n')}\n\n🔁 تغییر نقش (دکمه نقش بعدی را نشان می‌دهد) · ➕۳۰ روز تمدید · ⏸/▶️ توقف · 🗑 حذف\n\n${head}`, kb: { inline_keyboard: rows } };
}

async function userCallback(chat, msgId, data) {
  const [, action, id] = data.split(':');
  if (!validChatId(id)) return;
  if (action === 'r') {
    const { data: u } = await db().from('app_users').select('role').eq('chat_id', id).single();
    if (u) await updateUser(id, { role: NEXT_ROLE[u.role] || 'viewer' });
  } else if (action === 'e') await updateUser(id, { extendDays: DEFAULT_DAYS });
  else if (action === 't') {
    const { data: u } = await db().from('app_users').select('active').eq('chat_id', id).single();
    if (u) await updateUser(id, { active: !u.active });
  } else if (action === 'd') await removeUser(id);
  const { text, kb } = await usersPayload();
  await edit(chat, msgId, text, kb);
}

async function adduserCommand(chat, text, admin) {
  const [, rawId, ...rest] = toEnDigits(text).trim().split(/\s+/);
  let role = 'viewer';
  let days = DEFAULT_DAYS;
  for (const t of rest) {
    if (ROLE_WORDS[t.toLowerCase?.() ?? t]) role = ROLE_WORDS[t.toLowerCase?.() ?? t];
    else if (/^\d+$/.test(t)) days = Number(t);
    else return send(chat, `«${t}» را نفهمیدم.\nمثال: /adduser 123456789 کامل 30`, kbFor(admin));
  }
  if (!rawId) return send(chat, 'شناسه‌ی چت را بنویس.\nمثال: /adduser 123456789 کامل 30', kbFor(admin));
  const r = await addUser({ chat_id: rawId, role, days });
  if (r.error) return send(chat, `خطا: ${r.error}`, kbFor(admin));
  const until = r.user.expires_at ? fdate(r.user.expires_at) : 'نامحدود';
  const w = await send(r.user.chat_id, `سلام 👋\nدسترسی شما به ماشین‌یاب فعال شد: ${ROLE_LABEL[role]}\nاعتبار: تا ${until}\nبرای شروع /start را بفرست.`, kbFor({ role }));
  const delivered = w?.ok !== false;
  return send(chat, `✅ کاربر ${r.user.chat_id} اضافه شد: ${ROLE_LABEL[role]} · تا ${until}${delivered ? '' : '\n⚠️ پیام خوش‌آمد نرسید؛ کاربر باید اول یک بار ربات را /start کند.'}`, kbFor(admin));
}

// ---------- فروش اشتراک (کاربر آزمایشی/منقضی) ----------
const mergeDraft = async (chat, step, patch) => {
  const st = await getState(chat);
  await setState(chat, step, { ...(st.draft || {}), ...patch });
};

async function sendSamples(chat, user, intro) {
  const st = await getState(chat);
  const frozen = st.draft?.sample_tokens;
  const ads = await sampleDeals(frozen?.length ? frozen : null);
  if (!frozen?.length && ads.length) await mergeDraft(chat, st.step, { sample_tokens: ads.map((a) => a.token) });
  if (intro) await send(chat, intro);
  if (!ads.length) return send(chat, ST.noSamples, kbFor(user));
  for (let i = 0; i < ads.length; i += 5) await send(chat, ads.slice(i, i + 5).map(dealText).join('\n\n'));
}

async function lockedFlow(chat, user, m, text) {
  const c = salesConfig();
  const kb = kbFor(user);
  const buyBtn = text === BTN.buy || text === BTN.renew;
  const isPhoto = !!(m.photo && m.photo.length);

  if (isPhoto || (text && (await getState(chat)).step === 'await_receipt' && !text.startsWith('/') && ![BTN.sample, BTN.help, BTN.buy, BTN.renew].includes(text))) {
    if (!c.card) return send(chat, ST.payOff, kb);
    // محدودیت ساده: حداکثر ۵ فیش در ساعت برای هر کاربر (جلوگیری از اسپم برای مدیر)
    const st = await getState(chat);
    const now = Date.now();
    const recent = (st.draft?.receipts || []).filter((t) => now - t < 3600_000);
    if (recent.length >= 5) return send(chat, 'فیش‌های زیادی فرستادی؛ کمی صبر کن تا بررسی شوند 🙏', kb);
    const who = `${user.name ? `${user.name} · ` : ''}${chat}`;
    const caption = `🧾 فیش جدید\n👤 ${who}\n💰 مبلغ: ${fmtToman(c.price)} · ${fmtNum(c.days)} روز${user.expired && !isTrial(user) ? '\n🔁 تمدید' : ''}${text ? `\n📝 ${text.slice(0, 300)}` : ''}`;
    const markup = { inline_keyboard: [[{ text: '✅ تأیید', callback_data: `pay:ok:${chat}` }, { text: '❌ رد', callback_data: `pay:no:${chat}` }]] };
    const owner = ownerChat();
    let r = isPhoto
      ? await baleCall('sendPhoto', { chat_id: owner, photo: m.photo[m.photo.length - 1].file_id, caption, reply_markup: markup })
      : { ok: false };
    if (!r?.ok) r = await baleCall('sendMessage', { chat_id: owner, text: `${caption}${isPhoto ? '\n(عکس فیش منتقل نشد؛ از کاربر بخواه دوباره بفرستد)' : ''}`, reply_markup: markup });
    if (!r?.ok) return send(chat, 'خطا در ارسال فیش؛ چند دقیقه بعد دوباره بفرست 🙏', kb);
    await mergeDraft(chat, 'receipt_sent', { receipts: [...recent, now] });
    return send(chat, ST.receiptOk, kb);
  }
  if (buyBtn) {
    if (!c.card) return send(chat, ST.payOff, kb);
    await mergeDraft(chat, 'await_receipt', {});
    return send(chat, ST.pay(c), kb);
  }
  if (text === BTN.sample) {
    if (user.expired && !isTrial(user)) return send(chat, ST.expired, kb);
    return sendSamples(chat, user);
  }
  if (text === BTN.help) return send(chat, ST.help(c), kb);

  // /start یا هر پیام دیگر
  if (user.expired && !isTrial(user)) {
    await send(chat, ST.expired, kb);
    return send(chat, ST.offer(c), kb);
  }
  const st = await getState(chat);
  if (!st.draft?.sample_tokens?.length) {
    await sendSamples(chat, user, ST.welcome(user.name));
    await send(chat, ST.afterSamples);
  } else if (text === '/start' || text === 'منو' || text === '/menu') await send(chat, 'سلام دوباره 👋', kb);
  return send(chat, ST.offer(c), kb);
}

async function feedbackCallback(chat, msgId, data) {
  const f = parseFeedback(data);
  if (!f || f.kind === 'noop') return;
  const clear = (m) => baleCall('editMessageReplyMarkup', { chat_id: chat, message_id: msgId, reply_markup: m });
  if (f.kind === 'vote') {
    const r = await recordFeedback({ token: f.token, watch_id: f.watch_id, chat_id: chat, vote: f.vote });
    if (!r.ok) return; // جدول ساخته نشده: بی‌صدا، مشتری چیزی نمی‌بیند
    return clear(f.vote === 1 ? thanksMarkup : reasonsMarkup(f.token, f.watch_id));
  }
  await recordFeedback({ token: f.token, watch_id: f.watch_id, chat_id: chat, reason: f.reason });
  return clear(thanksMarkup);
}

async function payCallback(chat, msgId, data) {
  const [, action, id] = data.split(':');
  if (!validChatId(id)) return;
  const c = salesConfig();
  const st = await getState(id);
  const handled = st.draft?.handled || [];
  const key = `${chat}:${msgId}`;
  if (handled.includes(key)) return send(chat, 'این فیش قبلاً بررسی شده است.');
  await baleCall('editMessageReplyMarkup', { chat_id: chat, message_id: msgId, reply_markup: { inline_keyboard: [] } });
  await mergeDraft(id, st.step, { handled: [...handled, key].slice(-20) });
  if (action === 'ok') {
    const r = await approvePayment(id);
    if (r.error) return send(chat, `خطا در فعال‌سازی ${id}: ${r.error}`);
    const until = fdate(r.expires_at);
    await send(chat, `✅ اشتراک ${id} تا ${until} فعال شد.`);
    const u = await getUser(id);
    await send(id, ST.activated(until), kbFor(u));
    return showDeals(id, u);
  }
  if (action === 'no') {
    await send(chat, `❌ فیش ${id} رد شد.`);
    const u = await getUser(id);
    return send(id, ST.rejected(c), kbFor(u));
  }
}

// ---------- entry ----------
// خروجی: اگر 'scan' برگرداند، route بعد از پاسخ، اسکن را اجرا می‌کند
export async function handleUpdate(u) {

  // ----- دکمه‌های شیشه‌ای -----
  if (u.callback_query) {
    const cq = u.callback_query;
    const chat = cq.message?.chat?.id;
    const msgId = cq.message?.message_id;
    const data = cq.data || '';
    await baleCall('answerCallbackQuery', { callback_query_id: cq.id });
    const user = await getUser(chat);
    if (!user || user.expired) return;
    if (data.startsWith('fb:')) return feedbackCallback(chat, msgId, data);
    if (data.startsWith('pay:')) return can(user, 'users') ? payCallback(chat, msgId, data) : undefined;
    if (data.startsWith('u:')) return can(user, 'users') ? userCallback(chat, msgId, data) : undefined;
    if (data !== 'x' && !can(user, 'manageOwn')) return; // «مشاهده» هیچ دکمه‌ی تغییری ندارد (حتی اگر جعل شود)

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
      return saveWatch(chat, { ...draft, chassis_mode: cm }, user);
    }
    if (data.startsWith('c:')) {
      const mode = data.slice(2);
      await edit(chat, msgId, `${draft.label} · ${MODES[mode] || ''}`);
      return saveWatch(chat, { ...draft, condition_mode: MODES[mode] ? mode : 'strict' }, user);
    }
    if (data.startsWith('w:')) {
      const [, action, id] = data.split(':');
      // فقط روی ماشین‌های محدوده‌ی خودش (full: ماشین‌های خودش؛ admin: لیست اصلی)
      const { data: wRow } = await db().from('watches').select('*').eq('id', id).single();
      if (!wRow || !inScope(wRow, scopeOf(user))) return;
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
      const { text, kb } = await listPayload(user);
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

  if (m.chat.type && m.chat.type !== 'private') return; // فقط چت خصوصی
  let user = await getUser(chat);
  if (!user) {
    // ثبت‌نام اولیه: کاربر جدید «آزمایشی» می‌شود (۱۰ نمونه + خرید). کاربرِ غیرفعال‌شده توسط مدیر ثبت‌نام مجدد نمی‌شود.
    const reg = await ensureTrial(chat, m.from);
    if (reg === 'blocked') return send(chat, 'دسترسی شما غیرفعال شده است.');
    if (reg === 'error') return send(chat, 'خطای موقت؛ چند دقیقه بعد دوباره /start بفرست.');
    if (reg === 'created')
      await send(ownerChat(), `🆕 کاربر جدید: ${m.from?.first_name || ''} ${m.from?.username ? `@${m.from.username}` : ''} · ${chat}`);
    user = await getUser(chat);
    if (!user) return send(chat, 'خطای موقت؛ چند دقیقه بعد دوباره /start بفرست.');
  }
  if (isLocked(user)) return lockedFlow(chat, user, m, text);
  const denied = () => send(chat, 'این بخش برای سطح دسترسی شما فعال نیست.', kbFor(user));

  if (text === '/start' || text === 'منو' || text === '/menu') {
    await setState(chat, null, {});
    await send(chat, 'سلام 👋\nاز منوی پایین انتخاب کن.', kbFor(user));
    return;
  }
  if (text === BTN.add) return can(user, 'manageOwn') ? startAdd(chat) : denied();
  if (text === BTN.list) {
    await setState(chat, null, {});
    const { text: t, kb } = await listPayload(user);
    await send(chat, t, kb);
    return;
  }
  if (text === BTN.deals) return showDeals(chat, user);
  if (text === BTN.scan) {
    if (!can(user, 'scan')) return denied();
    await send(chat, '⏳ در حال اسکن دیوار… (تا چند دقیقه)', kbFor(user));
    return 'scan';
  }
  if (text === BTN.users || text === '/users') {
    if (!can(user, 'users')) return denied();
    const { text: t, kb } = await usersPayload();
    return send(chat, t, kb);
  }
  if (/^\/adduser(\s|$)/.test(text)) {
    if (!can(user, 'users')) return denied();
    return adduserCommand(chat, text, user);
  }

  // ورودی‌های مرحله‌ای
  const st = await getState(chat);
  if (st.step === 'custom_query' && text && can(user, 'manageOwn')) {
    return askYearMin(chat, { label: text, query: text });
  }
  if (st.step === 'price' && text && can(user, 'manageOwn')) {
    const n = parseMoney(text);
    if (!n) return send(chat, 'عدد را متوجه نشدم. مثلاً بنویس 850');
    return askCondition(chat, { ...st.draft, max_price: n });
  }

  await send(chat, 'از منوی پایین انتخاب کن.', kbFor(user));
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
