import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUB = pathToFileURL(path.join(ROOT, 'tests/stubs/supabase.mjs')).href;
const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();

export async function resolve(spec, ctx, next) {
  if (spec === '@supabase/supabase-js') return { url: STUB, shortCircuit: true };
  if (spec.startsWith('@/')) {
    const base = path.join(ROOT, spec.slice(2));
    for (const c of [base, `${base}.js`, path.join(base, 'index.js')])
      if (isFile(c)) return { url: pathToFileURL(c).href, shortCircuit: true };
  }
  try {
    return await next(spec, ctx);
  } catch (e) {
    if ((spec.startsWith('./') || spec.startsWith('../')) && !path.extname(spec) && ctx.parentURL?.startsWith('file:')) {
      const c = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), `${spec}.js`);
      if (isFile(c)) return { url: pathToFileURL(c).href, shortCircuit: true };
    }
    throw e;
  }
}
