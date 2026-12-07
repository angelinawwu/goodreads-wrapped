import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { homeJson, storyJson } from '@/lib/home-design.mjs';

/**
 * Persists Cutout Studio documents into the repo (designs/cutout-studio.json)
 * so they survive cleared browsers and can be committed. Writes only happen
 * in development: a deployed build has no repo to write to.
 *
 * Every save names the file it was based on (`base`, the file's savedAt when
 * the Studio last read or wrote it). If the file has changed since — a git
 * pull, a merge, another tab — the save is refused with 409 instead of
 * quietly overwriting it, and the Studio asks which copy to keep.
 */
export const dynamic = 'force-dynamic';

const FILE = path.join(process.cwd(), 'designs', 'cutout-studio.json');
// The home page's template, edited as the "Home" screen (id "home") and mirrored out on save
const HOME = path.join(process.cwd(), 'designs', 'home.json');
const LIBRARY = path.join(process.cwd(), 'public', 'cutout', 'library.json');
// The Wrapped story's screens (the 2026 take), mirrored out on save like Home
const STORY = path.join(process.cwd(), 'designs', 'story-2026.json');
const writable = process.env.NODE_ENV === 'development';

/** The savedAt of the file as it sits on disk, or 0 when there's no file yet. */
async function diskSavedAt() {
  try {
    return Number(JSON.parse(await readFile(FILE, 'utf8')).savedAt) || 0;
  } catch {
    return 0;
  }
}

export async function GET() {
  try {
    const doc = JSON.parse(await readFile(FILE, 'utf8'));
    const base = Number(doc.savedAt) || 0;
    if (!doc.screens.some((s: { id: string }) => s.id === 'home')) {
      // Library shapes are only carried for the site; the Studio loads the whole library itself
      const { customShapes = [], ...home } = JSON.parse(await readFile(HOME, 'utf8'));
      delete home.libraryShapes;
      doc.screens.push(home);
      const known = new Set((doc.customShapes ?? []).map((c: { id: string }) => c.id));
      doc.customShapes = [...(doc.customShapes ?? []), ...customShapes.filter((c: { id: string }) => !known.has(c.id))];
      doc.active = 'home';
    }
    const text = JSON.stringify(doc);
    return new Response(text, { headers: { 'content-type': 'application/json', 'x-writable': String(writable), 'x-base': String(base) } });
  } catch {
    return Response.json(null, { status: 404, headers: { 'x-writable': String(writable), 'x-base': '0' } });
  }
}

async function save(req: Request) {
  if (!writable) return Response.json({ error: 'Saving to disk only works in dev' }, { status: 403 });
  const doc = await req.json().catch(() => null);
  if (!doc || doc.version !== 1 || !Array.isArray(doc.screens)) {
    return Response.json({ error: 'Not a Cutout Studio document' }, { status: 400 });
  }
  const { base, force, ...body } = doc as { base?: number; force?: boolean } & Record<string, unknown>;
  const current = await diskSavedAt();
  // A save that doesn't say what it was based on comes from an older Studio tab: refuse it too
  if (!force && base !== current) {
    return Response.json({ error: 'The designs file changed since this tab loaded it', savedAt: current }, { status: 409 });
  }
  await mkdir(path.dirname(FILE), { recursive: true });
  // Write then rename, so a crash mid-save never leaves a half-written file.
  // Each save gets its own temp file, so two overlapping saves (a beacon racing a PUT) can't clobber each other's.
  const tmp = `${FILE}.${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmp, JSON.stringify(body, null, 2) + '\n');
  await rename(tmp, FILE);
  const home = (body.screens as { id: string; sheets?: unknown[] }[]).find((s) => s.id === 'home');
  // Carry the shapes Home and the story cut (imported SVGs and library frames) so the site can draw them without the whole library
  const library = JSON.parse(await readFile(LIBRARY, 'utf8').catch(() => '[]'));
  if (home) await writeFile(HOME, homeJson(home, (body.customShapes as { id: string }[]) ?? [], library));
  const story = storyJson(body, library);
  if (story) await writeFile(STORY, story);
  return Response.json({ ok: true, savedAt: body.savedAt, file: path.relative(process.cwd(), FILE) });
}

export const PUT = save;
/** sendBeacon can only POST; used to flush the last edit when the tab closes. */
export const POST = save;
