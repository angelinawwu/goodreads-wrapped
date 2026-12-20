import { writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Dev-only: saves the PNG that /og draws as public/og-image.png. */
export const dynamic = 'force-dynamic';

const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;

export async function POST(req: Request) {
  if (process.env.NODE_ENV !== 'development') return new Response('Not found', { status: 404 });
  const m = PNG.exec(await req.text());
  if (!m) return new Response('Expected a PNG data URL', { status: 400 });
  await writeFile(path.join(process.cwd(), 'public', 'og-image.png'), Buffer.from(m[1], 'base64'));
  return new Response('Saved');
}
