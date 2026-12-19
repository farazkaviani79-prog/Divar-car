-- بازگشت: فقط ستون افزوده‌شده حذف می‌شود (کد بدون این ستون هم کار می‌کند و به ترتیب id برمی‌گردد).
alter table public.watches drop column if exists last_scanned_at;
