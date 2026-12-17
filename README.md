# ماشین‌یاب دیوار

هر ۲۰ دقیقه آگهی‌های خودرو تهران را برای مدل‌هایی که انتخاب کرده‌ای می‌گردد، قیمت هر آگهی را با **میانه‌ی** آگهی‌های هم‌مدل و هم‌سالِ ۳۰ روز اخیر مقایسه می‌کند، و آگهی‌های ارزان را در **ربات بله** و صفحه‌ی وب نشان می‌دهد.

## قانون «قیمت خوب»
- اگر سقف قیمت گذاشته‌ای → قیمت باید زیرش باشد.
- اگر حداقل ۵ آگهی هم‌مدل و هم‌سال وجود داشته باشد → قیمت باید حداقل «٪» تعیین‌شده (پیش‌فرض ۱۰٪) زیر میانه باشد.
- اگر داده‌ی بازار هنوز کم است → فقط سقف قیمت ملاک است.
- آگهی‌های اقساطی، حواله، پیش‌فروش، لیزینگ، «توافقی» و قیمت‌های زیر ۵۰ میلیون حذف می‌شوند.
- قیمتی که کمتر از نصف میانه باشد «مشکوک» است و اعلام نمی‌شود (معمولاً پیش‌قسط یا قیمت فیک).

> چرا میانه و نه میانگین؟ یک آگهی با قیمت پرت (مثلاً ۱۰ برابر) میانگین را خراب می‌کند ولی میانه را نه.

---

## راه‌اندازی (فقط با مرورگر)

### ۱. Supabase
1. در supabase.com یک پروژه‌ی جدید بساز.
2. **SQL Editor** → محتوای `supabase/schema.sql` را paste کن → **Run**.
3. **Project Settings → API**: مقدار `Project URL` و کلید `service_role` را کپی کن.

### ۲. ربات بله
1. در بله به **@botfather** پیام بده → `/newbot` → توکن را کپی کن.
2. به ربات خودت یک پیام بفرست (مثلاً `سلام`).
3. در مرورگر باز کن: `https://tapi.bale.ai/bot<TOKEN>/getUpdates`
4. عدد `"chat":{"id": ...}` را کپی کن؛ این `BALE_CHAT_ID` است.

### ۳. GitHub
1. یک repo جدید بساز (private).
2. **Add file → Upload files** → همه‌ی فایل‌ها و پوشه‌ها را بکش و رها کن → Commit.
3. فایل workflow معمولاً با آپلود منتقل نمی‌شود (پوشه‌ی نقطه‌دار). پس: **Add file → Create new file** → نام فایل را دقیقاً `.github/workflows/scan.yml` بنویس → محتوای همین فایل را paste کن → Commit.

### ۴. Vercel
1. **Add New → Project** → همین repo را Import کن.
2. قبل از Deploy، در **Environment Variables** این‌ها را بگذار:

| نام | مقدار |
|---|---|
| `SUPABASE_URL` | Project URL از Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | کلید service_role |
| `BALE_BOT_TOKEN` | توکن ربات |
| `BALE_CHAT_ID` | chat id |
| `ADMIN_PASSWORD` | یک رمز دلخواه برای صفحه‌ی مدل‌ها |
| `CRON_SECRET` | یک رشته‌ی تصادفی طولانی (مثلاً ۴۰ کاراکتر) |

3. **Deploy**.

### ۵. تست اتصال به دیوار (مهم)
رمز دیگر در URL پذیرفته نمی‌شود (در تاریخچه‌ی مرورگر و لاگ‌ها می‌ماند). احراز هویت فقط با هدر است.
صفحه‌ی سایتت را باز کن، F12 ← Console و این را بچسبان (رمز را `prompt` می‌پرسد و ذخیره نمی‌شود):
```js
fetch('/api/debug?q=' + encodeURIComponent('پژو 207'), { headers: { 'x-admin-key': prompt('ADMIN_PASSWORD') } })
  .then(r => r.json()).then(j => console.log(JSON.stringify(j, null, 1)))
```
معادل با curl: `curl -H "x-admin-key: $ADMIN_PASSWORD" "https://<your-app>.vercel.app/api/debug?q=پژو 207"`
(روش دوم: `Authorization: Bearer <CRON_SECRET>`). بدون هدر ⇒ ۴۰۱؛ اگر `?key=` را هم بفرستی ⇒ ۴۰۰.

تنظیم webhook ربات (`/api/bale/setup`) هم همین‌طور است:
```js
fetch('/api/bale/setup', { headers: { 'x-admin-key': prompt('ADMIN_PASSWORD') } })
  .then(r => r.json()).then(j => console.log(JSON.stringify(j, null, 1)))
```
- اگر `postsFound` بیشتر از صفر بود و `firstPostParsed` قیمت/سال/کارکرد داشت → همه‌چیز درست است.
- اگر `error` با `HTTP 403` یا `451` دیدی → دیوار IP سرورهای خارج از ایران را بسته. راه‌حل در پایین.
- اگر `postsFound` صفر بود → دیوار ساختار API را عوض کرده؛ خروجی را برایم بفرست تا `lib/divar.js` را اصلاح کنم.

### ۶. زمان‌بندی اسکن
در GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
- `SCAN_URL` = `https://<your-app>.vercel.app/api/scan`
- `CRON_SECRET` = همان مقداری که در Vercel گذاشتی

بعد در تب **Actions** → «Divar scan» → **Run workflow** تا یک بار دستی اجرا شود.
از این به بعد هر ۲۰ دقیقه خودکار اجرا می‌شود (Vercel رایگان فقط روزی یک cron اجازه می‌دهد، برای همین از GitHub Actions استفاده شده).

### ۷. انتخاب مدل‌ها
`https://<your-app>.vercel.app/watches` → رمز ادمین → مدل‌ها را اضافه کن.
- «عبارت جستجو» همان چیزی است که در سرچ دیوار تایپ می‌کنی، مثلاً `پژو 207 دنده ای`، `دنا پلاس توربو`، `تارا اتوماتیک`.
- عبارت دقیق‌تر = میانه‌ی دقیق‌تر. «پژو» تنها خیلی کلی است.

---

## اگر دیوار سرور خارجی را بست
تابع Vercel در آمریکا اجرا می‌شود. اگر تست مرحله‌ی ۵ خطای 403 داد، باید فقط بخش اسکن روی یک سرور ایرانی (مثلاً VPS ارزان در ایران یا سرویس‌هایی مثل لیارا/پارس‌پک) اجرا شود. بقیه (صفحه‌ی وب، Supabase) همان‌جا می‌مانند.

## فایل‌ها
- `lib/divar.js` — درخواست به دیوار (تنها جایی که با تغییر دیوار باید اصلاح شود)
- `lib/scanner.js` — منطق تشخیص قیمت خوب
- `lib/bale.js` — ارسال پیام بله
- `app/page.js` — صفحه‌ی فرصت‌ها
- `app/watches/page.js` — مدیریت مدل‌ها
- `app/api/scan` — اسکن (فراخوانی توسط GitHub Actions)
- `app/api/debug` — تست اتصال به دیوار
