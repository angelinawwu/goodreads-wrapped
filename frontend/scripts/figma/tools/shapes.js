// usage: node shapes.js [outDir] : writes the Cutout shape library as loader scripts (shapes-<n>.js) for loader.sh.
// Reads the basic shapes from components/cutout/shapes.ts and the rest from public/cutout/library.json, and
// groups them the way the Studio's shape picker does (frames split by their source sheet).
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');
const out = path.resolve(process.argv[2] || path.join(__dirname, '../out/shapes'));
fs.mkdirSync(out, { recursive: true });

const src = ts.transpileModule(fs.readFileSync(path.join(root, 'components/cutout/shapes.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', src)(mod, mod.exports, () => ({ stretchTo: (x) => x }));
const { SHAPES, CATEGORIES, CREDITS } = mod.exports;
const library = JSON.parse(fs.readFileSync(path.join(root, 'public/cutout/library.json'), 'utf8'));

// Longest side each category is drawn at (frames: height)
const SIZE = { basic: 160, fleuron: 220, centered: 260, side: 220, corner: 200, doily: 360, frames: 360 };
const NOTES = {
  basic: 'Drawn in code (components/cutout/shapes.ts), in a 100 × 100 box.',
  fleuron: CREDITS.split(' · ')[0],
  centered: CREDITS.split(' · ')[0],
  side: CREDITS.split(' · ')[0],
  corner: CREDITS.split(' · ')[0],
  doily: 'Traced from scans and photos with potrace. Lace and linen pieces carry sheer tones: `· sheer` vectors under the `· solid` thread, at partial fill opacity.',
  frames: `${CREDITS.split(' · ')[1]}. In the Studio these lengthen along their straight rules instead of scaling (see stretch.ts); here they scale.`,
};
const label = (id) => CATEGORIES.find((c) => c.id === id).label;

const cats = [];
const add = (title, note, shapes) => cats.push({ title, note, shapes });
add('Basic', NOTES.basic, SHAPES);
for (let set = 1; set <= 7; set++) add(`Frames · Set ${set}`, set === 1 ? NOTES.frames : '', library.filter((s) => s.cat === 'frames' && s.set === set));
for (const c of ['fleuron', 'centered', 'side', 'corner', 'doily']) add(label(c), NOTES[c], library.filter((s) => s.cat === c));
const total = cats.reduce((n, c) => n + c.shapes.length, 0);
if (total !== SHAPES.length + library.length) throw new Error(`grouped ${total} of ${SHAPES.length + library.length} shapes`);

const r1 = (n) => Math.round(n * 10) / 10;
function item(cat, s, catLabel) {
  const k = cat === 'frames' ? SIZE.frames / s.vh : (SIZE[cat] ?? 220) / Math.max(s.vw, s.vh);
  const w = r1(s.vw * k);
  const h = r1(s.vh * k);
  const rule = s.evenodd ? ' fill-rule="evenodd"' : '';
  const tones = s.tones ?? [];
  const paths = [...tones.map((t) => t.d), s.d].map((d) => `<path${rule} d="${d}" fill="#000"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${s.ox ?? 0} ${s.oy ?? 0} ${s.vw} ${s.vh}">${paths}</svg>`;
  const stretch = s.stretch ? ` Stretch bands (viewBox units): ${JSON.stringify(s.stretch)}.` : '';
  return {
    name: `${catLabel}/${s.label}`,
    label: s.label,
    desc: `Cutout Studio shape \`${s.id}\`. viewBox ${s.ox ?? 0} ${s.oy ?? 0} ${r1(s.vw)} ${r1(s.vh)}${s.evenodd ? ', even-odd fill' : ''}.${stretch}`,
    w,
    h,
    svg,
    tones: tones.map((t) => t.opacity),
  };
}

// Pack items into loaders of at most ~LIMIT bytes, keeping category order
// Each loader carries its data raw-deflated and base64'd, inflated in Figma by fflate's UMD build; the
// upload endpoint turns away loader SVGs much over 200 KB, so a loader holds about 85 KB of compressed data.
const zlib = require('zlib');
const LIMIT = 85_000;
const fflate = fs.readFileSync(path.join(root, 'node_modules/fflate/umd/index.js'), 'utf8');
const rt = fs.readFileSync(path.join(__dirname, 'shapes-rt.js'), 'utf8');
const order = cats.map((c) => c.title);
const loaders = [];
let cur = [];
let size = 0;
const flush = () => {
  if (cur.length) loaders.push(cur);
  cur = [];
  size = 0;
};
for (const c of cats) {
  const cat = c.shapes[0].cat;
  const catLabel = c.title.startsWith('Frames') ? `Frames/Set ${c.title.slice(-1)}` : c.title;
  for (const s of c.shapes) {
    const it = item(cat, s, catLabel);
    const n = zlib.deflateRawSync(JSON.stringify(it), { level: 9 }).length;
    if (size + n > LIMIT) flush();
    let last = cur[cur.length - 1];
    if (!last || last.title !== c.title) cur.push((last = { title: c.title, note: c.note, items: [] }));
    last.items.push(it);
    size += n;
  }
}
flush();
fs.readdirSync(out).filter((f) => /^shapes-\d+\.js/.test(f)).forEach((f) => fs.unlinkSync(path.join(out, f)));
loaders.forEach((cs, i) => {
  const W = { x: 37000, y: 9500, order, cats: cs };
  const D = zlib.deflateRawSync(JSON.stringify(W), { level: 9 }).toString('base64');
  const unpack = `const module={exports:{}};const exports=module.exports;${fflate}\nconst _b=module.exports.inflateSync(figma.base64Decode('${D}'));let _s='';for(let i=0;i<_b.length;i+=8192)_s+=String.fromCharCode.apply(null,_b.subarray(i,i+8192));const W=JSON.parse(decodeURIComponent(escape(_s)));`;
  fs.writeFileSync(path.join(out, `shapes-${i}.js`), `${unpack}\n${rt}`);
});
console.log(`${total} shapes in ${loaders.length} loaders →`, out);
console.log(loaders.map((cs, i) => `${i}: ${cs.map((c) => `${c.title}(${c.items.length})`).join(', ')}`).join('\n'));
