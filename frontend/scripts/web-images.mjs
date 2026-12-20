#!/usr/bin/env node
/**
 * Makes the web copies of the Diorama books' images: each picture and mask
 * the published books use, shrunk to the most the renderer will ever draw of
 * it (textures are capped at MAX_EDGE, see assets.ts) and saved as WebP in
 * public/diorama/web/. The story and home page load these (loadImage swaps
 * them in through components/diorama/webImages.json); the Studio keeps the
 * originals, since cutting needs every pixel.
 *
 * Nothing is lost on screen: an asset drawn whole needs MAX_EDGE on its long
 * side, a cutout needs as much of its image as keeps the cut itself at
 * MAX_EDGE. Run after changing a book's pictures: `npm run images`.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BOOKS = ['designs/diorama/p_9u4o5t4fpq.json', 'designs/diorama/p_home.json'];
const PLATES = 'public/diorama/plates/plates.json';
const OUT = 'public/diorama/web';
const MAP = 'components/diorama/webImages.json';
const MAX_EDGE = 2048;

const plates = fs.existsSync(path.join(ROOT, PLATES)) ? JSON.parse(fs.readFileSync(path.join(ROOT, PLATES), 'utf8')) : [];
const plateList = Array.isArray(plates) ? plates : plates.plates ?? [];
const need = new Map(); // src -> { long side wanted, mask }
const want = (src, long, mask = false) => {
  if (!src || !src.startsWith('/diorama/')) return;
  const cur = need.get(src);
  need.set(src, { long: Math.max(cur?.long ?? 0, Math.ceil(long)), mask });
};

for (const file of BOOKS) {
  const p = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const assets = new Map([...plateList, ...p.assets].map((a) => [a.id, a]));
  const used = JSON.stringify(p);
  for (const a of p.assets) if (used.includes(`"${a.id}"`)) want(a.src, Math.min(Math.max(a.w, a.h), MAX_EDGE));
  for (const l of p.layers ?? []) {
    if (l.source?.kind !== 'asset') continue;
    const a = assets.get(l.source.id);
    if (a) want(a.src, Math.min(Math.max(a.w, a.h), MAX_EDGE));
  }
  for (const c of p.cutouts) {
    const a = assets.get(c.assetId);
    if (!a) continue;
    const cut = Math.max(c.bbox.w, c.bbox.h);
    want(a.src, Math.max(a.w, a.h) * Math.min(1, MAX_EDGE / cut));
    want(c.mask, Math.min(cut, MAX_EDGE), true);
  }
}

fs.mkdirSync(path.join(ROOT, OUT), { recursive: true });
const map = {};
let before = 0, after = 0;
for (const [src, { long, mask }] of [...need].sort()) {
  const from = path.join(ROOT, 'public', src);
  if (!fs.existsSync(from)) continue;
  const name = src.replace(/^\/diorama\//, '').replace(/[/]/g, '_').replace(/\.\w+$/, '') + '.webp';
  const to = path.join(ROOT, OUT, name);
  const img = sharp(from, { limitInputPixels: false });
  const meta = await img.metadata();
  const big = Math.max(meta.width, meta.height);
  if (!fs.existsSync(to) || fs.statSync(to).mtimeMs < fs.statSync(from).mtimeMs) {
    let s = img.rotate();
    if (big > long) s = s.resize({ width: meta.width >= meta.height ? long : undefined, height: meta.height > meta.width ? long : undefined });
    await s.webp(mask ? { lossless: true } : { quality: 86, alphaQuality: 100, effort: 5 }).toFile(to);
  }
  const a = fs.statSync(from).size, b = fs.statSync(to).size;
  // Keep the original where the copy saves nothing worth it
  if (b > a * 0.9) {
    fs.rmSync(to);
    continue;
  }
  before += a;
  after += b;
  map[src] = `/diorama/web/${name}`;
}
for (const f of fs.readdirSync(path.join(ROOT, OUT))) if (!Object.values(map).includes(`/diorama/web/${f}`)) fs.rmSync(path.join(ROOT, OUT, f));
fs.writeFileSync(path.join(ROOT, MAP), JSON.stringify(map, null, 1) + '\n');
console.log(`${Object.keys(map).length} images: ${(before / 1e6).toFixed(0)} MB → ${(after / 1e6).toFixed(1)} MB`);
