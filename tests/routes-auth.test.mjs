// تست احراز هویت مسیرهای /api/debug و /api/bale/setup (فایل‌های واقعی route.js) و adminGuard.
// قواعد: فقط هدر (x-admin-key یا Bearer CRON_SECRET) و از طریق isAdmin موجود؛ رمز در URL رد می‌شود.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { jsonResponse } from './helpers/fakeDb.mjs';

process.env.ADMIN_PASSWORD = 'adm-pass-test';
process.env.CRON_SECRET = 'cron-secret-test';
process.env.BALE_BOT_TOKEN = 'BT';
process.env.PUBLIC_URL = 'https://example.test';
const { GET: debugGET } = await import('../app/api/debug/route.js');
const { GET: setupGET } = await import('../app/api/bale/setup/route.js');
const { adminGuard, SECRET_PARAMS } = await import('../lib/adminGuard.js');
const { isAdmin } = await import('../lib/db.js');

let fetched;
beforeEach(() => {
  fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    if (String(url).includes('/setWebhook')) return jsonResponse({ ok: true, result: true });
    if (String(url).includes('/getWebhookInfo')) return jsonResponse({ ok: true, result: { url: 'https://example.test/api/bale?s=SECRET' } });
    return jsonResponse({ ok: true });
  };
});

const req = (path, headers = {}) => new Request(`https://app.test${path}`, { headers });
const ADM = { 'x-admin-key': 'adm-pass-test' };
const CRON = { authorization: 'Bearer cron-secret-test' };

for (const [name, GET, base] of [['debug', debugGET, '/api/debug?token=abc'], ['bale/setup', setupGET, '/api/bale/setup']]) {
  const sep = base.includes('?') ? '&' : '?';
  test(`${name}: بدون هدر ⇒ ۴۰۱ و هیچ درخواست بیرونی`, async () => {
    const r = await GET(req(base));
    assert.equal(r.status, 401);
    assert.equal(fetched.length, 0);
  });
  test(`${name}: رمز درست فقط در URL (?key=) ⇒ ۴۰۱ (پذیرفته نمی‌شود)`, async () => {
    for (const k of ['key', 'password', 'x-admin-key'])
      for (const v of ['adm-pass-test', 'cron-secret-test']) {
        const r = await GET(req(`${base}${sep}${k}=${v}`));
        assert.equal(r.status, 401, `${k}=${v}`);
      }
    assert.equal(fetched.length, 0);
  });
  test(`${name}: هدر نادرست ⇒ ۴۰۱`, async () => {
    assert.equal((await GET(req(base, { 'x-admin-key': 'wrong' }))).status, 401);
    assert.equal((await GET(req(base, { authorization: 'Bearer wrong' }))).status, 401);
    assert.equal((await GET(req(base, { authorization: 'adm-pass-test' }))).status, 401);
    assert.equal(fetched.length, 0);
  });
  test(`${name}: هدر درست + رمز در URL ⇒ ۴۰۰ و هیچ درخواست بیرونی`, async () => {
    for (const h of [ADM, CRON]) {
      const r = await GET(req(`${base}${sep}key=whatever`, h));
      assert.equal(r.status, 400);
      assert.equal((await r.json()).error, 'secrets_in_url_not_allowed');
      assert.equal(r.headers.get('cache-control'), 'no-store');
    }
    assert.equal(fetched.length, 0);
  });
  test(`${name}: x-admin-key درست ⇒ مجاز`, async () => {
    const r = await GET(req(base, ADM));
    assert.equal(r.status, 200);
  });
  test(`${name}: Bearer CRON_SECRET درست ⇒ مجاز`, async () => {
    const r = await GET(req(base, CRON));
    assert.equal(r.status, 200);
  });
}

test('bale/setup: آدرس webhook (حاوی راز) در پاسخ مخفی می‌ماند', async () => {
  const j = await (await setupGET(req('/api/bale/setup', ADM))).json();
  assert.equal(j.info.result.url, '(hidden)');
  assert.ok(!JSON.stringify(j).includes('SECRET'));
});

test('debug: پارامتر token (غیرِ رمز) در URL مجاز است و مسدود نمی‌شود', async () => {
  const r = await debugGET(req('/api/debug?token=abc', ADM));
  assert.notEqual(r.status, 400);
  assert.notEqual(r.status, 401);
});

test('منبع: هیچ‌کدام از دو مسیر ?key= یا ADMIN_PASSWORD را مستقیم نمی‌خوانند و از isAdmin/adminGuard استفاده می‌کنند', () => {
  for (const f of ['../app/api/debug/route.js', '../app/api/bale/setup/route.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.ok(!/searchParams\.get\(\s*['"]key['"]\s*\)/.test(code), f);
    assert.ok(!/ADMIN_PASSWORD/.test(code), f);
    assert.match(code, /import \{ isAdmin \} from '@\/lib\/db'/);
    assert.match(code, /adminGuard\(req, isAdmin\)/);
  }
});

test('adminGuard: واحد', () => {
  const ok = (h, qs = '') => new Request(`https://a.test/x${qs}`, { headers: h });
  assert.equal(adminGuard(ok(ADM), isAdmin), null);
  assert.equal(adminGuard(ok(CRON), isAdmin), null);
  assert.equal(adminGuard(ok({}), isAdmin).status, 401);
  for (const k of SECRET_PARAMS) assert.equal(adminGuard(ok(ADM, `?${k}=1`), isAdmin).status, 400, k);
  assert.equal(adminGuard(ok(ADM, '?KEY=1'), isAdmin).status, 400); // حساس به بزرگ/کوچک نیست
  assert.equal(adminGuard(ok(ADM, '?q=abc&token=t'), isAdmin), null);
  assert.equal(adminGuard(ok(ADM, '?extra=1'), isAdmin, ['extra']).status, 400);
});

test('isAdmin: بدون متغیر محیطی تنظیم‌شده، هدر خالی هرگز مجاز نیست', () => {
  const a = process.env.ADMIN_PASSWORD, c = process.env.CRON_SECRET;
  delete process.env.ADMIN_PASSWORD; delete process.env.CRON_SECRET;
  try {
    assert.ok(!isAdmin(new Request('https://a.test/', { headers: { 'x-admin-key': '', authorization: 'Bearer ' } })));
    assert.ok(!isAdmin(new Request('https://a.test/')));
  } finally { process.env.ADMIN_PASSWORD = a; process.env.CRON_SECRET = c; }
});
