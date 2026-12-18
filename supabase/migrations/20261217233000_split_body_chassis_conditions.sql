-- جداسازی «شرط بدنه» از «شرط شاسی» (۱۷ آذر ۱۴۰۵) — افزودنیِ بی‌خطر: فقط ستون‌های خالی‌پذیر؛ هیچ داده‌ای حذف یا بازنویسی نمی‌شود.
-- watches.body_mode   : strict | paint | any      (NULL ⇒ رفتار قدیمی بر اساس condition_mode)
-- watches.chassis_mode: strict | lenient | any    (NULL ⇒ رفتار قدیمی بر اساس condition_mode)
-- ads.body_state      : ok | paint | bad | unknown (NULL ⇒ هنوز با منطق جدید خوانده نشده)
-- ads.chassis_state   : ok | bad | unknown        (NULL ⇒ هنوز با منطق جدید خوانده نشده)
alter table public.watches add column if not exists body_mode    text;
alter table public.watches add column if not exists chassis_mode  text;
alter table public.ads     add column if not exists body_state    text;
alter table public.ads     add column if not exists chassis_state text;

comment on column public.watches.body_mode    is 'strict|paint|any؛ NULL = رفتار قدیمی (condition_mode)';
comment on column public.watches.chassis_mode is 'strict|lenient|any؛ NULL = رفتار قدیمی (condition_mode)';
comment on column public.ads.body_state       is 'ok|paint|bad|unknown؛ NULL = با منطق جدید خوانده نشده';
comment on column public.ads.chassis_state    is 'ok|bad|unknown؛ NULL = با منطق جدید خوانده نشده';
