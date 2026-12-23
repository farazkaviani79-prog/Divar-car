-- پیشنهادی — اجرا نشده. جدول جدید و افزایشی؛ به هیچ جدول موجودی دست نمی‌زند.
create table if not exists ad_feedback (
  token        text not null,
  watch_id     integer not null,
  chat_id      text not null,
  vote         smallint,                 -- 1 = 👍 ، -1 = 👎
  reason       text,                     -- p | b | a | s (فقط برای 👎)
  title        text,
  price        bigint,
  median_price bigint,
  deal_reason  text,
  body_state   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (token, watch_id, chat_id)
);
create index if not exists ad_feedback_updated_idx on ad_feedback (updated_at desc);
alter table ad_feedback enable row level security; -- فقط service_role
