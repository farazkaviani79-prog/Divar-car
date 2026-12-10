import { createClient } from '@supabase/supabase-js';

let client;
export function db() {
  if (!client) {
    client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
  }
  return client;
}

export function isAdmin(req) {
  const auth = req.headers.get('authorization') || '';
  const key = req.headers.get('x-admin-key') || '';
  return (
    (process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`) ||
    (process.env.ADMIN_PASSWORD && key === process.env.ADMIN_PASSWORD)
  );
}
