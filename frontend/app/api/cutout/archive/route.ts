import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Retired design-system drafts (designs/archive.json), read-only. The
 * Studio's library shows them next to the live systems so their pieces can
 * still be clipped into new screens.
 */
export const dynamic = 'force-dynamic';

const FILE = path.join(process.cwd(), 'designs', 'archive.json');

export async function GET() {
  try {
    return new Response(await readFile(FILE, 'utf8'), { headers: { 'content-type': 'application/json' } });
  } catch {
    return Response.json({ version: 1, screens: [] });
  }
}
