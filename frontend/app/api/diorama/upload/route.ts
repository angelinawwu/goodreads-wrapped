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
  if (file.size > 40 * 1024 * 1024) return Response.json({ error: 'Too large' }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const name = `${createHash('sha1').update(bytes).digest('hex').slice(0, 16)}.${ext}`;
  await mkdir(DIR, { recursive: true });
  await writeFile(path.join(DIR, name), bytes);
  return Response.json({ src: `/diorama/uploads/${name}` });
}
