import { findCover } from '@/lib/wrapped/enrich';
import { loadImage } from './assets';
import { coverBook, myReader, playingFor, sampleOf } from './data';
import { COVER_SIZE, drawCover, paperGrain } from './make';
import type { CoverSource, Project } from './model';
import { drawPortrait, PORTRAIT_SLOT, portraitUrl, type Sitter } from './portrait';

/**
 * Real covers for cover slots, so a screen looks the way a reader will see it.
 * The story gives each slot a cover URL ({top1Cover}, {hotTakeCover}) from
 * Open Library, the same lookup the app runs on a reader's library. A reader
 * the story is playing for (playAs), your own reader (mine.ts) or a URL typed
 * into the book's sample is used as is. The bundled sample readers come from
 * made-up libraries with no covers, so their books are looked up on Open
 * Library by title and author instead. With no cover found (or offline) the
 * slot keeps its drawn cloth cover.
 *
 * The top author slot is the author's portrait instead ({topAuthorPhoto}), on a
 * cabinet card (portrait.ts).
 */

/** A cover URL the reader set for a slot ('' when that reader has none), or null to look the sample book up. */
function ownCover(slot: string, project: Pick<Project, 'sample'>): string | null {
  const key = slot === PORTRAIT_SLOT ? 'topAuthorPhoto' : `${slot}Cover`;
  // A story playing for a reader has their covers, found by the same lookup, or none
  const reader = playingFor();
  if (reader) return reader[key] ?? '';
  const me = myReader();
  if (me) return me.values[key] ?? '';
  return project.sample?.[key] || null;
}

/** What a slot's cover depends on, for the piece cache */
export function coverKey(src: CoverSource, project: Pick<Project, 'sample'>) {
  const book = coverBook(src.slot, sampleOf(project));
  const own = `${src.slot}|${book.title}|${book.author}|${ownCover(src.slot, project) ?? '?'}`;
  if (src.slot !== PORTRAIT_SLOT) return own;
  // Whether the sample says there's no photo, and the initial drawn in its place
  const sample = sampleOf(project);
  return `${own}|${sample.hasTopAuthorPhoto ?? '?'}|${sample.topAuthorInitial ?? ''}`;
}

async function coverUrl(src: CoverSource, project: Pick<Project, 'sample'>): Promise<string | undefined> {
  const own = ownCover(src.slot, project);
  if (own) return own;
  const book = coverBook(src.slot, sampleOf(project));
  // Without a trailing "(Series, #2)" or "(reread 3)", which the search doesn't know
  const title = book.title.replace(/\s*\([^)]*\)\s*$/, '').trim();
  return title ? findCover(title, book.author) : undefined;
}

/** The author the portrait slot shows, from the sample (or the reader the story is playing for) */
function sitterOf(project: Pick<Project, 'sample'>): Sitter {
  const sample = sampleOf(project);
  const name = coverBook(PORTRAIT_SLOT, sample).title;
  return { name, initial: sample.topAuthorInitial || (name.normalize('NFD').match(/\p{L}/u)?.[0] ?? '').toUpperCase(), photo: ownCover(PORTRAIT_SLOT, project) };
}

async function authorPortrait(project: Pick<Project, 'sample'>): Promise<HTMLCanvasElement> {
  const sitter = sitterOf(project);
  let img: HTMLImageElement | null = null;
  try {
    const url = await portraitUrl(sitter, sampleOf(project));
    if (url) img = await loadImage(url);
    if (img && (img.naturalWidth < 20 || img.naturalHeight < 20)) img = null;
  } catch {
    // Offline, or the image wouldn't load (or wouldn't share itself with a canvas): the initial instead
    img = null;
  }
  return drawPortrait(sitter, img);
}

/** A slot's cover: the book's real one when it can be found, else a drawn one. */
export async function bookCover(src: CoverSource, project: Pick<Project, 'sample'>): Promise<HTMLCanvasElement> {
  if (src.slot === PORTRAIT_SLOT) return authorPortrait(project);
  try {
    const url = await coverUrl(src, project);
    if (url) {
      const img = await loadImage(url);
      // Open Library answers a missing cover with a blank pixel
      if (img.naturalWidth > 20 && img.naturalHeight > 20) return drawPhotoCover(img, url);
    }
  } catch {
    // Offline, or the image wouldn't load: fall through to a drawn cover
  }
  return drawCover(src, sampleOf(project));
}

/** A printed cover on the board: cropped to the slot's shape, with the spine's hinge and light across it like the drawn ones. */
function drawPhotoCover(img: HTMLImageElement, seed: string): HTMLCanvasElement {
  const { w: W, h: H } = COVER_SIZE;
  const R = 3;
  const c = document.createElement('canvas');
  c.width = W * R;
  c.height = H * R;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(R, R);
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, [2, 5, 5, 2]);
  ctx.save();
  ctx.clip();
  // Fills the slot, cropping whichever way the scan is longer
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih);
  ctx.restore();
  const spine = ctx.createLinearGradient(0, 0, 16, 0);
  spine.addColorStop(0, 'rgba(0,0,0,0.32)');
  spine.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = spine;
  ctx.fillRect(0, 0, 16, H);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(13, 0, 1, H);
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.06)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.1)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  let h = 7;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 997;
  paperGrain(ctx, c.width, c.height, h || 7);
  return c;
}
