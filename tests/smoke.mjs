import { loadSnapshot } from './load.mjs';
import { analyzeWatch, STATUS_FA } from '../lib/pricing.js';
for (const { watch, ads } of loadSnapshot()) {
  const r = analyzeWatch(ads, watch, { cur: 1405 });
  console.log(watch.label, r.total, 'fit rows', r.poolSize, r.stats);
}
