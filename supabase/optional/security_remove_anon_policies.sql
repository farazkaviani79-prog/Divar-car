-- ⚠️ اختیاری — تا تأیید صریح اجرا نشود. قبل از اجرا حتماً بخوان.
--
-- وضعیت فعلی: متغیر SUPABASE_SERVICE_ROLE_KEY در Vercel در واقع «کلید anon» است
-- (کلید service_role را من به آن دسترسی نداشتم)، و برای اینکه کار کند، روی هر ۳ جدول
-- policy ای با نقش anon و شرط true ساخته شده. یعنی هر کس کلید anon + آدرس پروژه را
-- داشته باشد می‌تواند از طریق REST همه‌ی جدول‌ها را بخواند، تغییر دهد یا پاک کند.
--
-- ترتیب درست:
--   ۱) در Supabase → Project Settings → API → کلید «service_role» را کپی کن.
--   ۲) در Vercel مقدار SUPABASE_SERVICE_ROLE_KEY را با آن عوض کن و Redeploy کن.
--   ۳) بررسی کن ربات و سایت کار می‌کنند.
--   ۴) فقط بعد از آن، این فایل را اجرا کن.
--
-- اگر قبل از مرحله‌ی ۲ اجرا شود، سایت و ربات از کار می‌افتند.

drop policy if exists "server access watches"   on watches;
drop policy if exists "server access ads"       on ads;
drop policy if exists "server access bot_state" on bot_state;

-- بازگشت (rollback) در صورت نیاز:
-- create policy "server access watches"   on watches   for all to anon using (true) with check (true);
-- create policy "server access ads"       on ads       for all to anon using (true) with check (true);
-- create policy "server access bot_state" on bot_state for all to anon using (true) with check (true);
