/**
 * Collects "tell me when it drops" emails. There's no database, so each
 * signup is forwarded as JSON ({ email, at }) to NOTIFY_WEBHOOK_URL: a
 * Google Apps Script, Zapier hook, or a newsletter tool's API.
 * Without one set, dev logs the email and production refuses it rather
 * than silently dropping it.
 */
export const dynamic = 'force-dynamic';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  // The hidden field only gets filled by bots; pretend it worked
  if (body?.company) return Response.json({ ok: true });
  if (email.length > 254 || !EMAIL.test(email)) return Response.json({ error: 'Invalid email' }, { status: 400 });

  const hook = process.env.NOTIFY_WEBHOOK_URL;
  if (!hook) {
    if (process.env.NODE_ENV === 'development') {
      console.log('[notify] signup (no NOTIFY_WEBHOOK_URL set):', email);
      return Response.json({ ok: true });
    }
    return Response.json({ error: 'Signups are not configured' }, { status: 503 });
  }

  const res = await fetch(hook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, at: new Date().toISOString() }),
  }).catch(() => null);
  if (!res?.ok) return Response.json({ error: 'Could not save' }, { status: 502 });
  return Response.json({ ok: true });
}
