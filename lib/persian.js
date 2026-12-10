const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

export function toEnDigits(s) {
  return String(s ?? '')
    .replace(/[۰-۹]/g, (d) => FA.indexOf(d))
    .replace(/[٠-٩]/g, (d) => AR.indexOf(d));
}

// «۸۵۰٬۰۰۰٬۰۰۰ تومان» → 850000000 ، «توافقی» → null
export function parsePrice(text) {
  if (!text) return null;
  const t = toEnDigits(text).replace(/٫/g, '.');
  if (/توافقی|تماس/.test(t)) return null;
  const n = Number(t.replace(/[^\d.]/g, ''));
  if (!n) return null;
  if (t.includes('میلیارد')) return Math.round(n * 1e9);
  if (t.includes('میلیون')) return Math.round(n * 1e6);
  return Math.round(n);
}

export function parseInt0(text) {
  if (!text) return null;
  const t = toEnDigits(text);
  if (!/\d/.test(t)) return /صفر/.test(t) ? 0 : null;
  return Number(t.replace(/[^\d]/g, ''));
}

// «۱۳۹۸» یا «2019» یا «قبل از ۱۳۶۶» → سال شمسی
export function parseYear(text) {
  if (!text) return null;
  const m = toEnDigits(text).match(/(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  return y > 1900 ? y - 621 : y;
}

export function fmtToman(n) {
  if (n == null) return '—';
  return new Intl.NumberFormat('fa-IR').format(n) + ' تومان';
}

export function fmtNum(n) {
  if (n == null) return '—';
  return new Intl.NumberFormat('fa-IR').format(n);
}
