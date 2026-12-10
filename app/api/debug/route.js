// تست اتصال به دیوار:  /api/debug?key=رمز_ادمین&q=پژو 207
import { searchCars, getPost } from '@/lib/divar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req) {
  const url = new URL(req.url);
  if (!process.env.ADMIN_PASSWORD || url.searchParams.get('key') !== process.env.ADMIN_PASSWORD)
    return Response.json({ error: 'unauthorized' }, { status: 401 });

  const q = url.searchParams.get('q') || 'پژو 207';
  try {
    const { posts, raw } = await searchCars(q);
    const first = posts[0] ? await getPost(posts[0].token) : null;
    return Response.json({
      query: q,
      postsFound: posts.length,
      samplePosts: posts.slice(0, 5),
      firstPostParsed: first && { price: first.price, year: first.year, km: first.km, fields: first.fields },
      rawTopLevelKeys: Object.keys(raw || {}),
    });
  } catch (e) {
    return Response.json({ error: String(e.message || e) }, { status: 502 });
  }
}
