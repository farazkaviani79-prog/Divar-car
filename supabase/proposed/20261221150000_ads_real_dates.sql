-- پیشنهاد (اجرا نشده): تاریخ‌های واقعی آگهی دیوار کنار created_at (= اولین دیده‌شدن توسط اسکنر؛ دست‌نخورده می‌ماند).
-- فقط افزودن ستون‌های nullable؛ بدون حذف/بازنویسی داده. بدون این migration سیستم کامل کار می‌کند (V2.1 به created_at برمی‌گردد).
alter table public.ads add column if not exists published_at timestamptz; -- «انتشار آگهی» (پایه‌ی سن و وزن زمانی)
alter table public.ads add column if not exists edited_at    timestamptz; -- «آخرین به‌روزرسانی» (فقط ثبت؛ جایگزین انتشار نمی‌شود)
alter table public.ads add column if not exists ladder_at    timestamptz; -- «آخرین نردبان» (فقط ثبت)
