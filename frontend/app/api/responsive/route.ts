import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The story's layout pins for phone shapes (components/diorama/responsive.ts), in
 * designs/responsive.json so they're committed with the book. /devices saves here;
 * writes only in development.
 */
export const dynamic = 'force-dynamic';

const FILE = path.join(process.cwd(), 'designs', 'responsive.json');
const writable = process.env.NODE_ENV === 'development';

export async function GET() {
  const body = await readFile(FILE, 'utf8').catch(() => null);
  return new Response(body ?? '{}', { headers: { 'content-type': 'application/json', 'x-writable': String(writable) } });
}

export async function PUT(req: Request) {
  if (!writable) return Response.json({ error: 'Saving to disk only works in dev' }, { status: 403 });
  const r = await req.json().catch(() => null);
  const pinsOk =
    r?.pins &&
    typeof r.pins === 'object' &&
    Object.entries(r.pins).every(([id, p]) => /^[\w-]{1,64}$/.test(id) && p && typeof p === 'object');
  if (r?.version !== 1 || typeof r.enabled !== 'boolean' || typeof r.maxCrop !== 'number' || !pinsOk)
    return Response.json({ error: 'Not a responsive layout' }, { status: 400 });
  const ids = (v: unknown): v is string[] => Array.isArray(v) && v.every((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id));
  if ((r.alone !== undefined && !ids(r.alone)) || (r.together !== undefined && !(Array.isArray(r.together) && r.together.every(ids))))
    return Response.json({ error: 'Not a responsive layout' }, { status: 400 });
  const { version, enabled, maxCrop, pins, alone, together } = r;
  await writeFile(FILE, `${JSON.stringify({ version, enabled, maxCrop, pins, alone, together }, null, 2)}\n`);
  return Response.json({ ok: true });
}
