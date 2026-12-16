-- ⚠️ پیشنهادی — اجرا نشده و در پوشه‌ی migrations هم نیست تا خودکار اجرا نشود.
-- موتور v2 برای کار کردن به این ستون‌ها نیاز ندارد (فقط ستون‌های فعلی را پر می‌کند).
-- این ستون‌ها فقط برای نمایش بهتر در سایت/گزارش و ثبت تاریخچه‌ی تحلیل هستند.
-- غیرمخرب: فقط افزودن ستونِ خالی‌پذیر؛ هیچ داده‌ای حذف یا بازنویسی نمی‌شود.

alter table public.ads add column if not exists analysis_status text;        -- strong | review | insufficient | suspicious | none
alter table public.ads add column if not exists analysis_confidence numeric;  -- ۰..۱
alter table public.ads add column if not exists analysis jsonb;               -- خروجی کامل تحلیل (مرجع، z، پرچم‌ها، دلایل)
alter table public.ads add column if not exists engine_version text;          -- 'v1' | 'v2'
alter table public.ads add column if not exists district text;                -- محله/منطقه (نیازمند خواندن از جزئیات آگهی؛ فعلاً ذخیره نمی‌شود)

alter table public.ads drop constraint if exists ads_analysis_status_check;
alter table public.ads add constraint ads_analysis_status_check
  check (analysis_status is null or analysis_status in ('strong','review','insufficient','suspicious','none')) not valid;

create index if not exists ads_analysis_status_idx on public.ads (watch_id, analysis_status);
