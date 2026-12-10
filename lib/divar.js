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

  return {
    fields,
    description: texts.join(' ').slice(0, 2000),
    price: priceKey ? parsePrice(fields[priceKey]) : null,
    year: yearKey ? parseYear(fields[yearKey]) : null,
    km: kmKey ? parseInt0(fields[kmKey]) : null,
  };
}

export const postUrl = (token) => `https://divar.ir/v/${token}`;
