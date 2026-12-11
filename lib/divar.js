// دیوار API رسمی عمومی ندارد؛ این همان درخواست‌هایی است که سایت divar.ir می‌زند.
// اگر دیوار ساختار را عوض کند، فقط همین فایل باید اصلاح شود.
import { parsePrice, parseInt0, parseYear } from './persian';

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
  };
}

export const postUrl = (token) => `https://divar.ir/v/${token}`;

// ---------------- وضعیت بدنه و شاسی ----------------
// بخش «ارزیابی فروشنده» در دیوار اختیاری است. اول آن را می‌خوانیم،
// اگر نبود، از عنوان و توضیحات آگهی حدس می‌زنیم.
const PARTS = ['شاسی جلو', 'شاسی عقب', 'بدنه', 'موتور', 'گیربکس'];
const STATUS_RE = /سالم|ضربه|تصادف|رنگ|تعویض|پلمپ|خط|خش|صافکاری|تعمیر|اوراق|آسیب/;
const norm = (s) => String(s || '').replace(/‌/g, ' ').replace(/\s+/g, ' ').trim();

function shallowStrings(o, depth = 2, out = []) {
  if (depth < 0 || !o || typeof o !== 'object') return out;
  for (const v of Object.values(o)) {
    if (typeof v === 'string') out.push(v.trim());
    else if (v && typeof v === 'object') shallowStrings(v, depth - 1, out);
  }
  return out;
}

function judgeBody(s) {
  s = norm(s);
  if (/تمام ?رنگ|دور ?رنگ|چند ?لکه|لکه ?رنگ|رنگ ?شده|رنگ ?شدگی|تصادف|اوراق/.test(s)) return 'bad';
  if (/بی ?رنگ|بدون ?رنگ|سالم|خط و خش|صافکاری/.test(s)) return 'ok';
  if (/رنگ/.test(s)) return 'bad';
  return null;
}
function judgeChassis(s) {
  s = norm(s);
  if (/ضربه|تصادف|رنگ|جوش|تعویض|آسیب/.test(s)) return 'bad';
  if (/سالم|پلمپ/.test(s)) return 'ok';
  return null;
}

// حدس از متن آزاد (وقتی فروشنده ارزیابی را پر نکرده)
function guessFromText(text) {
  let t = norm(text);
  // عبارت‌های منفی مثل «بدون رنگ» یا «بی رنگ و ضربه» را خنثی کن تا با «رنگ» اشتباه نشود
  const bodyOk = /بی ?رنگ|بیرنگ|بدون ?رنگ|فابریک|فول ?فابریک/.test(t);
  const chassisOk = /شاسی ?(ها)? ?(سالم|پلمپ)/.test(t) || /بدون ?(ضربه|تصادف)/.test(t);
  t = t.replace(/(بی|بدون) ?(رنگ ?(شدگی|و ضربه|و تصادف)?|ضربه|تصادف|خط و خش)/g, ' ');
  const bodyBad =
    /تصادف|دور ?رنگ|تمام ?رنگ|لکه ?رنگ|رنگ ?(شده|شدگی|دارد|داره|خورده)|(کاپوت|سقف|گلگیر|درب?|صندوق|سپر|رکاب) ?(جلو|عقب)? ?(رنگ|تعویض)|اوراق/.test(t);
  const chassisBad = /شاسی ?(جلو|عقب)? ?(ضربه|جوش|رنگ|آسیب|تعویض)|ضربه ?خورده/.test(t);
  return {
    body: bodyBad ? 'bad' : bodyOk ? 'ok' : null,
    chassis: chassisBad ? 'bad' : chassisOk ? 'ok' : null,
  };
}

export function readCondition(json, description = '') {
  const declared = {};
  walk(json, (o) => {
    const strs = shallowStrings(o);
    const keys = strs.filter((s) => PARTS.includes(norm(s)));
    if (keys.length !== 1) return;
    const part = norm(keys[0]);
    if (declared[part]) return;
    const status = strs.find((s) => !PARTS.includes(norm(s)) && STATUS_RE.test(s) && s.length < 40);
    if (status) declared[part] = status;
  });

  const guess = guessFromText(description);

  // بدنه
  let body = declared['بدنه'] ? judgeBody(declared['بدنه']) : null;
  let bodyNote = declared['بدنه'] ? `${declared['بدنه']} (فروشنده)` : null;
  if (!body && guess.body) {
    body = guess.body;
    bodyNote = guess.body === 'ok' ? 'سالم (از توضیحات)' : 'رنگ/تصادف (از توضیحات)';
  }

  // شاسی جلو و عقب
  const f = declared['شاسی جلو'];
  const r = declared['شاسی عقب'];
  let chassis = null;
  let chassisNote = null;
  if (f || r) {
    const jf = f ? judgeChassis(f) : null;
    const jr = r ? judgeChassis(r) : null;
    chassis = jf === 'bad' || jr === 'bad' ? 'bad' : jf === 'ok' && jr === 'ok' ? 'ok' : null;
    chassisNote = `جلو: ${f || '—'} · عقب: ${r || '—'} (فروشنده)`;
  }
  if (!chassis && guess.chassis) {
    chassis = guess.chassis;
    chassisNote = guess.chassis === 'ok' ? 'سالم (از توضیحات)' : 'ضربه‌خورده (از توضیحات)';
  }

  const condition =
    body === 'bad' || chassis === 'bad' ? 'damaged' : body === 'ok' && chassis === 'ok' ? 'healthy' : 'unknown';

  return { condition, bodyNote, chassisNote, declared };
}
