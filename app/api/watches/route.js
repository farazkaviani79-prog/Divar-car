import { db, isAdmin } from '@/lib/db';
import { toEnDigits } from '@/lib/persian';

export const dynamic = 'force-dynamic';

const num = (v) => {
  const n = Number(toEnDigits(v).replace(/[^\d]/g, ''));
  return v === '' || v == null || !n ? null : n;
};

const deny = () => Response.json({ error: 'رمز اشتباه است' }, { status: 401 });

export async function GET(req) {
  if (!isAdmin(req)) return deny();
  const { data, error } = await db().from('watches').select('*').order('id');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function POST(req) {
  if (!isAdmin(req)) return deny();
  const b = await req.json();
  if (!b.query?.trim()) return Response.json({ error: 'عبارت جستجو لازم است' }, { status: 400 });
  const row = {
    label: (b.label || b.query).trim(),
    query: b.query.trim(),
    city_id: '1',
    year_min: num(b.year_min),
    year_max: num(b.year_max),
    km_max: num(b.km_max),
    max_price: num(b.max_price),
    discount_pct: num(b.discount_pct) ?? 10,
  };
  const { data, error } = await db().from('watches').insert(row).select().single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data);
}

export async function PATCH(req) {
  if (!isAdmin(req)) return deny();
  const { id, active } = await req.json();
  const { error } = await db().from('watches').update({ active: !!active }).eq('id', id);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

export async function DELETE(req) {
  if (!isAdmin(req)) return deny();
  const id = new URL(req.url).searchParams.get('id');
  const { error } = await db().from('watches').delete().eq('id', id);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
