import { lookupAuthor } from '@/lib/wrapped/author';
import { COVER_SIZE, familyOf, paperGrain } from './make';

/**
 * The "Top author photo" cover slot: just the author's portrait, no frame, so it
 * sits over their name on its own. With no photo (none found, a tie, or the
 * image won't load) it's a cabinet card with their initial, illuminated, so a
 * screen designed round the photo still shows something in the Studio; the
 * story hides the slot then ({hasTopAuthorPhoto}).
 */

export const PORTRAIT_SLOT = 'topAuthor';

/** The slot's sample author (its name, and whether the sample says there's a photo) */
export type Sitter = { name: string; initial: string; photo: string | null };

/**
 * Where the photo comes from: the reader's own `{topAuthorPhoto}` (a story
 * playing for them, your own reader, or a URL typed into the sample). A
 * sample that never mentions a photo (no `{hasTopAuthorPhoto}`) is looked up
 * live, the way sample covers are; one that says 0 has none, to show the fallback.
 */
export async function portraitUrl(sitter: Sitter, sample: Record<string, string>): Promise<string | null> {
  if (sitter.photo) return sitter.photo;
  if ('hasTopAuthorPhoto' in sample || !sitter.name) return null;
  return (await lookupAuthor(sitter.name)).photo?.url ?? null;
}

const CARD = '#ece2cc';
const INK = '#2b2620';
const GILT = '#b4893a';
const NIGHT = '#33476b';

/** The photo on its own: cropped to the slot from the top, where the face is, its corners just softened */
function drawBare(img: HTMLImageElement): HTMLCanvasElement {
  const { w: W, h: H } = COVER_SIZE;
  const R = 3;
  const c = document.createElement('canvas');
  c.width = W * R;
  c.height = H * R;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(R, R);
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 4);
  ctx.clip();
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
  ctx.imageSmoothingQuality = 'high';
  // Warmed a little, to sit on paper (ignored where canvas filters aren't supported)
  ctx.filter = 'sepia(0.25) contrast(1.03) saturate(0.88)';
  ctx.drawImage(img, (W - iw) / 2, -Math.max(0, ih - H) * 0.15, iw, ih);
  ctx.filter = 'none';
  return c;
}

/** The photo on its own, else a card with the initial */
export async function drawPortrait(sitter: Sitter, img: HTMLImageElement | null): Promise<HTMLCanvasElement> {
  if (img) return drawBare(img);
  const { w: W, h: H } = COVER_SIZE;
  const R = 3;
  const display = familyOf('display'), cook = familyOf('cook');
  await Promise.all([document.fonts.load(`italic 500 20px ${display}`), document.fonts.load(`700 80px ${cook}`)]).catch(() => {});

  const c = document.createElement('canvas');
  c.width = W * R;
  c.height = H * R;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(R, R);

  // The card, with a pressed border
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 6);
  ctx.fillStyle = CARD;
  ctx.fill();
  ctx.strokeStyle = 'rgba(43,38,32,0.28)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(9, 9, W - 18, H - 18);

  // The oval
  const ox = W / 2, oy = 118, rx = 74, ry = 96;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();
  // The illuminated initial
  ctx.fillStyle = NIGHT;
  ctx.fillRect(ox - rx, oy - ry, rx * 2, ry * 2);
  ctx.font = `700 ${ry * 1.05}px ${cook}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f1dca0';
  ctx.fillText(sitter.initial || '?', ox, oy + ry * 0.06);
  ctx.restore();
  // The gilt rules round the oval
  ctx.strokeStyle = GILT;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.ellipse(ox, oy, rx + 5, ry + 5, 0, 0, Math.PI * 2);
  ctx.stroke();

  // The name on one line, shrunk a little to fit; a long one over two, split where the halves come out most even
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  const maxW = W - 40;
  const fits = (lines: string[], size: number) => {
    ctx.font = `italic 500 ${size}px ${display}`;
    return lines.every((l) => ctx.measureText(l).width <= maxW);
  };
  const words = sitter.name.split(/\s+/);
  let lines = [sitter.name];
  let size = 19;
  while (size > 14 && !fits(lines, size)) size--;
  if (!fits(lines, size) && words.length > 1) {
    let best = 1;
    for (let i = 1; i < words.length; i++) {
      const gap = (k: number) => Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length);
      if (gap(i) < gap(best)) best = i;
    }
    lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
    size = 17;
  }
  while (size > 9 && !fits(lines, size)) size--;
  ctx.font = `italic 500 ${size}px ${display}`;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H - 46 - (lines.length - 1 - i) * size * 1.15));
  ctx.fillStyle = GILT;
  ctx.fillRect(W / 2 - 18, H - 34, 36, 1);

  // Light across the card
  const sheen = ctx.createLinearGradient(0, 0, W, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.1)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  let h = 11;
  for (const ch of sitter.name) h = (h * 31 + ch.charCodeAt(0)) % 997;
  paperGrain(ctx, c.width, c.height, h || 11);
  return c;
}
