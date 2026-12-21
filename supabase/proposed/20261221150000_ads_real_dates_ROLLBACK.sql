-- بازگشت: فقط ستون‌های افزوده‌شده حذف می‌شوند (داده‌ی دیگری دست نمی‌خورد). کد بدون این ستون‌ها هم کار می‌کند.
alter table public.ads drop column if exists published_at;
alter table public.ads drop column if exists edited_at;
alter table public.ads drop column if exists ladder_at;
