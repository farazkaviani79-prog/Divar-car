// بارگذاری اسنپ‌شات فقط‌خواندنیِ دیتابیس (۱۶ آذر ۱۴۰۵) برای تست آفلاین.
// قالب هر خط: قیمت(میلیون)|کارکرد(هزار؛ -1=نامعلوم)|سال|وضعیت(h/u/d/خالی=خوانده‌نشده)|is_deal|عنوان
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'snapshot-2026-12-16');
const COND = { h: 'healthy', u: 'unknown', d: 'damaged', '': null };

export function loadSnapshot() {
  const watches = JSON.parse(fs.readFileSync(path.join(dir, 'watches.json'), 'utf8'));
  return watches.map((w) => {
    const lines = fs.readFileSync(path.join(dir, w.file), 'utf8').split('\n').filter(Boolean);
    const ads = lines.map((ln, i) => {
      const [price, km, year, cond, deal, ...t] = ln.split('|');
      return {
        token: `w${w.id}-${String(i).padStart(3, '0')}`,
        title: t.join('|'),
        price: Number(price) * 1e6,
        km: Number(km) < 0 ? null : Number(km) * 1000,
        year: year ? Number(year) : null,
        condition: COND[cond],
        is_deal: deal === '1',
        created_at: String(i).padStart(6, '0'),
      };
    });
    return { watch: w, ads };
  });
}
