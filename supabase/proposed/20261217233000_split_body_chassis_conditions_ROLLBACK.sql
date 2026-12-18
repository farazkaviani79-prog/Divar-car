-- بازگشت (فقط اگر لازم شد): ستون‌های جدید را حذف می‌کند. قبل از اجرا مطمئن شو کد جدید دیگر آن‌ها را نمی‌خواند.
alter table public.watches drop column if exists body_mode;
alter table public.watches drop column if exists chassis_mode;
alter table public.ads     drop column if exists body_state;
alter table public.ads     drop column if exists chassis_state;
