-- مدیریت کاربران (۳۰ آذر ۱۴۰۵) — مرحله‌ی ۱: افزودنی و بی‌خطر؛ هیچ داده‌ای حذف یا بازنویسی نمی‌شود.
-- ⚠️ ترتیب: اول این فایل (با کد قدیمی و جدید سازگار است)، بعد کد جدید روی Vercel، و فقط بعد از آن فایل ..._ads_key_per_watch.sql
create table if not exists public.app_users (
  chat_id    text primary key,                 -- شناسه‌ی چت بله
  name       text,
  role       text not null default 'viewer',   -- viewer | full | admin
  active     boolean not null default true,
  expires_at timestamptz,                      -- NULL = نامحدود
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- RLS روشن و بدون هیچ policy ⇒ فقط service_role (سرور) دسترسی دارد؛ کلید anon هیچ دسترسی ندارد
alter table public.app_users enable row level security;
comment on table public.app_users is 'کاربران ربات/وب؛ مالک اصلی = BALE_CHAT_ID (نیازی به ردیف ندارد)';

-- ماشینِ کاربر: NULL = لیست اصلی (مدیر)
alter table public.watches add column if not exists owner_chat_id text;
create index if not exists watches_owner_idx on public.watches(owner_chat_id);
comment on column public.watches.owner_chat_id is 'NULL = لیست اصلی؛ وگرنه chat_id کاربر «کامل» صاحب این ماشین';
