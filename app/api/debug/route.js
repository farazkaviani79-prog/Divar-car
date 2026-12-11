// تست اتصال به دیوار:
//   /api/debug?key=رمز_ادمین&q=پژو 207       ← جستجو
//   /api/debug?key=رمز_ادمین&token=waaY5WSX  ← یک آگهی (وضعیت بدنه/شاسی)
import { searchCars, getPost } from '@/lib/divar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const view = (p) =>
  p && {
    price: p.price,
    year: p.year,
    km: p.km,
    condition: p.condition,
    bodyNote: p.bodyNote,
    chassisNote: p.chassisNote,
    declared: p.declared,
    fields: p.fields,
  };

export async function GET(req) {
  const url = new URL(req.url);
  if (!process.env.ADMIN_PASSWORD || url.searchParams.get('key') !== process.env.ADMIN_PASSWORD)
    return Response.json({ error: 'unauthorized' }, { status: 401 });

  try {
    const token = url.searchParams.get('token');
    if (token) return Response.json({ token, parsed: view(await getPost(token)) });

    const q = url.searchParams.get('q') || 'پژو 207';
    const { posts, raw } = await searchCars(q);
    const first = posts[0] ? await getPost(posts[0].token) : null;
    return Response.json({
      query: q,
      postsFound: posts.length,
      samplePosts: posts.slice(0, 5),
      firstPostParsed: view(first),
      rawTopLevelKeys: Object.keys(raw || {}),
    });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
