import { NextResponse, type NextRequest } from 'next/server';

/**
 * Until Wrapped 2026 launches, the deployed site is only the "still being
 * written" home page. The tools and the old flow stay reachable in dev.
 * Public assets like /cutout/library.json are untouched: the home page needs them.
 */
export function proxy(req: NextRequest) {
  if (process.env.NODE_ENV === 'development') return NextResponse.next();
  return NextResponse.rewrite(new URL('/_not-found', req.url), { status: 404 });
}

export const config = {
  matcher: ['/cutout', '/cutout/play', '/concepts/:path*', '/studio', '/make', '/wrapped', '/api/cutout', '/api/cutout/archive'],
};
