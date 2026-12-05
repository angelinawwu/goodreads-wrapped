// Builds the design-system data the Figma scripts use: variable names, ink aliases and per-tone tints.
const fs = require('fs');
const P = require('./palette.js');
const hexes = {};
for (const [fam, steps] of Object.entries(P.families)) for (const [k, h] of Object.entries(steps)) hexes[h] ??= `paper/${fam}/${k}`;
for (const [n, h] of Object.entries(P.named)) hexes[h] ??= `paper/${n}`;
const used = { paper: {}, ink: {} };
for (const f of process.argv.slice(2)) for (const x of JSON.parse(fs.readFileSync(f, 'utf8')).screens) {
  used.paper[x.background] = (used.paper[x.background] || 0) + 1;
  for (const s of x.sheets) { used.paper[s.color] = (used.paper[s.color] || 0) + 1; for (const m of s.marks) if (m.mode !== 'cut' && m.ink) used.ink[m.ink] = (used.ink[m.ink] || 0) + 1; }
}
for (const h of [...Object.keys(used.paper), ...Object.keys(used.ink)]) if (!hexes[h]) { console.error('unnamed', h); hexes[h] = `paper/More/${h.slice(1)}`; }
const inks = Object.keys(used.ink).sort((a, b) => used.ink[b] - used.ink[a]).map((h) => ({ hex: h, name: 'ink/' + hexes[h].replace(/^paper\//, '').replace(/\//g, ' ') }));
// tints, as tint.ts computes them
const parse = (c) => [0, 2, 4].map((i) => parseInt(c.slice(1 + i, 3 + i), 16) / 255);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const SUN = [1, 0.95, 0.85], DUSK = [0.22, 0.17, 0.3];
function tints(h) {
  const c = parse(h), l = lum(c);
  let shade = mix(c.map((v) => v * v), DUSK, 0.3);
  if (lum(shade) > 0.42) shade = shade.map((v) => Math.min(1, v * (0.42 / lum(shade))));
  return { shade, light: mix(c.map(Math.sqrt), SUN, l < 0.25 ? 0.35 : 0.55), core: mix(c.map((v) => Math.pow(v, 0.65)), SUN, 0.38) };
}
const TONES = { Dark: [0, 0.2], Mid: [0.2, 0.5], Light: [0.5, 2] };
const tone = (h) => Object.entries(TONES).find(([, [a, b]]) => lum(parse(h)) >= a && lum(parse(h)) < b)[0];
const acc = {};
for (const [h, n] of Object.entries(used.paper)) {
  const t = tone(h), ti = tints(h);
  const a = (acc[t] ??= { n: 0, shade: [0, 0, 0], light: [0, 0, 0], core: [0, 0, 0] });
  a.n += n; for (const k of ['shade', 'light', 'core']) a[k] = a[k].map((v, i) => v + ti[k][i] * n);
}
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const toneTints = Object.fromEntries(Object.entries(acc).map(([t, a]) => [t, Object.fromEntries(['shade', 'light', 'core'].map((k) => [k, a[k].map((v) => r4(v / a.n))]))]));
const out = { vars: Object.entries(hexes).map(([hex, name]) => ({ hex, name })), inks, tones: TONES, toneTints };
fs.mkdirSync(__dirname + '/../sys', { recursive: true });
fs.writeFileSync(__dirname + '/../sys/system.json', JSON.stringify(out, null, 1));
console.log(out.vars.length, 'paper vars', inks.length, 'inks', JSON.stringify(toneTints));
