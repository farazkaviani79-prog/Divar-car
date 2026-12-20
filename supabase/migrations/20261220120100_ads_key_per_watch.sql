-- مدیریت کاربران — مرحله‌ی ۲: کلید اصلی ads از (token) به (token, watch_id) تا هر مالک نسخه‌ی خودش از یک آگهی را داشته باشد.
-- ⚠️ فقط بعد از بالا آمدن کد جدید روی Vercel اجرا شود (کد قدیمی با upsert روی token بعد از این تغییر خطا می‌دهد؛ کد جدید با هر دو کلید کار می‌کند).
-- هیچ ردیفی حذف یا تغییر نمی‌کند (کلید مرکب ضعیف‌تر از کلید قبلی است). watch_id باید خالی نباشد؛ در بررسی ۲۰ دسامبر هیچ ردیف خالی نبود.
do $$
begin
  if exists (select 1 from public.ads where watch_id is null) then
    raise exception 'ads.watch_id has NULL rows; aborting';
  end if;
end $$;
alter table public.ads alter column watch_id set not null;
alter table public.ads drop constraint if exists ads_pkey;
alter table public.ads add primary key (token, watch_id);
