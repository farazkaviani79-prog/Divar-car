-- بازگشت کلید ads به (token). ⚠️ اگر بعد از چندکاربره شدن آگهی‌ی مشترک بین دو ماشین ذخیره شده باشد، اول باید نسخه‌های اضافه حذف شوند
-- (اینجا خودکار حذف نمی‌شود چون ممکن است داده‌ی کاربران باشد).
alter table public.ads drop constraint if exists ads_pkey;
alter table public.ads add primary key (token);
alter table public.ads alter column watch_id drop not null;
