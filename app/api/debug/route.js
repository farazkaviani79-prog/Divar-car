// تست اتصال به دیوار. احراز هویت فقط با هدر (رمز هرگز در URL نیست):
//   x-admin-key: <ADMIN_PASSWORD>   یا   Authorization: Bearer <CRON_SECRET>
//   GET /api/debug?q=پژو 207        ← جستجو
//   GET /api/debug?token=waaY5WSX   ← یک آگهی (وضعیت بدنه/شاسی)
import { searchCars, getPost } from '@/lib/divar';
import { isAdmin } from '@/lib/db';
import { adminGuard } from '@/lib/adminGuard';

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
    conflict: p.conflict,
    fields: p.fields,
  };

export async function GET(req) {
  const denied = adminGuard(req, isAdmin);
  if (denied) return denied;
  const url = new URL(req.url);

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
