-- مرحله‌ی ۱ — هماهنگ‌سازی ساختار دیتابیس با کد (غیرمخرب، idempotent)
--
-- روی دیتابیس فعلی (پروژه‌ی divar-car) فقط ۲ محدودیت CHECK اضافه می‌شود.
-- بقیه‌ی دستورها بی‌اثرند (ستون‌ها و جدول bot_state از قبل وجود دارند)
-- و برای دیتابیس‌هایی است که از schema.sql نسخه‌ی قدیمی ساخته شده‌اند.
--
-- حذف/تغییر نوع/بازنویسی داده: ندارد.

-- جدول وضعیت ربات (اگر وجود نداشت)
create table if not exists bot_state (
  chat_id     text primary key,
  step        text,
  draft       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
alter table bot_state enable row level security;

-- ستون‌هایی که کد استفاده می‌کند (اگر وجود نداشتند)
alter table watches add column if not exists condition_mode text not null default 'strict';
alter table ads     add column if not exists condition    text;
alter table ads     add column if not exists body_note    text;
alter table ads     add column if not exists chassis_note text;

-- محدودیت مقدارها
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ads_condition_check'
                 and conrelid = 'public.ads'::regclass) then
    alter table ads add constraint ads_condition_check
      check (condition is null or condition in ('healthy', 'damaged', 'unknown'));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'watches_condition_mode_check'
                 and conrelid = 'public.watches'::regclass) then
    alter table watches add constraint watches_condition_mode_check
      check (condition_mode in ('strict', 'lenient', 'any'));
  end if;
end $$;
