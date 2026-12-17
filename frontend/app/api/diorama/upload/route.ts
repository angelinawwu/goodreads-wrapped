import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Images dropped into Diorama Studio, kept in public/diorama/uploads by content hash. Dev only. */
export const dynamic = 'force-dynamic';

const DIR = path.join(process.cwd(), 'public', 'diorama', 'uploads');
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

export async function POST(req: Request) {
  if (process.env.NODE_ENV !== 'development') return Response.json({ error: 'Uploads only work in dev' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return Response.json({ error: 'No file' }, { status: 400 });
  const ext = TYPES[file.type];
  if (!ext) return Response.json({ error: 'Only PNG, JPEG, WebP or GIF' }, { status: 415 });
  if (file.size > 200 * 1024 * 1024) return Response.json({ error: 'Too large' }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const name = `${createHash('sha1').update(bytes).digest('hex').slice(0, 16)}.${ext}`;
  await mkdir(DIR, { recursive: true });
  await writeFile(path.join(DIR, name), bytes);
  return Response.json({ src: `/diorama/uploads/${name}` });
}

/**
 * Fetches an image from another site for a paste, so a copied image URL
 * works even when that site doesn't allow the browser to read it. Dev only.
 */
export async function GET(req: Request) {
  if (process.env.NODE_ENV !== 'development') return Response.json({ error: 'Only in dev' }, { status: 403 });
  const raw = new URL(req.url).searchParams.get('url');
  let url: URL;
  try {
    url = new URL(raw ?? '');
  } catch {
    return Response.json({ error: 'Not a URL' }, { status: 400 });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return Response.json({ error: 'Only http(s)' }, { status: 400 });
  const r = await fetch(url, { headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (Diorama Studio image paste)' }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r?.ok) return Response.json({ error: 'Couldn’t fetch that image' }, { status: 502 });
  const type = (r.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!TYPES[type]) return Response.json({ error: 'That link isn’t a PNG, JPEG, WebP or GIF' }, { status: 415 });
  const bytes = await r.arrayBuffer();
  if (bytes.byteLength > 40 * 1024 * 1024) return Response.json({ error: 'Too large' }, { status: 413 });
  return new Response(bytes, { headers: { 'content-type': type } });
}
