-- =====================================================================
--  ماشین‌یاب دیوار — ساختار کامل پایگاه داده (نسخه‌ی هماهنگ با کد)
--
--  * این فایل idempotent است: هم روی دیتابیس خالی کار می‌کند و هم روی
--    دیتابیس موجود (هیچ جدول یا داده‌ای حذف یا بازنویسی نمی‌شود).
--  * فقط تغییرات «افزودنی» دارد: create if not exists / add column if not exists.
--  * کد با کلید service_role به دیتابیس وصل می‌شود. service_role از RLS رد
--    می‌شود، پس در این فایل برای نقش anon هیچ policy ای تعریف نشده است.
--    (بخش «امنیت» در گزارش مرحله‌ی ۱ را ببین.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- watches: ماشین‌هایی که دنبالشان می‌گردیم
-- استفاده‌کننده‌ها: lib/bot.js, app/api/watches/route.js, lib/scanner.js
-- ---------------------------------------------------------------------
create table if not exists watches (
  id             bigserial primary key,
  label          text not null,                -- نام نمایشی، مثلاً «پژو ۲۰۷ دنده‌ای»
  query          text not null,                -- عبارت جستجو در دیوار، مثلاً «پژو 207»
  city_id        text not null default '1',    -- ۱ = تهران
  year_min       int,                          -- سال شمسی
  year_max       int,
  km_max         int,
  max_price      bigint,                       -- تومان (سقف دستی)
  discount_pct   int  not null default 10,     -- چند درصد زیر میانه‌ی بازار
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  condition_mode text not null default 'strict' -- strict | lenient | any  (شرط بدنه/شاسی)
);

-- ---------------------------------------------------------------------
-- ads: آگهی‌های دیوار
-- استفاده‌کننده‌ها: lib/scanner.js, lib/bot.js, app/page.js
-- ---------------------------------------------------------------------
create table if not exists ads (
  token         text primary key,              -- شناسه‌ی آگهی دیوار
  watch_id      bigint references watches(id) on delete cascade,
  title         text,
  price         bigint,                        -- تومان
  km            int,
  year          int,                           -- سال شمسی
  image         text,
  excluded      boolean not null default false,-- اقساطی / حواله / قیمت نامعتبر
  is_deal       boolean not null default false,
  median_price  bigint,
  sample_count  int,
  deal_reason   text,
  notified      boolean not null default false,
  created_at    timestamptz not null default now(),
  condition     text,                          -- healthy | damaged | unknown | NULL (هنوز خوانده نشده)
  body_note     text,                          -- توضیح وضعیت بدنه
  chassis_note  text                           -- توضیح وضعیت شاسی
);

-- ---------------------------------------------------------------------
-- bot_state: وضعیت گفت‌وگوی ربات بله (مرحله‌ی فعلی و پیش‌نویس)
-- استفاده‌کننده: lib/bot.js
-- ---------------------------------------------------------------------
create table if not exists bot_state (
  chat_id     text primary key,
  step        text,
  draft       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- ارتقای دیتابیس‌های قدیمی‌تر (اگر جدول‌ها از نسخه‌ی اول ساخته شده باشند)
-- روی دیتابیس فعلی بی‌اثر است.
-- ---------------------------------------------------------------------
alter table watches add column if not exists condition_mode text not null default 'strict';
alter table ads     add column if not exists condition    text;
alter table ads     add column if not exists body_note    text;
alter table ads     add column if not exists chassis_note text;

-- ---------------------------------------------------------------------
-- محدودیت مقدارها (مطابق مقادیری که کد می‌نویسد)
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- ایندکس‌ها
--   ads_watch_year_idx : خواندن آگهی‌های یک مدل در اسکن (scanner.js)
--   ads_deal_idx       : لیست «فرصت‌ها» مرتب‌شده بر اساس زمان (bot.js, page.js)
--   (کلیدهای اصلی token / id / chat_id خودشان ایندکس دارند)
-- ---------------------------------------------------------------------
create index if not exists ads_watch_year_idx on ads (watch_id, year, created_at);
create index if not exists ads_deal_idx       on ads (is_deal, created_at desc);

-- ---------------------------------------------------------------------
-- RLS: روشن؛ فقط service_role (که RLS را دور می‌زند) دسترسی دارد
-- ---------------------------------------------------------------------
alter table watches   enable row level security;
alter table ads       enable row level security;
alter table bot_state enable row level security;
