// اجرای اسکن بیرون از Vercel (GitHub Actions). همان runAll که مسیر /api/scan صدا می‌زند؛ هیچ منطق قیمت‌گذاری‌ای تغییر نکرده.
// اجرا: node --import ./scripts/register-run.mjs scripts/run-scan.mjs
// کلیدها فقط از متغیرهای محیطی (Secrets مخزن) خوانده می‌شوند و هرگز چاپ نمی‌شوند.
const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'BALE_BOT_TOKEN', 'BALE_CHAT_ID'];

export async function main(env = process.env, log = console.log) {
  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`متغیر محیطی ناقص: ${missing.join(', ')}`);
  const { runAll } = await import('../lib/scanner.js');
  const budget = Number(env.SCAN_BUDGET_MS) > 0 ? Number(env.SCAN_BUDGET_MS) : 540_000;
  const t0 = Date.now();
  const summary = await runAll(budget);
  for (const s of summary)
    log(s.error ? `ERR  ${s.watch}: ${s.error}` : s.skipped ? `SKIP ${s.watch}: ${s.skipped}` : `OK   ${s.watch}: found=${s.found} new=${s.new} deals=${s.deals}`);
  log(`done in ${Math.round((Date.now() - t0) / 1000)}s, watches=${summary.length}`);
  return summary;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main()
    .then((s) => process.exit(s.length && s.every((x) => x.error) ? 1 : 0))
    .catch((e) => { console.error('scan failed:', String(e.message || e)); process.exit(1); });
}
