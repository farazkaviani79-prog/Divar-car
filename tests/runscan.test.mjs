// اجرای مستقل اسکن (GitHub Actions)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDb } from './helpers/fakeDb.mjs';

const { main } = await import('../scripts/run-scan.mjs');
const ENV = { SUPABASE_URL: 'http://fake', SUPABASE_SERVICE_ROLE_KEY: 'k', BALE_BOT_TOKEN: 't', BALE_CHAT_ID: '1' };
process.env.SUPABASE_URL = 'http://fake';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k';

test('متغیر محیطی ناقص ⇒ خطای واضح، بدون چاپ مقدار کلیدها', async () => {
  await assert.rejects(() => main({ SUPABASE_URL: 'http://x' }, () => {}), (e) => /BALE_BOT_TOKEN/.test(e.message) && !/http:\/\/x/.test(e.message));
});
test('بدون دیده‌بان فعال ⇒ خلاصه‌ی خالی و بدون خطا', async () => {
  globalThis.__FAKE_SUPABASE__ = makeDb({ tables: { watches: [], app_users: [], ads: [], bot_state: [] } });
  const logs = [];
  const s = await main({ ...ENV, SCAN_BUDGET_MS: '5000' }, (l) => logs.push(l));
  assert.deepEqual(s, []);
  assert.match(logs.at(-1), /watches=0/);
});

test('شکست ارسال بله در لاگ می‌آید ولی توکن هرگز چاپ نمی‌شود', async () => {
  const { baleCall } = await import('../lib/bale.js');
  process.env.BALE_BOT_TOKEN = 'SECRET123TOKEN';
  const errs = [];
  const orig = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  const f = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ status: 403, json: async () => ({ ok: false, description: 'Forbidden SECRET123TOKEN' }) });
    await baleCall('sendMessage', {});
    globalThis.fetch = async () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } }); };
    await baleCall('sendPhoto', {});
  } finally { console.error = orig; globalThis.fetch = f; delete process.env.BALE_BOT_TOKEN; }
  assert.equal(errs.length, 2);
  assert.match(errs[0], /http=403/);
  assert.match(errs[1], /ECONNRESET/);
  assert.ok(!errs.join('\n').includes('SECRET123TOKEN'));
});
