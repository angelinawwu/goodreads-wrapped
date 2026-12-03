/**
 * Paper stocks, generated once on a canvas as seamless grayscale tiles.
 * Each stock builds a height map, then lights it from the top left so the
 * grain reads as relief rather than noise. Mid-gray (128) is neutral: the
 * tile is soft-light blended over the sheet color.
 */
export type TextureId = 'smooth' | 'fine' | 'coarse' | 'laid' | 'linen' | 'fiber' | 'parchment' | 'felt';

export const TEXTURES: { id: TextureId; label: string; hint: string }[] = [
  { id: 'smooth', label: 'Smooth', hint: 'Coated, almost no tooth' },
  { id: 'fine', label: 'Fine grain', hint: 'Uncoated text stock' },
  { id: 'coarse', label: 'Cold press', hint: 'Heavy watercolor tooth' },
  { id: 'laid', label: 'Laid', hint: 'Ribbed with chain lines' },
  { id: 'linen', label: 'Linen', hint: 'Woven bookcloth' },
  { id: 'fiber', label: 'Fibrous', hint: 'Handmade, flecked' },
  { id: 'felt', label: 'Felt', hint: 'Soft, mottled pulp' },
  { id: 'parchment', label: 'Parchment', hint: 'Cloudy, pairs with low opacity' },
];

const SIZE = 256;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise on a lattice that wraps every `cells`, so the tile is seamless. */
function valueNoise(cells: number, rand: () => number) {
  const grid = Array.from({ length: cells * cells }, rand);
  const at = (x: number, y: number) => grid[((y + cells) % cells) * cells + ((x + cells) % cells)];
  const s = (t: number) => t * t * (3 - 2 * t);
  return (px: number, py: number) => {
    const fx = (px / SIZE) * cells;
    const fy = (py / SIZE) * cells;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = s(fx - x0);
    const ty = s(fy - y0);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
}

function fbm(octaves: [cells: number, weight: number][], rand: () => number) {
  const layers = octaves.map(([c, w]) => [valueNoise(c, rand), w] as const);
  return (x: number, y: number) => layers.reduce((sum, [n, w]) => sum + (n(x, y) - 0.5) * w, 0);
}

type Recipe = { height: (x: number, y: number, rand: () => number) => number; relief: number; tone: number; speck?: number; fibers?: number };

function recipes(rand: () => number): Record<TextureId, Recipe> {
  const soft = fbm([[4, 1], [8, 0.6]], rand);
  const tooth = fbm([[64, 1], [32, 0.8], [16, 0.5], [128, 0.5]], rand);
  const mottle = fbm([[4, 1], [8, 0.7], [16, 0.35]], rand);
  const pulp = fbm([[16, 1], [32, 0.6], [64, 0.3]], rand);
  const thread = valueNoise(64, rand);
  return {
    smooth: { height: (x, y) => soft(x, y) * 0.3, relief: 0, tone: 18, speck: 4 },
    fine: { height: (x, y) => tooth(x, y) * 0.35, relief: 90, tone: 10, speck: 16 },
    coarse: { height: (x, y) => tooth(x, y) + pulp(x, y) * 0.6, relief: 150, tone: 22, speck: 8 },
    laid: {
      // Tight horizontal laid lines, plus a vertical chain line every 64px
      height: (x, y) => Math.sin((y / SIZE) * Math.PI * 2 * 48) * 0.22 + Math.exp(-((((x % 64) - 32) / 1.6) ** 2)) * 0.3 + tooth(x, y) * 0.25,
      relief: 110,
      tone: 14,
      speck: 8,
    },
    linen: {
      height: (x, y) => {
        const warp = Math.sin((x / SIZE) * Math.PI * 2 * 64) * (0.5 + thread(x * 0.1, y) * 0.6);
        const weft = Math.sin((y / SIZE) * Math.PI * 2 * 64) * (0.5 + thread(x, y * 0.1) * 0.6);
        return (warp + weft) * 0.22 + tooth(x, y) * 0.15;
      },
      relief: 120,
      tone: 16,
      speck: 6,
    },
    fiber: { height: (x, y) => pulp(x, y) * 0.5 + tooth(x, y) * 0.3, relief: 100, tone: 18, speck: 10, fibers: 110 },
    felt: { height: (x, y) => pulp(x, y) * 0.9 + mottle(x, y) * 0.4, relief: 60, tone: 34, speck: 6, fibers: 40 },
    parchment: { height: (x, y) => mottle(x, y) * 1.3 + tooth(x, y) * 0.12, relief: 30, tone: 60, speck: 5 },
  };
}

const cache = new Map<TextureId, string>();

export function textureUrl(id: TextureId): string {
  const hit = cache.get(id);
  if (hit) return hit;
  const rand = rng(id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const recipe = recipes(rand)[id];

  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = recipe.height(x, y, rand);
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      // Light from the top left: the slope facing it brightens
      const slope = at(x - 1, y - 1) - at(x + 1, y + 1);
      const speck = recipe.speck ? (rand() - 0.5) * recipe.speck : 0;
      const v = 128 + slope * recipe.relief + at(x, y) * recipe.tone + speck;
      const i = (y * SIZE + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  if (recipe.fibers) {
    // Short curling fibers, drawn at wrapped offsets so they cross tile edges cleanly
    ctx.lineCap = 'round';
    for (let i = 0; i < recipe.fibers; i++) {
      const x = rand() * SIZE;
      const y = rand() * SIZE;
      const a = rand() * Math.PI * 2;
      const len = 6 + rand() * 22;
      const light = rand() > 0.45;
      ctx.strokeStyle = light ? `rgba(255,255,255,${0.12 + rand() * 0.2})` : `rgba(0,0,0,${0.08 + rand() * 0.14})`;
      ctx.lineWidth = 0.6 + rand() * 0.8;
      const bend = (rand() - 0.5) * len;
      for (const ox of [-SIZE, 0, SIZE]) {
        for (const oy of [-SIZE, 0, SIZE]) {
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy);
          ctx.quadraticCurveTo(
            x + ox + Math.cos(a) * len * 0.5 - Math.sin(a) * bend,
            y + oy + Math.sin(a) * len * 0.5 + Math.cos(a) * bend,
            x + ox + Math.cos(a) * len,
            y + oy + Math.sin(a) * len,
          );
          ctx.stroke();
        }
      }
    }
  }

  const url = canvas.toDataURL('image/png');
  cache.set(id, url);
  return url;
}

export const TEXTURE_TILE = SIZE;
