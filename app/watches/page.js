'use client';
import { useEffect, useState } from 'react';

const EMPTY = { label: '', query: '', year_min: '', year_max: '', km_max: '', max_price: '', discount_pct: '10' };
const fa = (n) => (n == null ? '—' : new Intl.NumberFormat('fa-IR').format(n));

export default function Watches() {
  const [key, setKey] = useState('');
  const [list, setList] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanOut, setScanOut] = useState(null);

  useEffect(() => {
    try {
      const k = localStorage.getItem('admin-key');
      if (k) { setKey(k); load(k); }
    } catch {}
  }, []);

  async function api(path, opts = {}, k = key) {
    const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', 'x-admin-key': k } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  }

  async function load(k = key) {
    setErr('');
    try {
      setList(await api('/api/watches', {}, k));
      try { localStorage.setItem('admin-key', k); } catch {}
    } catch (e) { setErr(e.message); setList(null); }
  }

  async function add(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api('/api/watches', { method: 'POST', body: JSON.stringify(form) });
      setForm(EMPTY); await load();
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  async function toggle(w) {
    await api('/api/watches', { method: 'PATCH', body: JSON.stringify({ id: w.id, active: !w.active }) });
    load();
  }
  async function remove(w) {
    if (!confirm(`«${w.label}» حذف شود؟`)) return;
    await api(`/api/watches?id=${w.id}`, { method: 'DELETE' });
    load();
  }
  async function scanNow() {
    setBusy(true); setScanOut(null);
    try { setScanOut(await api('/api/scan', { method: 'POST' })); } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  const f = (name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }) });

  if (!list)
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
      <h1>مدل‌هایی که دنبالشانی</h1>
      <p className="sub">هر ۲۰ دقیقه آگهی‌های تهران برای این مدل‌ها بررسی می‌شود.</p>

      <form className="panel" onSubmit={add}>
        <div className="form">
          <label>عبارت جستجو در دیوار *<input required placeholder="پژو 207 دنده ای" {...f('query')} /></label>
          <label>نام نمایشی<input placeholder="۲۰۷ دستی" {...f('label')} /></label>
          <label>از سال (شمسی)<input inputMode="numeric" placeholder="1398" {...f('year_min')} /></label>
          <label>تا سال<input inputMode="numeric" placeholder="1403" {...f('year_max')} /></label>
          <label>حداکثر کارکرد (کیلومتر)<input inputMode="numeric" placeholder="100000" {...f('km_max')} /></label>
          <label>سقف قیمت (تومان)<input inputMode="numeric" placeholder="900000000" {...f('max_price')} /></label>
          <label>چند ٪ زیر میانه‌ی بازار<input inputMode="numeric" {...f('discount_pct')} /></label>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button disabled={busy}>افزودن</button>
          {err && <span className="err">{err}</span>}
        </div>
      </form>

      <div className="panel tablewrap">
        {!list.length ? (
          <p className="empty">هنوز مدلی اضافه نکرده‌ای.</p>
        ) : (
          <table>
            <thead>
              <tr><th>مدل</th><th>جستجو</th><th>سال</th><th>کارکرد</th><th>سقف قیمت</th><th>٪</th><th></th></tr>
            </thead>
            <tbody>
              {list.map((w) => (
                <tr key={w.id} style={{ opacity: w.active ? 1 : 0.45 }}>
                  <td><b>{w.label}</b></td>
                  <td>{w.query}</td>
                  <td>{fa(w.year_min)} – {fa(w.year_max)}</td>
                  <td>{fa(w.km_max)}</td>
                  <td>{fa(w.max_price)}</td>
                  <td>{fa(w.discount_pct)}</td>
                  <td className="row">
                    <button type="button" className="ghost" onClick={() => toggle(w)}>{w.active ? 'توقف' : 'فعال'}</button>
                    <button type="button" className="ghost" onClick={() => remove(w)}>حذف</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <div className="row">
          <button type="button" onClick={scanNow} disabled={busy}>{busy ? 'در حال اسکن…' : 'اسکن همین الان'}</button>
          <span className="sub" style={{ margin: 0 }}>اسکن اول فقط داده جمع می‌کند؛ میانه‌ی بازار بعد از چند اسکن دقیق می‌شود.</span>
        </div>
        {scanOut && <pre>{JSON.stringify(scanOut, null, 2)}</pre>}
      </div>
    </>
  );
}
