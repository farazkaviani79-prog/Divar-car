// دیتابیس جعلیِ درون‌حافظه با API شبیه supabase-js (فقط آنچه پروژه استفاده می‌کند).
// گزینه‌ها: serverCap (سقف ردیف در هر درخواست، مثل max-rows)، hideAfter (سرور بعد از این تعداد ردیفِ select چیزی نمی‌دهد
// ولی count کامل را می‌گوید ⇒ شبیه‌سازی داده‌ی ناقص)، failSelectRange (خطا در select صفحه‌بندی‌شده).
export function makeDb({ tables = {}, serverCap = 1000, hideAfter = null, failSelectRange = false, failCompositeUpsert = false, rejectColumns = [] } = {}) {
  const log = [];
  const T = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
  const from = (table) => {
    const st = { op: 'select', filters: [], payload: null, opts: null, range: null, limit: null, wantCount: false };
    const rows = () => (T[table] ||= []);
    const matches = (r) =>
      st.filters.every(([kind, c, v]) =>
        kind === 'eq' ? r[c] === v : kind === 'in' ? v.includes(r[c]) : kind === 'notnull' ? r[c] != null : kind === 'gte' ? String(r[c]) >= String(v) : true
      );
    const b = {
      select(cols, opts) { if (st.op === 'select') { st.wantCount = !!opts?.count; st.cols = cols; } return b; },
      eq(c, v) { st.filters.push(['eq', c, v]); return b; },
      in(c, v) { st.filters.push(['in', c, v]); return b; },
      not(c, op, v) { if (op === 'is' && v === null) st.filters.push(['notnull', c]); return b; },
      gte(c, v) { st.filters.push(['gte', c, v]); return b; },
      order() { return b; },
      range(f, t) { st.range = [f, t]; return b; },
      limit(n) { st.limit = n; return b; },
      update(p) { st.op = 'update'; st.payload = p; return b; },
      upsert(p, o) { st.op = 'upsert'; st.payload = p; st.opts = o; return b; },
      insert(p) { st.op = 'insert'; st.payload = p; return b; },
      delete() { st.op = 'delete'; return b; },
      single() { st.single = true; return b; },
      maybeSingle() { st.single = true; return b; },
      then(res, rej) {
        let out;
        const colErr = (c) => ({ data: null, error: { message: `Could not find the '${c}' column of '${table}' in the schema cache` }, count: null });
        if (st.op === 'select' && rejectColumns.some((c) => String(st.cols || '').split(',').includes(c))) {
          return Promise.resolve(colErr(rejectColumns.find((c) => String(st.cols).split(',').includes(c)))).then(res, rej);
        }
        if ((st.op === 'upsert' || st.op === 'insert') && (Array.isArray(st.payload) ? st.payload : [st.payload]).some((r) => rejectColumns.some((c) => c in r))) {
          log.push({ op: st.op + '-rejected', table });
          return Promise.resolve(colErr(rejectColumns.find((c) => (Array.isArray(st.payload) ? st.payload : [st.payload]).some((r) => c in r)))).then(res, rej);
        }
        if (st.op === 'select') {
          log.push({ op: 'select', table, range: st.range });
          let all = rows().filter(matches).sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)) || String(x.token).localeCompare(String(y.token)));
          if (st.range && failSelectRange) out = { data: null, error: { message: 'boom-range' }, count: null };
          else {
            const total = all.length;
            let slice;
            if (st.range) {
              const [f, t] = st.range;
              slice = all.slice(f, Math.min(t, f + serverCap - 1) + 1);
              if (hideAfter != null) slice = all.slice(f, Math.min(t + 1, hideAfter)).slice(0, serverCap);
            } else slice = all.slice(0, Math.min(st.limit ?? serverCap, serverCap));
            out = { data: st.single ? (slice[0] ? { ...slice[0] } : null) : slice.map((r) => ({ ...r })), error: null, count: st.wantCount ? total : null };
          }
        } else if (st.op === 'update') {
          const hit = rows().filter(matches);
          hit.forEach((r) => Object.assign(r, st.payload));
          log.push({ op: 'update', table, payload: st.payload, filters: st.filters, n: hit.length });
          out = { data: null, error: null };
        } else if (st.op === 'upsert' || st.op === 'insert') {
          const arr = Array.isArray(st.payload) ? st.payload : [st.payload];
          log.push({ op: st.op, table, n: arr.length, onConflict: st.opts?.onConflict });
          if (failCompositeUpsert && st.op === 'upsert' && String(st.opts?.onConflict || '').includes(',')) {
            return Promise.resolve({ data: null, error: { message: 'there is no unique or exclusion constraint matching the ON CONFLICT specification' } }).then(res, rej);
          }
          for (const r of arr) {
            const keys = (st.opts?.onConflict || (table === 'bot_state' ? 'chat_id' : '')).split(',').filter(Boolean);
            const ex = keys.length ? rows().find((x) => keys.every((k) => x[k] === r[k])) : null;
            if (ex && !st.opts?.ignoreDuplicates) Object.assign(ex, r);
            else if (!(st.opts?.ignoreDuplicates && ex)) rows().push({ ...r });
          }
          out = { data: null, error: null };
        } else {
          log.push({ op: st.op, table });
          if (st.op === 'delete') T[table] = rows().filter((r) => !matches(r));
          out = { data: null, error: null };
        }
        return Promise.resolve(out).then(res, rej);
      },
    };
    return b;
  };
  return { from, log, tables: T };
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
