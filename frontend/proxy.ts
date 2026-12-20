import { NextResponse, type NextRequest } from 'next/server';

/**
 * The deployed site is the reader's side only: the upload page (/), the story
 * (/wrapped) and what they call. Everything else (Diorama Studio, Cutout
 * Studio, experiments, the design APIs, and any route added later) is a 404
 * outside development.
 *
 * This is an allowlist, so a new route stays private until it's added here.
 * Files in public/ (fonts, /cutout/library.json, the OG image), Next's own
 * assets and Vercel Analytics never reach this check: the home page needs them.
 */
const PUBLIC = new Set(['/', '/make', '/wrapped', '/api/goodreads-user', '/to-goodreads', '/robots.txt', '/sitemap.xml']);

export function proxy(req: NextRequest) {
  if (process.env.NODE_ENV === 'development' || PUBLIC.has(req.nextUrl.pathname)) return NextResponse.next();
  return NextResponse.rewrite(new URL('/_not-found', req.url), { status: 404 });
}

export const config = {
  // Every path except Next's assets, Vercel's scripts and files with an extension
  matcher: ['/((?!_next/|_vercel/|.*\\.[\\w]+$).*)'],
};
