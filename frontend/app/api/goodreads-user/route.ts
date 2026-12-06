/**
 * Turns a Goodreads username into its numeric user ID. goodreads.com/<username>
 * redirects to /user/show/<id>-<name>; browsers can't read that cross-origin redirect,
 * so the home page asks here.
 */
export const runtime = 'nodejs';

const USERNAME = /^[\w.-]{2,64}$/;

export async function GET(req: Request) {
  const username = new URL(req.url).searchParams.get('username')?.trim() ?? '';
  if (!USERNAME.test(username)) return Response.json({ error: 'Invalid username' }, { status: 400 });

  try {
    const response = await fetch(`https://www.goodreads.com/${encodeURIComponent(username)}`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    const location = response.headers.get('location') ?? '';
    const userId = location.match(/\/user\/show\/(\d+)/)?.[1];
    if (userId) {
      return Response.json({ userId }, { headers: { 'Cache-Control': 'public, s-maxage=86400' } });
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  } catch {
    return Response.json({ error: 'Goodreads did not respond' }, { status: 502 });
  }
}
