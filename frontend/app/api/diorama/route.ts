import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Diorama Studio books, one JSON file each in designs/diorama/, so they
 * survive a cleared browser and can be committed. Writes only in development.
 */
export const dynamic = 'force-dynamic';

const DIR = path.join(process.cwd(), 'designs', 'diorama');
const writable = process.env.NODE_ENV === 'development';
const safeId = (id: unknown) => typeof id === 'string' && /^[\w-]{3,64}$/.test(id);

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
  // Keep the newer copy if another tab got there first
  try {
    const current = JSON.parse(await readFile(file, 'utf8'));
    if ((current.updatedAt ?? 0) > (book.updatedAt ?? 0)) return Response.json({ error: 'A newer copy is on disk', updatedAt: current.updatedAt }, { status: 409 });
  } catch {}
  const tmp = `${file}.${process.pid}-${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(book, null, 1) + '\n');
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
