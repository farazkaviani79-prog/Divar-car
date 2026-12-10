-- این فایل را کامل در Supabase → SQL Editor اجرا کن

create table if not exists watches (
  id            bigserial primary key,
  label         text not null,              -- نام نمایشی، مثلاً «پژو ۲۰۷ دنده‌ای»
  query         text not null,              -- عبارت جستجو در دیوار، مثلاً «پژو 207»
  city_id       text not null default '1',  -- ۱ = تهران
  year_min      int,                        -- سال شمسی
  year_max      int,
  km_max        int,
  max_price     bigint,                     -- تومان (سقف دستی)
  discount_pct  int not null default 10,    -- چند درصد زیر میانه‌ی بازار
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

create table if not exists ads (
  token         text primary key,           -- شناسه‌ی آگهی دیوار
  watch_id      bigint references watches(id) on delete cascade,
  title         text,
  price         bigint,                     -- تومان
  km            int,
  year          int,                        -- سال شمسی
  image         text,
  excluded      boolean not null default false,  -- اقساطی / حواله / قیمت نامعتبر
  is_deal       boolean not null default false,
  median_price  bigint,
  sample_count  int,
  deal_reason   text,
  notified      boolean not null default false,
  created_at    timestamptz not null default now()
);

create index if not exists ads_watch_year_idx on ads (watch_id, year, created_at);
create index if not exists ads_deal_idx on ads (is_deal, created_at desc);

-- فقط سرور (service role) دسترسی دارد
alter table watches enable row level security;
alter table ads enable row level security;
