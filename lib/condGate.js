// شرط جدای «بدنه» و «شاسی» برای هر دیده‌بان (ماشین‌های من). ماژول خالص؛ فرمول‌های قیمت‌گذاری را تغییر نمی‌دهد.
//
// حالت‌های بدنه  (watches.body_mode):    strict  فقط سالم/بی‌رنگ
//                                         paint   سالم یا رنگ جزئی (تمام‌رنگ/دورنگ/تعویض/تصادفی نه؛ نامشخص نه)
//                                         lenient سالم، رنگ جزئی یا نامشخص (فقط بدِ شدید نه)
//                                         any     مهم نیست
// حالت‌های شاسی  (watches.chassis_mode): strict  فقط سالم و پلمپ
//                                         lenient سالم یا نامشخص (ضربه‌خورده/رنگ‌شده/جوشی نه)
//                                         any     مهم نیست
// اگر هیچ‌کدام تنظیم نشده باشند (NULL) ⇒ رفتار قدیمی بر اساس condition_mode (hasSplitModes=false).
// اگر یکی تنظیم شده و دیگری NULL ⇒ دیگری از condition_mode قدیمی نگاشت می‌شود.

export const BODY_MODES = ['strict', 'paint', 'lenient', 'any'];
export const CHASSIS_MODES = ['strict', 'lenient', 'any'];

export const BODY_MODE_LABEL = {
  strict: '🎨 بدنه: فقط سالم و بی‌رنگ',
  paint: '🎨 بدنه: سالم یا رنگ جزئی (تمام‌رنگ و تعویض نه)',
  lenient: '🎨 بدنه: سالم، رنگ جزئی یا اعلام‌نشده',
  any: '🎨 بدنه: مهم نیست',
};
export const CHASSIS_MODE_LABEL = {
  strict: '🔩 شاسی: فقط سالم و پلمپ',
  lenient: '🔩 شاسی: سالم یا اعلام‌نشده (خورده نه)',
  any: '🔩 شاسی: مهم نیست',
};
export const BODY_STATE_LABEL = { ok: 'سالم', paint: 'رنگ جزئی', bad: 'رنگ شدید/تعویض/تصادفی', unknown: 'اعلام نشده' };
export const CHASSIS_STATE_LABEL = { ok: 'سالم و پلمپ', bad: 'ضربه‌خورده/آسیب‌دیده', unknown: 'اعلام نشده' };

export const nextBodyMode = (m) => BODY_MODES[(BODY_MODES.indexOf(m) + 1) % BODY_MODES.length] || 'strict';
export const nextChassisMode = (m) => CHASSIS_MODES[(CHASSIS_MODES.indexOf(m) + 1) % CHASSIS_MODES.length] || 'strict';

export const hasSplitModes = (w) => !!(w && (w.body_mode || w.chassis_mode));

// حالت‌های مؤثر هر دو بعد (برای نمایش و تغییر): از ستون‌های جدید، وگرنه از condition_mode قدیمی
export function effectiveModes(w) {
  const legacy = w?.condition_mode || 'strict';
  const body = BODY_MODES.includes(w?.body_mode) ? w.body_mode : legacy; // strict|lenient|any مشترک‌اند
  const chassis = CHASSIS_MODES.includes(w?.chassis_mode) ? w.chassis_mode : legacy;
  return {
    body: BODY_MODES.includes(body) ? body : 'strict',
    chassis: CHASSIS_MODES.includes(chassis) ? chassis : 'strict',
  };
}

// condition ترکیبیِ سازگار با ستون‌های قدیمی از روی دو مودِ جدا (برای کدهای قدیمی/بازگشت به V1)
export function legacyModeFrom(body, chassis) {
  if (body === 'strict' && chassis === 'strict') return 'strict';
  if (body === 'any' && chassis === 'any') return 'any';
  return 'lenient';
}

// وضعیت جدای یک آگهی؛ اگر ستون‌های جدید خالی باشد، از condition قدیمی حدس محافظه‌کارانه
export function statesOf(ad) {
  if (ad?.body_state || ad?.chassis_state) {
    return { body: ad.body_state || 'unknown', chassis: ad.chassis_state || 'unknown', fromLegacy: false };
  }
  const c = ad?.condition;
  if (c === 'healthy') return { body: 'ok', chassis: 'ok', fromLegacy: true };
  if (c === 'damaged') return { body: 'bad', chassis: 'bad', fromLegacy: true }; // نمی‌دانیم کدام؛ تا خوانده‌شدن مجدد محافظه‌کارانه
  return { body: 'unknown', chassis: 'unknown', fromLegacy: true };
}

const BODY_ALLOW = {
  strict: ['ok'],
  paint: ['ok', 'paint'],
  lenient: ['ok', 'paint', 'unknown'],
  any: ['ok', 'paint', 'bad', 'unknown'],
};
const CHASSIS_ALLOW = {
  strict: ['ok'],
  lenient: ['ok', 'unknown'],
  any: ['ok', 'bad', 'unknown'],
};

// آیا این آگهی طبق شرط‌های دیده‌بان مجاز است؟ → { allowed, reasons[], states }
export function gateAd(w, ad) {
  const m = effectiveModes(w);
  const st = statesOf(ad);
  const reasons = [];
  if (!BODY_ALLOW[m.body].includes(st.body)) reasons.push(`بدنه «${BODY_STATE_LABEL[st.body]}» با شرط تو نمی‌خواند`);
  if (!CHASSIS_ALLOW[m.chassis].includes(st.chassis)) reasons.push(`شاسی «${CHASSIS_STATE_LABEL[st.chassis]}» با شرط تو نمی‌خواند`);
  return { allowed: reasons.length === 0, reasons, states: st, modes: m };
}

// کلاس وضعیت برای موتور قیمت‌گذاری (فقط ورودی؛ فرمول عوض نمی‌شود): healthy | damaged | unknown
//  هر رنگ/آسیبی ⇒ damaged (تا ضریب dmg اختلاف قیمتِ آگهی‌های رنگ‌شده را بگیرد)؛ نامشخص ⇒ unknown
export function engineCondition(ad) {
  if (ad?.condition == null && !ad?.body_state && !ad?.chassis_state) return null; // هنوز خوانده نشده
  const st = statesOf(ad);
  if (st.body === 'paint' || st.body === 'bad' || st.chassis === 'bad') return 'damaged';
  if (st.body === 'ok' && st.chassis === 'ok') return 'healthy';
  return 'unknown';
}

// خط توضیح وضعیت جدا برای پیام هشدار
export function statesLine(ad) {
  const st = statesOf(ad);
  return `🎨 بدنه: ${BODY_STATE_LABEL[st.body]} · 🔩 شاسی: ${CHASSIS_STATE_LABEL[st.chassis]}`;
}
