'use client';
import { useEffect, useState } from 'react';

const ROLE_FA = { viewer: 'مشاهده', full: 'کامل', admin: 'ادمین' };
const EMPTY = { chat_id: '', name: '', role: 'viewer', days: '30' };
const fdate = (iso) => (iso ? new Date(iso).toLocaleDateString('fa-IR') : 'نامحدود');

export default function Users() {
  const [key, setKey] = useState('');
  const [list, setList] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const k = localStorage.getItem('admin-key');
      if (k) { setKey(k); load(k); }
    } catch {}
  }, []);

  async function api(method, path, body, k = key) {
    const r = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'x-admin-key': k },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  }

  async function load(k = key) {
    setErr('');
    try {
      const j = await api('GET', '/api/users', null, k);
      setList(j.users);
      try { localStorage.setItem('admin-key', k); } catch {}
    } catch (e) { setErr(e.message); setList(null); }
  }

  async function run(fn) {
    setBusy(true); setErr('');
    try { await fn(); await load(); } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  const add = (e) => { e.preventDefault(); run(async () => { await api('POST', '/api/users', form); setForm(EMPTY); }); };
  const patch = (u, p) => run(() => api('PATCH', '/api/users', { chat_id: u.chat_id, ...p }));
  const remove = (u) => { if (confirm(`کاربر ${u.chat_id} حذف شود؟`)) run(() => api('DELETE', `/api/users?chat_id=${encodeURIComponent(u.chat_id)}`)); };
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
      <h1>کاربران</h1>
      <p className="sub">
        مشاهده: لیست و فرصت‌های مدیر را می‌بیند و هشدارها را می‌گیرد (فقط‌خواندنی). کامل: ماشین‌های خودش را می‌سازد و هشدارش به چت خودش می‌رود. ادمین: همه‌چیز + مدیریت کاربران.
        شناسه‌ی چت را کاربر با فرستادن هر پیام به ربات می‌بیند.
      </p>

      <form className="panel" onSubmit={add}>
        <div className="form">
          <label>شناسه‌ی چت بله *<input required inputMode="numeric" placeholder="123456789" {...f('chat_id')} /></label>
          <label>نام<input placeholder="مثلاً آقای احمدی" {...f('name')} /></label>
          <label>نقش
            <select {...f('role')}>
              <option value="viewer">مشاهده</option>
              <option value="full">کامل</option>
              <option value="admin">ادمین</option>
            </select>
          </label>
          <label>مدت (روز؛ ۰ = نامحدود)<input inputMode="numeric" {...f('days')} /></label>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <button disabled={busy}>افزودن / به‌روزرسانی</button>
          {err && <span className="err">{err}</span>}
        </div>
      </form>

      <div className="panel tablewrap">
        {!list.length ? (
          <p className="empty">هنوز کاربری اضافه نشده.</p>
        ) : (
          <table>
            <thead>
              <tr><th>شناسه</th><th>نام</th><th>نقش</th><th>اعتبار</th><th></th></tr>
            </thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.chat_id} style={{ opacity: u.active && !u.expired ? 1 : 0.5 }}>
                  <td dir="ltr">{u.chat_id}</td>
                  <td>{u.name || '—'}</td>
                  <td>
                    <select value={u.role} disabled={busy} onChange={(e) => patch(u, { role: e.target.value })}>
                      {Object.entries(ROLE_FA).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                  </td>
                  <td>{!u.active ? 'غیرفعال' : u.expired ? 'منقضی' : `تا ${fdate(u.expires_at)}`}</td>
                  <td className="row">
                    <button type="button" className="ghost" disabled={busy} onClick={() => patch(u, { extendDays: 30 })}>+۳۰ روز</button>
                    <button type="button" className="ghost" disabled={busy} onClick={() => patch(u, { active: !u.active })}>{u.active ? 'توقف' : 'فعال'}</button>
                    <button type="button" className="ghost" disabled={busy} onClick={() => remove(u)}>حذف</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
