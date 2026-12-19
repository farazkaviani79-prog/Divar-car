-- چرخش عادلانه‌ی اسکن (۲۸ آذر ۱۴۰۵) — افزودنیِ بی‌خطر: یک ستون خالی‌پذیر؛ هیچ داده‌ای حذف یا بازنویسی نمی‌شود.
-- watches.last_scanned_at: آخرین باری که این ماشین اسکن شد (NULL ⇒ هنوز اسکن نشده ⇒ اول نوبت).
alter table public.watches add column if not exists last_scanned_at timestamptz;
comment on column public.watches.last_scanned_at is 'زمان آخرین اسکن؛ NULL = هنوز اسکن نشده (در صف، اول نوبت)';
