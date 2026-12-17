// بارگذار تست: اجازه می‌دهد فایل‌های واقعی پروژه (با import مثل '@/lib/db' و './persian' بدون پسوند) در Node اجرا شوند
// و پکیج @supabase/supabase-js (که اینجا نصب نیست) با یک stub جایگزین شود. هیچ کدِ پروژه تغییر نمی‌کند.
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
