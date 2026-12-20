import { createHash } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Diorama Studio books, one JSON file each in designs/diorama/, so they
 * survive a cleared browser and can be committed. Writes only in development.
 */
export const dynamic = 'force-dynamic';

const DIR = path.join(process.cwd(), 'designs', 'diorama');
const writable = process.env.NODE_ENV === 'development';
const safeId = (id: unknown) => typeof id === 'string' && /^[\w-]{3,64}$/.test(id);

const UPLOADS = path.join(process.cwd(), 'public', 'diorama', 'uploads');
const DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/;
const EXT: Record<string, string> = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif' };

/**
 * Moves inline images (cut masks are made as data URLs) into
 * public/diorama/uploads by content hash, like a dropped image, so a
 * book's JSON stays small enough to commit and push.
 */
async function externalizeImages(value: unknown): Promise<unknown> {
  if (typeof value === 'string') {
    const m = DATA_URL.exec(value);
    if (!m) return value;
    const bytes = Buffer.from(m[2], 'base64');
    const name = `${createHash('sha1').update(bytes).digest('hex').slice(0, 16)}.${EXT[m[1]]}`;
    const file = path.join(UPLOADS, name);
    await access(file).catch(async () => {
      await mkdir(UPLOADS, { recursive: true });
      await writeFile(file, bytes);
    });
    return `/diorama/uploads/${name}`;
  }
  if (Array.isArray(value)) return Promise.all(value.map(externalizeImages));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = await externalizeImages(v);
    return out;
  }
  return value;
}

export async function GET() {
  const headers = { 'x-writable': String(writable) };
  try {
    const files = (await readdir(DIR)).filter((f) => f.endsWith('.json'));
    const books = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(DIR, f), 'utf8'))));
    return Response.json({ books }, { headers });
  } catch {
    return Response.json({ books: [] }, { headers });
  }
}

export async function PUT(req: Request) {
  if (!writable) return Response.json({ error: 'Saving to disk only works in dev' }, { status: 403 });
  const book = await req.json().catch(() => null);
  if (!book || book.version !== 1 || !safeId(book.id) || !Array.isArray(book.layers)) {
    return Response.json({ error: 'Not a Diorama Studio book' }, { status: 400 });
  }
  await mkdir(DIR, { recursive: true });
  const file = path.join(DIR, `${book.id}.json`);
  // Keep the newer copy if another tab got there first. `base` is the copy the
  // tab last read or wrote: if the file has changed since (another tab, a
  // script, a git checkout), saving would quietly undo that change
  const base = Number(new URL(req.url).searchParams.get('base') ?? NaN);
  try {
    const current = JSON.parse(await readFile(file, 'utf8'));
    const onDisk = current.updatedAt ?? 0;
    if (onDisk > (book.updatedAt ?? 0)) return Response.json({ error: 'A newer copy is on disk', updatedAt: onDisk, conflict: true }, { status: 409 });
    if (Number.isFinite(base) && onDisk > base) return Response.json({ error: 'The book changed on disk since this tab loaded it', updatedAt: onDisk, conflict: true }, { status: 409 });
  } catch {}
  const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(await externalizeImages(book), null, 1) + '\n');
  await rename(tmp, file);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  if (!writable) return Response.json({ error: 'Saving to disk only works in dev' }, { status: 403 });
  const id = new URL(req.url).searchParams.get('id');
  if (!safeId(id)) return Response.json({ error: 'Bad id' }, { status: 400 });
  await unlink(path.join(DIR, `${id}.json`)).catch(() => {});
  return Response.json({ ok: true });
}
