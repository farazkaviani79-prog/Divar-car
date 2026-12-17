// جایگزین @supabase/supabase-js در تست: به دیتابیسِ جعلیِ فعلی (globalThis.__FAKE_SUPABASE__) وصل می‌شود.
export function createClient() {
  return { from: (...a) => globalThis.__FAKE_SUPABASE__.from(...a) };
}
