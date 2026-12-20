-- بازگشت مرحله‌ی ۱. ⚠️ ماشین‌های کاربران (owner_chat_id پر) با حذف ستون به لیست اصلی می‌پیوندند؛ اول آن‌ها را غیرفعال یا حذف کن.
drop index if exists public.watches_owner_idx;
alter table public.watches drop column if exists owner_chat_id;
drop table if exists public.app_users;
