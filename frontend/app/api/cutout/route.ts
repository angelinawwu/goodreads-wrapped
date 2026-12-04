import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { homeJson } from '@/lib/home-design.mjs';

/**
 * Persists Cutout Studio documents into the repo (designs/cutout-studio.json)
 * so they survive cleared browsers and can be committed. Writes only happen
 * in development: a deployed build has no repo to write to.
 */
export const dynamic = 'force-dynamic';

const FILE = path.join(process.cwd(), 'designs', 'cutout-studio.json');
// The home page's template, edited as the "Home" screen (id "home") and mirrored out on save
const HOME = path.join(process.cwd(), 'designs', 'home.json');
const LIBRARY = path.join(process.cwd(), 'public', 'cutout', 'library.json');
const writable = process.env.NODE_ENV === 'development';

export async function GET() {
  try {
    const doc = JSON.parse(await readFile(FILE, 'utf8'));
    if (!doc.screens.some((s: { id: string }) => s.id === 'home')) {
      // Library shapes are only carried for the site; the Studio loads the whole library itself
      const { customShapes = [], ...home } = JSON.parse(await readFile(HOME, 'utf8'));
      delete home.libraryShapes;
      doc.screens.push(home);
      const known = new Set((doc.customShapes ?? []).map((c: { id: string }) => c.id));
      doc.customShapes = [...(doc.customShapes ?? []), ...customShapes.filter((c: { id: string }) => !known.has(c.id))];
      doc.active = 'home';
      // Newer than the browser's copy, so the Home screen shows up on open
      doc.savedAt = Date.now();
    }
    const text = JSON.stringify(doc);
    return new Response(text, { headers: { 'content-type': 'application/json', 'x-writable': String(writable) } });
  } catch {
    return Response.json(null, { status: 404, headers: { 'x-writable': String(writable) } });
  }
}

async function save(req: Request) {
  if (!writable) return Response.json({ error: 'Saving to disk only works in dev' }, { status: 403 });
  const doc = await req.json().catch(() => null);
  if (!doc || doc.version !== 1 || !Array.isArray(doc.screens)) {
    return Response.json({ error: 'Not a Cutout Studio document' }, { status: 400 });
  }
  await mkdir(path.dirname(FILE), { recursive: true });
  // Write then rename, so a crash mid-save never leaves a half-written file.
  // Each save gets its own temp file, so two overlapping saves (a beacon racing a PUT) can't clobber each other's.
  const tmp = `${FILE}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmp, JSON.stringify(doc, null, 2) + '\n');
  await rename(tmp, FILE);
  const home = doc.screens.find((s: { id: string }) => s.id === 'home');
  if (home) {
    // Carry the shapes Home cuts (imported SVGs and library frames) so the site can draw them without the whole library
    const library = JSON.parse(await readFile(LIBRARY, 'utf8').catch(() => '[]'));
    await writeFile(HOME, homeJson(home, doc.customShapes ?? [], library));
  }
  return Response.json({ ok: true, savedAt: doc.savedAt, file: path.relative(process.cwd(), FILE) });
}

export const PUT = save;
/** sendBeacon can only POST; used to flush the last edit when the tab closes. */
export const POST = save;
