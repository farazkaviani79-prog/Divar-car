'use client';
import { useEffect, useState } from 'react';

const toman = (n) => (n == null ? '—' : Math.round(n / 10).toLocaleString('fa-IR') + ' تومان');

export default function Feedback() {
  const [key, setKey] = useState('');
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    try { const k = localStorage.getItem('admin-key'); if (k) { setKey(k); load(k); } } catch {}
  }, []);

  async function load(k = key) {
    setErr('');
    try {
      const r = await fetch('/api/feedback', { headers: { 'x-admin-key': k } });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.status);
      setD(j);
      try { localStorage.setItem('admin-key', k); } catch {}
    } catch (e) { setErr(e.message); setD(null); }
  }

  if (!d)
    return (
      <div className="panel" style={{ maxWidth: 380 }}>
        <h1>ورود</h1>
        <div className="row">
          <input type="password" placeholder="رمز ادمین" value={key} onChange={(e) => setKey(e.target.value)} />
          <button onClick={() => load()}>ورود</button>
        </div>
        {err && <p className="err">{err}</p>}
      </div>
    );

  return (
    <>
      <h1>بازخورد مشتری‌ها</h1>
      <p className="sub">{d.days} روز اخیر. فقط ادمین این صفحه را می‌بیند؛ مشتری‌ها فقط رأی می‌دهند.</p>
      <div className="panel">
        <p>
          کل رأی‌ها: {d.total.toLocaleString('fa-IR')} · 👍 {d.up.toLocaleString('fa-IR')} · 👎 {d.down.toLocaleString('fa-IR')}
          {d.accuracy != null && <> · رضایت: {d.accuracy.toLocaleString('fa-IR')}٪</>}
        </p>
        {!!d.byReason.length && <p>علت 👎ها: {d.byReason.map((r) => `${r.label} (${r.n.toLocaleString('fa-IR')})`).join('، ')}</p>}
      </div>
      <div className="panel tablewrap">
        <h2>به تفکیک مدل</h2>
        {!d.byWatch.length ? <p className="empty">هنوز رأیی ثبت نشده.</p> : (
          <table>
            <thead><tr><th>شناسه‌ی مدل</th><th>👍</th><th>👎</th></tr></thead>
            <tbody>{d.byWatch.map((w) => <tr key={w.watch_id}><td>{w.watch_id}</td><td>{w.up}</td><td>{w.down}</td></tr>)}</tbody>
          </table>
        )}
      </div>
      <div className="panel tablewrap">
        <h2>آخرین 👎ها</h2>
        {!d.recentDown.length ? <p className="empty">—</p> : (
          <table>
            <thead><tr><th>آگهی</th><th>قیمت</th><th>میانه</th><th>علت</th></tr></thead>
            <tbody>
              {d.recentDown.map((r, i) => (
                <tr key={i}>
                  <td><a href={`https://divar.ir/v/${r.token}`} target="_blank" rel="noreferrer">{r.title || r.token}</a></td>
                  <td>{toman(r.price)}</td><td>{toman(r.median_price)}</td><td>{r.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
