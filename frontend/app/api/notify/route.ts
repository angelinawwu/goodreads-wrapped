import { appendRow, sheetsConfigured } from '@/lib/sheets';

/**
 * Collects "tell me when it drops" emails into a Google Sheet (see
 * lib/sheets.ts for the env vars). Without the sheet configured, dev logs
 * the email and production refuses it rather than silently dropping it.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  // The hidden field only gets filled by bots; pretend it worked
  if (body?.company) return Response.json({ ok: true });
  if (email.length > 254 || !EMAIL.test(email)) return Response.json({ error: 'Invalid email' }, { status: 400 });

  if (!sheetsConfigured()) {
    if (process.env.NODE_ENV === 'development') {
      console.log('[notify] signup (Google Sheet not configured):', email);
      return Response.json({ ok: true });
    }
    return Response.json({ error: 'Signups are not configured' }, { status: 503 });
  }

  try {
    await appendRow([email, new Date().toISOString()]);
  } catch (error) {
    console.error('[notify]', error);
    return Response.json({ error: 'Could not save' }, { status: 502 });
  }
  return Response.json({ ok: true });
}
