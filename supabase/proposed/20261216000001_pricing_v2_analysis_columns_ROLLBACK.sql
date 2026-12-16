-- بازگرداندنِ migration پیشنهادی (فقط ستون‌های جدید را برمی‌دارد؛ هیچ ستون قدیمی لمس نمی‌شود)
drop index if exists public.ads_analysis_status_idx;
alter table public.ads drop constraint if exists ads_analysis_status_check;
alter table public.ads drop column if exists analysis_status;
alter table public.ads drop column if exists analysis_confidence;
alter table public.ads drop column if exists analysis;
alter table public.ads drop column if exists engine_version;
alter table public.ads drop column if exists district;
