// دیوار API رسمی عمومی ندارد؛ این همان درخواست‌هایی است که سایت divar.ir می‌زند.
// اگر دیوار ساختار را عوض کند، فقط همین فایل باید اصلاح شود.
import { parsePrice, parseInt0, parseYear, toEnDigits } from './persian';
import { extractAdDates } from './divarDates';

const BASE = 'https://api.divar.ir';
const HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  Origin: 'https://divar.ir',
  Referer: 'https://divar.ir/',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
};

function walk(node, fn) {
  if (Array.isArray(node)) node.forEach((n) => walk(n, fn));
  else if (node && typeof node === 'object') {
    fn(node);
    Object.values(node).forEach((v) => walk(v, fn));
  }
}

// جستجو در دسته‌ی «خودرو سواری» (light)
export async function searchCars(query, cityId = '1', page = 1) {
  const body = {
    city_ids: [String(cityId)],
    pagination_data: {
      '@type': 'type.googleapis.com/post_list.PaginationData',
      page,
      layer_page: page,
    },
    search_data: {
      form_data: { data: { category: { str: { value: 'light' } } } },
      query,
    },
  };
  const r = await fetch(`${BASE}/v8/postlist/w/search`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`divar search HTTP ${r.status}`);
  const json = await r.json();

  const out = [];
  const seen = new Set();
  walk(json, (o) => {
    const token = o?.action?.payload?.token;
    if (typeof o.title === 'string' && typeof token === 'string' && !seen.has(token)) {
      seen.add(token);
      out.push({
        token,
        title: o.title,
        priceText: o.middle_description_text || '',
        topText: o.top_description_text || '',
        image: o.image_url || null,
      });
    }
  });
  return { posts: out, raw: json };
}

// جزئیات آگهی: سال، کارکرد، قیمت
export async function getPost(token) {
  const r = await fetch(`${BASE}/v8/posts-v2/web/${token}`, {
    headers: HEADERS,
    cache: 'no-store',
  });
  if (!r.ok) throw new Error(`divar post HTTP ${r.status}`);
  const json = await r.json();

  const fields = {};
  const texts = [];
  walk(json, (o) => {
    if (typeof o.title === 'string' && typeof o.value === 'string') {
      const k = o.title.trim();
      if (!(k in fields)) fields[k] = o.value.trim();
    }
    if (typeof o.text === 'string') texts.push(o.text);
  });

  const key = (re, not) =>
    Object.keys(fields).find((k) => re.test(k) && !(not && not.test(k)));

  const priceKey = key(/قیمت/, /قسط|پیش|ماهانه|اجاره/);
  const yearKey = key(/سال|مدل \(/);
  const kmKey = key(/کارکرد/);
  const description = texts.join(' ').slice(0, 3000);

  return {
    fields,
    description,
    ...readCondition(json, description),
    price: priceKey ? parsePrice(fields[priceKey]) : null,
    year: yearKey ? parseYear(fields[yearKey]) : null,
    km: kmKey ? parseInt0(fields[kmKey]) : null,
    ...extractAdDates(texts), // publishedAt / editedAt / ladderAt (ISO UTC یا null)
  };
}

export const postUrl = (token) => `https://divar.ir/v/${token}`;

// ---------------- وضعیت بدنه و شاسی ----------------
// دو منبع جدا تحلیل می‌شود و بعد با هم مقایسه می‌شود:
//  ۱) «ارزیابی فروشنده» (ساختاریافته؛ اختیاری): بدنه، شاسی (عمومی)، شاسی جلو/عقب، ستون‌ها
//  ۲) متن عنوان/توضیحات (بافت‌محور: «بدون رنگ» ≠ «رنگ‌شده»)
// قواعد: مقدار ناموجود/نامشخص هرگز «سالم» فرض نمی‌شود. اگر فروشنده «سالم» زده ولی متن خلاف آن می‌گوید ⇒ مغایرت (conflict):
// condition = 'unknown' (هرگز healthy؛ با ستون و CHECK فعلی/پیشنهادیِ دیتابیس سازگار) و conflict.* دلیل و شاهد را نگه می‌دارد.
const norm = (s) =>
  toEnDigits(String(s || ''))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/[ـ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// عنوان فیلدها → نام استاندارد
function canonPart(s) {
  const t = norm(s);
  if (/^(وضعیت )?بدنه$/.test(t)) return 'بدنه';
  if (/^(وضعیت )?شاسی جلو$/.test(t)) return 'شاسی جلو';
  if (/^(وضعیت )?شاسی عقب$/.test(t)) return 'شاسی عقب';
  if (/^(وضعیت )?شاسی ?(ها)?$/.test(t)) return 'شاسی'; // «وضعیت شاسی‌ها» در دیوار
  if (/^(وضعیت )?ستون ?ها$/.test(t)) return 'ستون‌ها';
  // ردیف‌های دیگرِ همان بخش: برای جدا کردن ردیف‌ها لازم‌اند (تا مقدار یک ردیف به ردیف دیگر نسبت داده نشود)، در قضاوت بدنه/شاسی استفاده نمی‌شوند
  if (/^(وضعیت )?موتور$/.test(t)) return 'موتور';
  if (/^(وضعیت )?گیربکس$/.test(t)) return 'گیربکس';
  return null;
}
const STATUS_RE = /سالم|ضربه|تصادف|رنگ|تعویض|پلمپ|خط|خش|صافکاری|تعمیر|اوراق|آسیب|نامشخص|نامعلوم|اعلام ?نشده|نمی ?دانم|جوش|بتونه/;
const UNKNOWN_RE = /نامشخص|نامعلوم|اعلام ?نشده|نمی ?دانم|ثبت ?نشده/;

function shallowStrings(o, depth = 2, out = []) {
  if (depth < 0 || !o || typeof o !== 'object') return out;
  for (const v of Object.values(o)) {
    if (typeof v === 'string') out.push(v.trim());
    else if (v && typeof v === 'object') shallowStrings(v, depth - 1, out);
  }
  return out;
}

// ---- بخش مشترک: عبارت‌های منفی («بدون رنگ»، «ضربه نخورده»، «تعویض نشده») ----
const NOUN = '(?:رنگ ?شدگی|رنگ|لکه ?رنگ|لکه|لک|ضربه|تصادف|صافکاری|بتونه|تعویض|جوش|حادثه|خط ?و ?خش|آسیب)';
const NEG_PREFIX = new RegExp(`(?<![\\u0600-\\u06FF])(?:بی|بدون|فاقد|نه) ?${NOUN}(?:(?: ?و ?| ?، ?)(?:بی |بدون )?${NOUN}(?![یئ]))*`, 'g');
const NEG_SUFFIX = new RegExp(`${NOUN}(?: ?ی)? ?(?:نشده|نخورده|نکرده|نداره|ندارد|نداشته|نیست|نبوده|ندیده)`, 'g');
const NEG_ANY = /(?<![\u0600-\u06FF])هیچ ?(?:گونه ?)?(?:رنگ|لکه|ضربه|تصادف|تعویض|خط ?و ?خش)\S* ?(?:ای )?(?:ندارد|نداره|نداشته|نخورده|نشده)/g;

function stripNegations(clause) {
  const neg = [];
  // «صافکاری بی‌رنگ» (بدون رنگ‌آمیزی) تعمیر جزئی است: نه شاهد بد، نه شاهد سالم
  let t = clause.replace(/صافکاری ?(?:بی|بدون) ?رنگ/g, ' ');
  t = t.replace(/(?<![\u0600-\u06FF])(?:بدون|بی|فاقد|نه) ?(?:اتاق ?(?:تعویض|عوض|تصادفی|تصادف)|(?:تعویض|عوض) ?اتاق|تکه ?رنگ|تیکه ?رنگ|قطعه ?رنگ)/g, (m) => { neg.push(m.trim()); return ' '; });
  for (const re of [NEG_PREFIX, NEG_SUFFIX, NEG_ANY]) {
    t = t.replace(re, (m) => {
      neg.push(m.trim());
      return ' ';
    });
  }
  return { rest: t.replace(/\s+/g, ' ').trim(), neg };
}

// ---- الگوهای «بد» ----
const _L = '(?<![\\u0600-\\u06FF])';
const _POS = '(?: ?(?:جلو|عقب|چپ|راست|راننده|شاگرد|پشت)){0,3}';
const _PART = `(?:(?:کاپوت|کپوت|سقف|گلگیر|گلکیر|درب|صندوق|سپر|رکاب|ستون|دور)${_POS}|در(?: ?(?:جلو|عقب|چپ|راست|راننده|شاگرد|پشت)){1,3})`;
const _COLORS = 'فابریک|اصلی|سفید|مشکی|نقره|خاکستری|قرمز|آبی|سبز|زرد|نارنجی|قهوه|طوسی|بژ|سرمه|مسی|دلفینی|صدفی|گیلاسی|زرشکی|یشمی|شیری|کرم|بنفش|طلایی|متالیک';
const PART_PAINT_RE = new RegExp(`${_L}${_PART}(?: ?و ?${_PART})* ?(?:رنگی|رنگ|ابرنگ|ابر ?رنگ|آبرنگ)(?![\\u0600-\\u06FF])(?! ?(?:${_COLORS}))`);
const BAD_PAINT = [
  /تمام ?رنگ|دور ?رنگ|کامل ?رنگ|تمامرنگ/,
  /لکه ?(?:ی)? ?رنگ|لک ?رنگ|لکه ?های ?رنگ/,
  /رنگ ?(?:شده|شدگی|خورده|دارد|داره|داشته|دارن|بودگی)/,
  // (جایگزین الگوی قبلیِ قطعه+رنگ که «در رنگ و بدنه سالم»، «در رنگ سفید» و «کاپوت رنگ سفید» را اشتباهاً رنگ‌شدگی می‌گرفت)
  // قطعه + چند موقعیت + «رنگ» («گلگیر عقب راننده رنگ»، «گلگیر جلو ابرنگ»، «کاپوت و سقف رنگ»)، با غلط‌های رایج (گلکیر، کپوت، ابرنگ).
  // «در» تنها مبهم است (حرف اضافه) ⇒ فقط با موقعیت؛ اسم رنگ/فابریک بعدش ⇒ رنگ بدنه است نه رنگ‌شدگی («کاپوت رنگ سفید»)
  PART_PAINT_RE,
];
const PART_RE = '(?:در|درب|گلگیر|کاپوت|سقف|صندوق|رکاب|سپر|ستون|شاسی|کف)';
const BAD_REPLACE = [
  new RegExp(`(?:یک|دو|سه|چهار|چند|\\d+) ?${PART_RE} ?(?:\\S+ ){0,2}?تعویض`),
  new RegExp(`${PART_RE} ?(?:\\S+ ){0,2}?تعویض ?(?:شده|شدگی|دارد|داره|داشته|ی)?`),
  new RegExp(`تعویض ?${PART_RE}`),
  /تعویض ?شدگی/,
  // «اتاق» (کل بدنه): «اتاق تعویض/عوض»، «تعویض اتاق»، «اتاق تصادفی/ضربه‌خورده/جوشی/اوراقی»؛ بدون فاصله‌ی کلمه‌ای تا «اتاق سالم، تعویض روغن» را نگیرد
  /اتاق ?(?:تعویض|عوض|تصادفی|تصادف|ضربه ?(?:خورده|دیده)?|جوش(?:ی|کاری)?|اوراقی|برش)/,
  /(?:تعویض|عوض) ?(?:شدگی ?)?اتاق/,
];
const BAD_REPAIR = [/صافکاری(?! ?(?:بی|بدون) ?رنگ)/, /بتونه/, /جوش ?کاری|جوشکاری|جوش ?دارد|جوش ?خورده/];
const BAD_IMPACT = [/ضربه(?! ?گیر)/, /تصادف/, /حادثه/, /اوراق/, /آسیب ?دیده|آسیب ?دیدگی/];

// ---- الگوهای «خوب» (فقط به‌عنوان شاهد؛ نتیجه‌ی قطعی نیست) ----
const OK_BODY_TEXT = [/بی ?رنگ|بیرنگ/, /بدنه ?(?:کاملا |کاملاً )?(?:سالم|فابریک|بی ?خط)/, /(?:فول|کاملا|کاملاً) ?فابریک/, /رنگ ?فابریک/, /سالم و بی ?خط ?و ?خش/];
const OK_CHASSIS_TEXT = [/(?:شاسی|ستون) ?(?:ها)? ?(?:جلو|عقب)? ?(?:ها)? ?(?:کاملا |کاملاً )?(?:سالم|پلمپ)/];

const test = (list, s) => list.find((re) => re.test(s));

// «۴ یا ۵ تکه رنگ»، «سه قطعه رنگ»، «چند تکه رنگی»، «۲ نقطه رنگ»؛ بیشینه‌ی تعداد را برمی‌گرداند (null اگر نبود). «چند» = حداقل ۳.
const NUMW = { یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, هفت: 7, هشت: 8, ده: 10, چند: 3, چندین: 3 };
const PIECE_RE = /(?<![\u0600-\u06FF])((?:\d+|یک|دو|سه|چهار|پنج|شش|هفت|هشت|ده|چندین|چند)(?:(?: (?:یا|تا|و) | ?[-–] ?)(?:\d+|یک|دو|سه|چهار|پنج|شش|هفت|هشت|ده))*) ?(?:تکه|تیکه|قطعه|نقطه|ناحیه) ?(?:ی |ها |ای )?(?:ابر ?رنگ|رنگی|رنگ)(?![\u0600-\u06FF])/g;
export const MANY_PAINT_MIN = 3; // از این تعداد قطعه رنگ به بعد «رنگ زیاد» (شدید) است
// «پر» = گلگیر در گفتار: «دوتا پر رنگ»، «سه تا پر جلو رنگی»، «پر راننده رنگ». بدون عدد و بدون موقعیت مبهم است («پر رنگ» = پررنگ) ⇒ نادیده.
const FENDER_RE = /(?<![\u0600-\u06FF])(?:(\d+|یک|دو|سه|چهار)(?: ?تا)? ?)?پر((?: ?(?:جلو|عقب|چپ|راست|راننده|شاگرد)){0,3}) ?(?:رنگی|رنگ|ابرنگ|آبرنگ)(?![\u0600-\u06FF])/g;
// «دوتا در رنگ»، «سه تا در جلو رنگی»: «در» = درب، فقط با «N تا» یا با موقعیت (وگرنه «در رنگ و بدنه سالم» حرف اضافه است)
const DOOR_RE = new RegExp(`(?<![\\u0600-\\u06FF])(?:(\\d+|یک|دو|سه|چهار|پنج)(?: ?تا ?| ))?در((?: ?(?:جلو|عقب|چپ|راست|راننده|شاگرد|پشت)){0,3}) ?(?:رنگی|رنگ|ابرنگ|آبرنگ)(?![\\u0600-\\u06FF])(?! ?(?:${_COLORS}))`, 'g');
function paintPieces(clause) {
  let max = null;
  for (const m of clause.matchAll(DOOR_RE)) {
    const hasTa = /تا/.test(m[0].slice(0, m[0].search(/در/) + 1));
    if (!(hasTa || m[2].trim())) continue;
    const n = m[1] ? (/^\d+$/.test(m[1]) ? Number(m[1]) : NUMW[m[1]]) : 1;
    if (n > 0 && n < 100) max = Math.max(max ?? 0, n);
  }
  for (const m of clause.matchAll(FENDER_RE)) {
    if (!m[1] && !m[2].trim()) continue;
    const n = m[1] ? (/^\d+$/.test(m[1]) ? Number(m[1]) : NUMW[m[1]]) : 1;
    if (n > 0 && n < 100) max = Math.max(max ?? 0, n);
  }
  for (const m of clause.matchAll(PIECE_RE)) {
    for (const tok of m[1].split(/ +(?:یا|تا|و) +| ?[-–] ?/)) {
      const n = /^\d+$/.test(tok.trim()) ? Number(tok) : NUMW[tok.trim()];
      if (n != null && Number.isFinite(n) && n > 0 && n < 100) max = Math.max(max ?? 0, n);
    }
  }
  return max;
}

// آگهی تبلیغاتی/نمایندگی با قیمت نمایشی (نه واقعی). عمداً محدود: «سرویس/گارانتی نمایندگی» (عادی در آگهی دست‌دوم) را نمی‌گیرد.
export const PROMO_RE = /نمایندگی ?(?:فروش|مجاز|رسمی)|(?:جهت|به ?منظور|برای) ?معرفی|تبلیغاتی|قیمت ?(?:فیک|ظاهری|نمایشی)/;
export const isPromo = (t) => PROMO_RE.test(norm(t));
const BODY_RANK = { ok: 0, paint: 1, bad: 2 };
function worstBody(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return BODY_RANK[b] > BODY_RANK[a] ? b : a;
}
const snippet = (s) => (s.length > 60 ? s.slice(0, 57) + '…' : s);

// متن آزاد را بند‌به‌بند (با حفظ بافت) تحلیل می‌کند.
// خروجی: { body:{bad:[],ok:[]}, chassis:{bad:[],ok:[]} } — هر عضو یک «شاهد» (تکه‌ی متن اصلی)
export function analyzeText(text) {
  const out = { body: { bad: [], ok: [], sev: null }, chassis: { bad: [], ok: [] } };
  // هر خط توضیحات یک بند جدا است؛ پس اول خط‌ها جدا و هر کدام نرمال می‌شود (norm فاصله‌ها را یکی می‌کند و خط جدید را از بین می‌برد)
  const t = String(text || '')
    .split(/\r?\n+/)
    .map(norm)
    .filter(Boolean)
    .join('\n');
  if (!t) return out;
  // بندها: نقطه‌گذاری/خط جدید + کلمات استثنا («فقط»، «ولی»، «اما»، «به جز»…)
  const clauses = t.split(/[.،,؛;\n!؟?:|•\-–—]+| (?:ولی|اما|فقط|لیکن|منتها|البته|به ?جز|غیر ?از) /).map((c) => c.trim()).filter(Boolean);
  for (const raw of clauses) {
    const { rest, neg } = stripNegations(raw);
    const mentionsChassis = /شاسی|ستون/.test(raw);
    const bad = [];
    for (const group of [BAD_PAINT, BAD_REPLACE, BAD_REPAIR]) {
      if (test(group, rest)) bad.push('body');
    }
    const impact = test(BAD_IMPACT, rest);
    const pieces = mentionsChassis ? null : paintPieces(rest);
    if (pieces != null) bad.push('body');
    // «ضربه/تصادف» بدون ذکر قطعه: هم بدنه و هم شاسی را زیر سؤال می‌برد
    if (mentionsChassis) {
      if (bad.length || impact || /رنگ|جوش|تعویض|آسیب|خم/.test(rest.replace(/شاسی|ستون/g, ' ')))
        out.chassis.bad.push(snippet(raw));
    } else {
      if (bad.length || impact) {
        out.body.bad.push(snippet(raw));
        // شدت: «رنگ جزئی» (لکه/قطعه‌ی رنگ‌شده) در برابر «شدید» (تمام‌رنگ/دورنگ/تعویض/صافکاری+بتونه/تصادفی/اوراق)
        const severe = impact || (pieces != null && pieces >= MANY_PAINT_MIN) || test([BAD_PAINT[0]], rest) || test(BAD_REPLACE, rest) || test(BAD_REPAIR, rest);
        out.body.sev = worstBody(out.body.sev, severe ? 'bad' : 'paint');
      }
      if (impact) out.chassis.bad.push(snippet(raw));
    }
    // شاهدهای سالم
    if (mentionsChassis && test(OK_CHASSIS_TEXT, raw) && !out.chassis.bad.includes(snippet(raw))) out.chassis.ok.push(snippet(raw));
    if (!mentionsChassis && test(OK_BODY_TEXT, raw)) out.body.ok.push(snippet(raw));
    // نفیِ رنگ/تعویض/صافکاری ⇒ شاهد سالم برای بدنه؛ نفیِ ضربه/تصادف ⇒ شاهد سالم برای شاسی
    for (const n of neg) {
      if (/رنگ|لکه|لک|صافکاری|بتونه|تعویض|خط ?و ?خش/.test(n)) out.body.ok.push(snippet(n));
      if (/ضربه|تصادف|حادثه|جوش/.test(n)) out.chassis.ok.push(snippet(n));
    }
  }
  return out;
}

// قضاوت روی «مقدار ساختاریافته‌ی فروشنده»: 'ok' | 'bad' | null (نامشخص/نامفهوم — سالم فرض نمی‌شود)
// 'bad' (شدید) | 'paint' (رنگ جزئی) | 'ok' | null
function judgeDeclaredBodyDetail(s) {
  const t = norm(s);
  if (UNKNOWN_RE.test(t)) return null;
  const { rest } = stripNegations(t);
  if (test([BAD_PAINT[0]], rest) || test(BAD_REPLACE, rest) || test(BAD_IMPACT, rest) || /بتونه|تعویض|صافکاری(?! ?(?:بی|بدون) ?رنگ)/.test(rest)) return 'bad';
  if (test(BAD_PAINT, rest)) return 'paint';
  if (/صافکاری ?(?:بی|بدون) ?رنگ|سالم|بی ?خط|خط ?و ?خش|خش|بی ?رنگ|بدون ?رنگ|فابریک/.test(t)) return 'ok';
  return null;
}
// منطق قدیمی (condition ترکیبی): هر رنگ/آسیبی = 'bad'
function judgeDeclaredBody(s) {
  const d = judgeDeclaredBodyDetail(s);
  return d === 'paint' ? 'bad' : d;
}
function judgeDeclaredChassis(s) {
  const t = norm(s);
  if (UNKNOWN_RE.test(t)) return null;
  const { rest } = stripNegations(t);
  if (/ضربه|تصادف|رنگ|جوش|تعویض|آسیب|خم ?شده|بتونه/.test(rest)) return 'bad';
  if (/سالم|پلمپ|بدون ?(?:ضربه|تصادف)/.test(t)) return 'ok';
  return null;
}

// حدس از متن آزاد وقتی فروشنده ارزیابی را پر نکرده (نتیجه‌ی ساده از analyzeText)
function textVerdict(side) {
  return side.bad.length ? 'bad' : side.ok.length ? 'ok' : null;
}

export function readCondition(json, description = '') {
  // --- ۱) ارزیابی ساختاریافته ---
  const declared = {};
  walk(json, (o) => {
    const strs = shallowStrings(o);
    const keys = strs.map(canonPart).filter(Boolean);
    if (keys.length !== 1) return;
    const part = keys[0];
    if (declared[part]) return;
    const status = strs.find((s) => !canonPart(s) && STATUS_RE.test(s) && s.length < 40);
    if (status) declared[part] = status;
  });

  const dBody = declared['بدنه'] ? judgeDeclaredBody(declared['بدنه']) : null;
  const chParts = ['شاسی', 'شاسی جلو', 'شاسی عقب', 'ستون‌ها'].filter((k) => declared[k]);
  const chJudge = Object.fromEntries(chParts.map((k) => [k, judgeDeclaredChassis(declared[k])]));
  let dChassis = null;
  if (chParts.some((k) => chJudge[k] === 'bad')) dChassis = 'bad';
  else if (chJudge['شاسی'] === 'ok' || (chJudge['شاسی جلو'] === 'ok' && chJudge['شاسی عقب'] === 'ok')) dChassis = 'ok';
  // فقط یک طرف (جلو یا عقب) سالم و طرف دیگر نامشخص/نامذکور ⇒ نامشخص (سالم فرض نمی‌شود)

  // --- ۲) متن توضیحات ---
  const text = analyzeText(description);
  const tBody = textVerdict(text.body);
  const tChassis = textVerdict(text.chassis);

  // --- ۳) ترکیب و مغایرت ---
  const conflict = { body: false, chassis: false, reasons: [], evidence: [] };
  let body = null;
  let bodyNote = declared['بدنه'] ? `${declared['بدنه']} (فروشنده)` : null;
  if (dBody === 'bad') body = 'bad';
  else if (dBody === 'ok') {
    if (text.body.bad.length) {
      body = null; // سالم قطعی نیست
      conflict.body = true;
      conflict.reasons.push('بدنه: فروشنده سالم اعلام کرده ولی در توضیحات نشانه‌ی رنگ/ضربه/تعویض هست');
      conflict.evidence.push(...text.body.bad.map((e) => `بدنه: «${e}»`));
      bodyNote = `${declared['بدنه']} (فروشنده) ⚠️ مغایرت با توضیحات: «${text.body.bad[0]}»`;
    } else body = 'ok';
  } else if (tBody) {
    // ارزیابی نیست/نامشخص ⇒ فقط از متن (بدِ متن بر خوبِ متن می‌چربد)
    body = tBody;
    bodyNote = tBody === 'ok' ? 'سالم (از توضیحات)' : `رنگ/ضربه/تعویض (از توضیحات): «${text.body.bad[0]}»`;
    if (declared['بدنه'] && !dBody) bodyNote = `${declared['بدنه']} (فروشنده) · ${bodyNote}`;
  }

  let chassis = null;
  let chassisNote = chParts.length
    ? chParts.map((k) => `${k}: ${declared[k]}`).join(' · ') + ' (فروشنده)'
    : null;
  if (dChassis === 'bad') chassis = 'bad';
  else if (dChassis === 'ok') {
    if (text.chassis.bad.length) {
      chassis = null;
      conflict.chassis = true;
      conflict.reasons.push('شاسی: فروشنده سالم اعلام کرده ولی در توضیحات نشانه‌ی ضربه/تصادف/رنگ/تعویض هست');
      conflict.evidence.push(...text.chassis.bad.map((e) => `شاسی: «${e}»`));
      chassisNote = `${chassisNote} ⚠️ مغایرت با توضیحات: «${text.chassis.bad[0]}»`;
    } else chassis = 'ok';
  } else if (tChassis) {
    chassis = tChassis;
    chassisNote = tChassis === 'ok' ? 'سالم (از توضیحات)' : `ضربه/آسیب (از توضیحات): «${text.chassis.bad[0]}»`;
    if (chParts.length) chassisNote = `${chParts.map((k) => `${k}: ${declared[k]}`).join(' · ')} (فروشنده) · ${chassisNote}`;
  }

  // سالمِ قطعی فقط وقتی هر دو صریحاً سالم و بدون مغایرت باشند؛ مغایرت ⇒ 'unknown' (نه healthy)
  const condition =
    body === 'bad' || chassis === 'bad'
      ? 'damaged'
      : body === 'ok' && chassis === 'ok' && !conflict.body && !conflict.chassis
      ? 'healthy'
      : 'unknown';

  // --- وضعیت جدای بدنه و شاسی (برای تنظیم جدای «ماشین‌های من») ---
  // بدنه: ok | paint (رنگ جزئی) | bad (شدید) | unknown ؛ شاسی: ok | bad | unknown
  // در مغایرت، شواهد بدتر (متن) حاکم است؛ ناموجود هرگز «ok» فرض نمی‌شود.
  const dBodyD = declared['بدنه'] ? judgeDeclaredBodyDetail(declared['بدنه']) : null;
  const tSev = text.body.bad.length ? text.body.sev || 'paint' : null;
  let bodyState;
  if (dBodyD === 'bad') bodyState = 'bad';
  else if (dBodyD === 'paint') bodyState = worstBody('paint', tSev);
  else if (dBodyD === 'ok') bodyState = tSev ?? 'ok';
  else bodyState = tSev ?? (text.body.ok.length ? 'ok' : 'unknown');
  let chassisState;
  if (dChassis === 'bad') chassisState = 'bad';
  else if (dChassis === 'ok') chassisState = text.chassis.bad.length ? 'bad' : 'ok';
  else chassisState = text.chassis.bad.length ? 'bad' : text.chassis.ok.length ? 'ok' : 'unknown';

  const hasConflict = conflict.body || conflict.chassis;
  return {
    condition,
    bodyState,
    chassisState,
    bodyNote,
    chassisNote,
    declared,
    conflict: hasConflict ? { ...conflict } : null,
    // متن اصلی آگهی دست‌نخورده می‌ماند (در getPost به‌صورت description برمی‌گردد)
  };
}
