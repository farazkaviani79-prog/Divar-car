// تست استخراج وضعیت بدنه و شاسی (lib/divar.js::readCondition / analyzeText).
// ساختار JSON دیوار با جفت‌های {title,value} شبیه‌سازی می‌شود (همان الگوی walk در کد).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readCondition, analyzeText } from '../lib/divar.js';
import { analyzeWatch } from '../lib/pricing.js';

const J = (pairs) => ({ widgets: pairs.map(([title, value]) => ({ title, value })) });
const BODY_OK = ['بدنه', 'سالم و بی‌خط و خش'];
const CH_FR = ['شاسی جلو', 'سالم و پلمپ'];
const CH_RE = ['شاسی عقب', 'سالم و پلمپ'];

// ---------- ۸ مورد الزامی ----------
test('۱) بدنه سالم و بدون رنگ ⇒ سالم، بدون مغایرت', () => {
  const r = readCondition(J([BODY_OK, CH_FR, CH_RE]), 'ماشین تمیز، بدون رنگ و بدون ضربه');
  assert.equal(r.condition, 'healthy');
  assert.equal(r.conflict, null);
});

test('۲) بدنه سالم در ارزیابی ولی «لکه رنگ» در توضیحات ⇒ مغایرت، نه سالم قطعی', () => {
  const desc = 'ماشین تمیز، یک لکه رنگ روی سپر دارد';
  const r = readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ']]), desc);
  assert.notEqual(r.condition, 'healthy');
  assert.equal(r.conflict?.body, true);
  assert.match(r.conflict.reasons[0], /بدنه/);
  assert.match(r.bodyNote, /مغایرت/);
  assert.ok(r.conflict.evidence.some((e) => e.includes('لکه رنگ')));
});

test('۳) شاسی سالم در ارزیابی ولی «ضربه‌خورده» در توضیحات ⇒ مغایرت شاسی', () => {
  const r = readCondition(J([BODY_OK, CH_FR, CH_RE]), 'شاسی جلو ضربه‌خورده است');
  assert.notEqual(r.condition, 'healthy');
  assert.equal(r.conflict?.chassis, true);
  assert.equal(r.conflict.body, false);
  assert.match(r.chassisNote, /مغایرت/);
});

test('۴) وضعیت عمومی شاسی «سالم و پلمپ» نادیده گرفته نمی‌شود', () => {
  const r = readCondition(J([BODY_OK, ['وضعیت شاسی', 'سالم و پلمپ']]), '');
  assert.equal(r.condition, 'healthy');
  assert.equal(r.declared['شاسی'], 'سالم و پلمپ');
  assert.match(r.chassisNote, /سالم و پلمپ/);
  // عنوان «شاسی» ساده هم همین‌طور
  assert.equal(readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ']]), '').condition, 'healthy');
});

test('۵) وضعیت شاسی نامشخص ⇒ سالم فرض نمی‌شود', () => {
  const r = readCondition(J([BODY_OK, ['وضعیت شاسی', 'نامشخص']]), '');
  assert.equal(r.condition, 'unknown');
  assert.equal(r.conflict, null);
  // فقط یک طرف (جلو) سالم و عقب ذکر نشده ⇒ باز هم سالم نیست
  assert.equal(readCondition(J([BODY_OK, CH_FR]), '').condition, 'unknown');
  // هیچ فیلدی نبود ⇒ سالم نیست
  assert.equal(readCondition({}, '').condition, 'unknown');
});

test('۶) «بدون رنگ» (و صورت‌های نفی) رنگ‌شدگی تلقی نمی‌شود', () => {
  for (const s of ['بدون رنگ', 'بی رنگ', 'بیرنگ', 'بدون رنگ و ضربه', 'بدون رنگ و بدون ضربه', 'رنگ نشده', 'ضربه نخورده', 'هیچ رنگی نخورده', 'تعویض نشده', 'تصادفی نیست', 'بدنه بی‌رنگ و بدون صافکاری']) {
    const a = analyzeText(s);
    assert.equal(a.body.bad.length, 0, `body.bad برای «${s}»`);
    assert.equal(a.chassis.bad.length, 0, `chassis.bad برای «${s}»`);
  }
  assert.ok(analyzeText('بدنه بدون رنگ').body.ok.length > 0);
  assert.equal(readCondition(J([BODY_OK, CH_FR, CH_RE]), 'کاملا بدون رنگ').conflict, null);
});

test('۷) «یک لکه رنگ دارد» تشخیص داده می‌شود (و صورت‌های هم‌خانواده)', () => {
  assert.ok(analyzeText('یک لکه رنگ دارد').body.bad.length > 0);
  for (const s of ['چند لکه رنگ', 'تمام رنگ', 'تمام‌رنگ', 'دور رنگ', 'رنگ‌شدگی', 'کاپوت رنگ شده', 'صافکاری و بتونه', 'تعویض گلگیر', 'تعویض در', 'تصادفی', 'ضربه‌خورده']) {
    assert.ok(analyzeText(s).body.bad.length > 0, s);
  }
  // بدون ارزیابی فروشنده، «لکه رنگ» ⇒ آسیب‌دیده (رفتار قبلی: متن بد ⇒ damaged)
  assert.equal(readCondition({}, 'یک لکه رنگ دارد').condition, 'damaged');
});

test('۸) «بدنه سالم، فقط یک در تعویض شده» ⇒ مغایرت یا غیرسالم', () => {
  const desc = 'بدنه سالم، فقط یک در تعویض شده';
  const withDecl = readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ']]), desc);
  assert.notEqual(withDecl.condition, 'healthy');
  assert.equal(withDecl.conflict?.body, true);
  const textOnly = readCondition({}, desc);
  assert.equal(textOnly.condition, 'damaged'); // بدِ متن بر خوبِ متن می‌چربد
  // بدون «فقط» و بدون ویرگول هم همین
  assert.notEqual(readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ']]), 'بدنه سالم یک در تعویض شده').condition, 'healthy');
});

// ---------- موارد تکمیلی ----------
test('تعویض‌های غیربدنه (روغن/لاستیک/باتری) و «ضربه‌گیر» آسیب بدنه نیست', () => {
  for (const s of ['تعویض روغن و لاستیک انجام شده', 'باتری تعویض شده', 'ضربه گیر نو', 'تسمه تایم تعویض شد']) {
    const a = analyzeText(s);
    assert.equal(a.body.bad.length, 0, s);
    assert.equal(a.chassis.bad.length, 0, s);
  }
});

test('ارزیابی شاسی: هر مقدار بد (ضربه‌خورده/رنگ‌شده/تعویض‌شده) ⇒ آسیب‌دیده؛ ستون‌ها هم لحاظ می‌شود', () => {
  for (const v of ['ضربه‌خورده', 'رنگ‌شده', 'تعویض‌شده']) {
    assert.equal(readCondition(J([BODY_OK, ['شاسی جلو', v], CH_RE]), '').condition, 'damaged', v);
    assert.equal(readCondition(J([BODY_OK, ['وضعیت شاسی', v]]), '').condition, 'damaged', v);
  }
  assert.equal(readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ'], ['ستون‌ها', 'رنگ‌شده']]), '').condition, 'damaged');
  assert.equal(readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ'], ['ستون‌ها', 'سالم']]), '').condition, 'healthy');
});

test('ارزیابی بدنه: رنگ‌شدگی/تعویض/تصادفی ⇒ آسیب‌دیده؛ «صافکاری بی‌رنگ» و نامشخص ⇒ بد نیست', () => {
  const ch = [['شاسی', 'سالم و پلمپ']];
  for (const v of ['رنگ‌شدگی', 'تمام‌رنگ', 'دوررنگ', 'تعویض', 'تصادفی'])
    assert.equal(readCondition(J([['بدنه', v], ...ch]), '').condition, 'damaged', v);
  assert.equal(readCondition(J([['بدنه', 'صافکاری بی‌رنگ'], ...ch]), '').condition, 'healthy');
  assert.equal(readCondition(J([['بدنه', 'نامشخص'], ...ch]), '').condition, 'unknown');
});

test('مقدار ناموجود هرگز سالم فرض نمی‌شود', () => {
  assert.equal(readCondition(null, '').condition, 'unknown');
  assert.equal(readCondition(J([['بدنه', 'سالم و بی‌خط و خش']]), '').condition, 'unknown'); // شاسی نامعلوم
  assert.equal(readCondition(J([CH_FR, CH_RE]), '').condition, 'unknown'); // بدنه نامعلوم
});

test('متن اصلی آگهی دست‌نخورده می‌ماند و شاهد مغایرت بخشی از همان متن است', () => {
  const desc = 'بدنه سالم، فقط یک در تعویض شده';
  const r = readCondition(J([BODY_OK, ['شاسی', 'سالم و پلمپ']]), desc);
  assert.equal(desc, 'بدنه سالم، فقط یک در تعویض شده'); // ورودی تغییر نکرده
  assert.ok(desc.includes('یک در تعویض شده'));
  assert.ok(r.conflict.evidence.some((e) => e.includes('یک در تعویض شده')));
  assert.equal(r.declared['بدنه'], 'سالم و بی‌خط و خش'); // مقدار خام فروشنده هم حفظ می‌شود
});

test('ارقام و حروف عربی/فارسی (ي ك، ۰-۹) نرمال می‌شوند', () => {
  assert.ok(analyzeText('يك لكه رنگ دارد').body.bad.length > 0);
  assert.ok(analyzeText('۲ درب تعویض شده').body.bad.length > 0);
});

// ---------- سازگاری با موتورهای قیمت‌گذاری (بدون تغییر فرمول) ----------
test('آگهیِ دارای مغایرت: condition ذخیره‌شونده یکی از مقادیر فعلی است (سازگار با CHECK دیتابیس)', () => {
  const r = readCondition(J([BODY_OK, CH_FR, CH_RE]), 'لکه رنگ دارد');
  assert.ok(['healthy', 'damaged', 'unknown'].includes(r.condition));
  assert.equal(r.condition, 'unknown');
});

test('V2: آگهیِ مغایرت‌دار هرگز «فرصت قوی» با فرض سالم نمی‌شود؛ strict ⇒ ناکافی', () => {
  const CUR = 1405;
  const W = { id: 1, year_min: 1390, year_max: 1404, discount_pct: 10, condition_mode: 'strict' };
  let s = 11;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const mk = (i) => ({ token: `m${i}`, title: `کوییک ${i}`, year: 1399 + (i % 5), km: 40000 + (i % 7) * 9000, price: Math.round((1.6e9 * (0.97 + rnd() * 0.06)) / 1e6) * 1e6, condition: 'healthy', created_at: String(1000 + i) });
  const pool = Array.from({ length: 120 }, (_, i) => mk(i));
  const conflicted = readCondition(J([BODY_OK, CH_FR, CH_RE]), 'لکه رنگ دارد');
  const clean = readCondition(J([BODY_OK, CH_FR, CH_RE]), '');
  const mkT = (tok, c) => ({ token: tok, title: 'هدف ' + tok, year: 1401, km: tok === 'tc' ? 61500 : 63200, price: tok === 'tc' ? 1.4e9 : 1.41e9, condition: c.condition, created_at: '9999' });
  const A = analyzeWatch([...pool, mkT('tc', conflicted), mkT('tn', clean)], W, { cur: CUR });
  assert.equal(A.byToken.get('tc').status, 'insufficient');
  assert.ok(['strong', 'review'].includes(A.byToken.get('tn').status), 'همان آگهی بدون مغایرت فرصت است: ' + A.byToken.get('tn').status);
});

test('V1 (کد قدیمی دست‌نخورده): condOk سخت‌گیرانه فقط healthy را می‌پذیرد، پس unknown/مغایرت رد می‌شود', async () => {
  const { legacyEvaluate } = await import('../lib/pricing_legacy.js');
  const pool = Array.from({ length: 30 }, (_, i) => ({ token: `p${i}`, year: 1401, price: 1.6e9 + i * 1e6, condition: 'healthy', created_at: '1' }));
  const W = { discount_pct: 10, condition_mode: 'strict' };
  const row = (c) => ({ token: 'x', year: 1401, km: 50000, price: 1.2e9, condition: c, created_at: '2' });
  const a = legacyEvaluate(row('healthy'), pool, W);
  const b = legacyEvaluate(row(readCondition(J([BODY_OK, CH_FR, CH_RE]), 'لکه رنگ دارد').condition), pool, W);
  assert.equal(a.isDeal, true);
  assert.equal(b.isDeal, false);
});

// ---------- آگهی واقعی (۲۰۶ تیپ ۲، مدل ۹۹؛ ۱۷ آذر ۱۴۰۵) ----------
const REAL_DESC = `باسلام
۲۰۶تیپ دو مدل۹۸/۱۲/۱۲
کاپوت و درب راننده بدون ضعف رنگ دارد
۶۵هزارتا کارکرد به شرط کارشناسی
تک برگ سند
دریچه گاز سیمی ،گیربکس کامل تیپ۵ فابریک کارخانه
فنی سواری بدون کوچک ترین صدا درصد به شرط مکانیک شما
بدنه بدون نیش و قری
زاپاس زیرش نرفته
تا برج ۱۲ بیمه دارد`;
const REAL_ROWS = [['موتور', 'سالم'], ['وضعیت شاسی‌ها', 'سالم و پلمپ'], ['بدنه', 'سالم و بی‌خط و خش'], ['گیربکس', 'سالم و پلمپ']];

test('آگهی واقعی: عنوان «وضعیت شاسی‌ها» (جمع) خوانده می‌شود', () => {
  const r = readCondition(J(REAL_ROWS), '');
  assert.equal(r.declared['شاسی'], 'سالم و پلمپ');
  assert.equal(r.condition, 'healthy'); // بدون توضیحات متناقض
});

test('آگهی واقعی: «کاپوت و درب راننده … رنگ دارد» با بدنه‌ی «سالم و بی‌خط و خش» ⇒ مغایرت بدنه، شاهد فقط همان خط', () => {
  const r = readCondition(J(REAL_ROWS), REAL_DESC);
  assert.equal(r.condition, 'unknown');
  assert.equal(r.conflict?.body, true);
  assert.equal(r.conflict.chassis, false);
  assert.deepEqual(r.conflict.evidence, ['بدنه: «کاپوت و درب راننده بدون ضعف رنگ دارد»']);
  assert.equal(r.declared['بدنه'], 'سالم و بی‌خط و خش');
  assert.match(r.bodyNote, /مغایرت/);
  assert.equal(r.chassisNote, 'شاسی: سالم و پلمپ (فروشنده)');
});

test('ردیف‌های ارزیابی در یک ظرف مشترک: مقدار موتور/گیربکس هرگز به بدنه یا شاسی نسبت داده نمی‌شود', () => {
  // فقط «بدنه» و موتور و گیربکس (شاسی ذکر نشده) — پیش‌تر مقدار «سالم»ِ موتور به بدنه نسبت داده می‌شد
  const r = readCondition(J([['موتور', 'سالم'], ['بدنه', 'رنگ‌شدگی'], ['گیربکس', 'سالم و پلمپ']]), '');
  assert.equal(r.declared['بدنه'], 'رنگ‌شدگی');
  assert.equal(r.condition, 'damaged');
  const r2 = readCondition(J([['موتور', 'سالم'], ['گیربکس', 'سالم و پلمپ']]), '');
  assert.equal(r2.declared['بدنه'], undefined);
  assert.equal(r2.declared['شاسی'], undefined);
  assert.equal(r2.condition, 'unknown');
});

test('هر خط توضیحات بند جداست (شاهد کل متن نیست)', () => {
  const a = analyzeText('بدنه سالم\nیک در تعویض شده\nموتور عالی');
  assert.deepEqual(a.body.bad, ['یک در تعویض شده']);
});

// ---- گزارش کاربر (۱ دی ۱۴۰۵): «گلگیر عقب راننده رنگ» / «گلگیر جلو ابرنگ» با «بدنه سالم و بی‌خط و خش» ----
test('الف) قطعه + چند موقعیت + «رنگ» و غلط‌های رایج ⇒ شاهد رنگ‌شدگی (جزئی، نه شدید)', () => {
  for (const s of ['گلگیر عقب راننده رنگ', 'گلگیر جلو ابرنگ', 'گلکیر جلو چپ رنگ', 'کاپوت و سقف رنگ', 'درب عقب شاگرد رنگی', 'در جلو راست رنگ', 'کپوت ابر رنگ', 'گلگیر جلو و عقب رنگ شده']) {
    const a = analyzeText(s);
    assert.ok(a.body.bad.length > 0, s);
    assert.equal(a.body.sev, 'paint', s);
  }
});
test('ب) نفی و رنگِ خودرو رنگ‌شدگی نیست (بی‌رنگ، رنگ نشده، رنگ فابریک/سفید، «در رنگ…»)', () => {
  for (const s of ['گلگیر عقب راننده بی رنگ', 'گلگیر رنگ نشده', 'کاپوت رنگ فابریک', 'کاپوت رنگ سفید', 'رنگ سفید صدفی', 'ماشین در رنگ و بدنه سالم است', 'در رنگ سفید', 'سقف رنگ اصلی', 'بدون رنگ و گلگیر عقب راننده سالم'])
    assert.equal(analyzeText(s).body.bad.length, 0, s);
});
test('ج) فروشنده «سالم و بی‌خط و خش» ولی توضیحات رنگ قطعه می‌گوید ⇒ مغایرت، نه سالم؛ bodyState=paint', () => {
  const json = { widgets: [{ title: 'بدنه', value: 'سالم و بی‌خط و خش' }, { title: 'شاسی‌ها', value: 'سالم و پلمپ' }] };
  const r = readCondition(json, 'ماشین تمیز\nگلگیر عقب راننده رنگ\nگلگیر جلو ابرنگ');
  assert.notEqual(r.condition, 'healthy');
  assert.ok(r.conflict?.body);
  assert.equal(r.bodyState, 'paint');
  assert.equal(r.chassisState, 'ok');
});

// ---- گزارش ارزیابی (۱ دی ۱۴۰۵): «اتاق تعویض» و «۴ یا ۵ تکه رنگ» با «بدنه سالم» ----
import { isPromo } from '../lib/divar.js';
test('«اتاق تعویض» و صورت‌های هم‌خانواده ⇒ آسیب شدید بدنه؛ نفی آن‌ها سالم است', () => {
  for (const s of ['تیبا ۲مدل ۴۰۰اتاق تعویض', 'اتاق عوض شده', 'تعویض اتاق', 'اتاق تصادفی', 'اتاق جوش خورده']) {
    const a = analyzeText(s); assert.ok(a.body.bad.length > 0, s); assert.equal(a.body.sev, 'bad', s);
  }
  for (const s of ['اتاق تعویض نشده', 'بدون اتاق تعویض', 'اتاق تصادفی نیست', 'اتاق سالم، تعویض روغن و لاستیک', 'اتاق سالم تعویض روغن'])
    assert.equal(analyzeText(s).body.bad.length, 0, s);
});
test('«N تکه رنگ»: ۳ و بیشتر (و «چند») شدید؛ ۱ و ۲ جزئی؛ نفی بی‌اثر', () => {
  for (const s of ['4 یا 5 تکه رنگ', '۴ تا ۵ تکه رنگ', 'سه تکه رنگ', 'چند تکه رنگ', '5 قطعه رنگ', '۴-۵ تکه رنگ']) { const a = analyzeText(s); assert.equal(a.body.sev, 'bad', s); }
  for (const s of ['یک تکه رنگ', 'دو تکه رنگ', '2 تکه رنگی', '۱ نقطه رنگ']) { const a = analyzeText(s); assert.equal(a.body.sev, 'paint', s); }
  for (const s of ['بدون تکه رنگ', 'هیچ تکه رنگ ندارد', 'بی تکه رنگ']) assert.equal(analyzeText(s).body.bad.length, 0, s);
});
test('فروشنده «سالم» ولی توضیحات «اتاق تعویض» یا «۴ یا ۵ تکه رنگ» ⇒ مغایرت، نه سالم؛ bodyState=bad', () => {
  const json = { widgets: [{ title: 'بدنه', value: 'سالم و بی‌خط و خش' }, { title: 'شاسی‌ها', value: 'سالم و پلمپ' }] };
  for (const d of ['تیبا ۲مدل ۴۰۰اتاق تعویض', 'ماشین تمیز\n4 یا 5 تکه رنگ']) {
    const r = readCondition(json, d); assert.notEqual(r.condition, 'healthy', d); assert.ok(r.conflict?.body, d); assert.equal(r.bodyState, 'bad', d);
  }
});
test('آگهی تبلیغاتی: نمایندگی فروش/جهت معرفی/تبلیغاتی ⇒ بله؛ سرویس یا گارانتی نمایندگی ⇒ نه', () => {
  for (const s of ['این آگهی نمایندگی فروش خودرو است', 'جهت معرفی نمایندگی', 'آگهی تبلیغاتی', 'قیمت فیک']) assert.ok(isPromo(s), s);
  for (const s of ['سرویس‌ها در نمایندگی انجام شده', 'گارانتی نمایندگی دارد', 'ماشین سالم و تمیز']) assert.ok(!isPromo(s), s);
});

test('«پر» = گلگیر در گفتار: «دوتا پر رنگ» رنگ جزئی، «سه تا پر رنگی» رنگ زیاد؛ «پررنگ/رنگ پر رنگ» بی‌اثر', async () => {
  const { analyzeText } = await import('../lib/divar.js');
  assert.equal(analyzeText('دوتا پر رنگ کاپوت لیسه').body.sev, 'paint');
  assert.equal(analyzeText('پر راننده رنگ').body.sev, 'paint');
  assert.equal(analyzeText('سه تا پر رنگی').body.sev, 'bad');
  for (const t of ['رنگ سفید پر رنگ', 'ماشین پررنگ و شیک', 'سالم پر قدرت', 'پر رنگ']) assert.equal(analyzeText(t).body.sev, null, t);
});

test('«دوتا در رنگ» = دو درب رنگ‌شده؛ «در رنگ و بدنه سالم»/«در رنگ سفید»/«دو در رنگ» (مبهم) بی‌اثر', async () => {
  const { analyzeText } = await import('../lib/divar.js');
  assert.equal(analyzeText('دوتا در رنگ کاپوت لیسه').body.sev, 'paint');
  assert.equal(analyzeText('دو تا در جلو رنگ').body.sev, 'paint');
  assert.equal(analyzeText('سه تا در رنگی').body.sev, 'bad');
  for (const t of ['در رنگ و بدنه سالم', 'در رنگ سفید', 'دو در رنگ', 'دوتا در رنگ سفید']) assert.equal(analyzeText(t).body.sev, null, t);
});
