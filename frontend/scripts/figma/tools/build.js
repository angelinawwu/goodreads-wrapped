// Converts a Cutout Studio spec (from /figma-spec) into use_figma scripts.
// usage: node build.js spec.json screenId outDir originX originY
const fs = require('fs');
const { execFileSync } = require('child_process');
const [, , specFile, screenId, outDir, ox0, oy0, sectionName = 'Cutout Studio'] = process.argv;
const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
const sc = spec.screens.find((s) => s.id === screenId);
if (!sc) throw new Error('no screen ' + screenId);
const BUDGET = 41000;

const TEX = {
  coarse: '3ab8667481713949a415799008e4fd34d86ee33d',
  fiber: '107f598e92874880dece19a45c8a608bae862f57',
  fine: 'd7409787db0252f13d698fe7e66817e994c50e50',
  laid: '97eeb6d2e53561d8f92d63e3a9f743b145b0f91f',
  linen: 'fefed93d3868b0e2606f09c71b5e6477765afb69',
  parchment: '7e801924e46f840c1a9cd5fa78dc811df04e6df6',
  ...(fs.existsSync(__dirname + '/tex-extra.json') ? JSON.parse(fs.readFileSync(__dirname + '/tex-extra.json', 'utf8')) : {}),
};
const flags = [];

/* ---------------- paths ---------------- */
const RAD = Math.PI / 180;
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const I = [1, 0, 0, 1, 0, 0];
const T = (x, y) => [1, 0, 0, 1, x, y];
const S = (x, y = x) => [x, 0, 0, y, 0, 0];
const R = (deg) => {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
  return [c, s, -s, c, 0, 0];
};
function parseTransform(str) {
  let m = I;
  if (!str) return m;
  const re = /(\w+)\(([^)]*)\)/g;
  let k;
  while ((k = re.exec(str))) {
    const v = k[2].split(/[\s,]+/).filter(Boolean).map(Number);
    if (k[1] === 'translate') m = mul(m, T(v[0], v[1] || 0));
    else if (k[1] === 'scale') m = mul(m, S(v[0], v[1] ?? v[0]));
    else if (k[1] === 'rotate') m = mul(m, v.length > 1 ? mul(mul(T(v[1], v[2]), R(v[0])), T(-v[1], -v[2])) : R(v[0]));
    else if (k[1] === 'matrix') m = mul(m, v);
  }
  return m;
}
function arcToCubic(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  const out = [];
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  const sp = Math.sin(phi * RAD), cp = Math.cos(phi * RAD);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  let sign = fa === fs ? -1 : 1;
  let num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  let co = sign * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2));
  const d = dt / n;
  const kk = (4 / 3) * Math.tan(d / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const dv = (t) => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * d, b = a + d;
    const p0 = pt(a), p3 = pt(b), d0 = dv(a), d3 = dv(b);
    out.push([p0[0] + kk * d0[0], p0[1] + kk * d0[1], p3[0] - kk * d3[0], p3[1] - kk * d3[1], p3[0], p3[1]]);
  }
  return out;
}
/** Absolute subpaths: [{pts:[['M',x,y],['L',x,y],['C',...6],['Z']]}] */
function parsePath(d) {
  const toks = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const segs = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = 0, lcy = 0, lqx = 0, lqy = 0, prev = '';
  const n = () => parseFloat(toks[i++]);
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ax = (v) => (rel ? x + v : v), ay = (v) => (rel ? y + v : v);
    if (C === 'Z') { segs.push(['Z']); x = sx; y = sy; prev = 'Z'; continue; }
    if (C === 'M') { x = ax(n()); y = ay(n()); sx = x; sy = y; segs.push(['M', x, y]); cmd = rel ? 'l' : 'L'; prev = 'M'; continue; }
    if (C === 'L') { x = ax(n()); y = ay(n()); segs.push(['L', x, y]); }
    else if (C === 'H') { x = rel ? x + n() : n(); segs.push(['L', x, y]); }
    else if (C === 'V') { y = rel ? y + n() : n(); segs.push(['L', x, y]); }
    else if (C === 'C') { const a = [ax(n()), ay(n())]; const b0 = n(), b1 = n(); const b = [rel ? x + b0 : b0, rel ? y + b1 : b1]; const e0 = n(), e1 = n(); const e = [rel ? x + e0 : e0, rel ? y + e1 : e1]; segs.push(['C', ...a, ...b, ...e]); lcx = b[0]; lcy = b[1]; x = e[0]; y = e[1]; prev = 'C'; continue; }
    else if (C === 'S') { const a = prev === 'C' ? [2 * x - lcx, 2 * y - lcy] : [x, y]; const b0 = n(), b1 = n(); const b = [rel ? x + b0 : b0, rel ? y + b1 : b1]; const e0 = n(), e1 = n(); const e = [rel ? x + e0 : e0, rel ? y + e1 : e1]; segs.push(['C', ...a, ...b, ...e]); lcx = b[0]; lcy = b[1]; x = e[0]; y = e[1]; prev = 'C'; continue; }
    else if (C === 'Q' || C === 'T') {
      let q;
      if (C === 'Q') { const q0 = n(), q1 = n(); q = [rel ? x + q0 : q0, rel ? y + q1 : q1]; } else q = prev === 'Q' ? [2 * x - lqx, 2 * y - lqy] : [x, y];
      const e0 = n(), e1 = n(); const e = [rel ? x + e0 : e0, rel ? y + e1 : e1];
      segs.push(['C', x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y), e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1]), e[0], e[1]]);
      lqx = q[0]; lqy = q[1]; x = e[0]; y = e[1]; prev = 'Q'; continue;
    } else if (C === 'A') {
      const rx = n(), ry = n(), ph = n(), fa = n(), fsw = n(); const e0 = n(), e1 = n();
      const ex = rel ? x + e0 : e0, ey = rel ? y + e1 : e1;
      for (const c of arcToCubic(x, y, rx, ry, ph, fa, fsw, ex, ey)) segs.push(['C', ...c]);
      x = ex; y = ey;
    }
    prev = C;
  }
  return segs;
}
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
let PREC = 10;
const f1 = (v) => {
  const r = Math.round(v * PREC) / PREC;
  return (Object.is(r, -0) ? 0 : r).toString();
};
/** Serialize segments under matrix m; returns array of subpath strings (each starts with M). */
function serialize(segs, m) {
  const subs = [];
  let cur = '';
  let open = false;
  for (const s of segs) {
    if (s[0] === 'M') {
      if (cur) subs.push(cur);
      const [x, y] = ap(m, s[1], s[2]);
      cur = `M ${f1(x)} ${f1(y)}`;
      open = true;
    } else if (s[0] === 'L') { const [x, y] = ap(m, s[1], s[2]); cur += ` L ${f1(x)} ${f1(y)}`; }
    else if (s[0] === 'C') { const a = ap(m, s[1], s[2]), b = ap(m, s[3], s[4]), e = ap(m, s[5], s[6]); cur += ` C ${f1(a[0])} ${f1(a[1])} ${f1(b[0])} ${f1(b[1])} ${f1(e[0])} ${f1(e[1])}`; }
    else if (s[0] === 'Z') { cur += ' Z'; }
  }
  if (cur) subs.push(cur);
  return subs;
}

/* ---------------- colors & paints ---------------- */
const r4 = (v) => Math.round(v * 10000) / 10000;
const rgb = (hex) => {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6);
  return { r: r4(parseInt(f.slice(0, 2), 16) / 255), g: r4(parseInt(f.slice(2, 4), 16) / 255), b: r4(parseInt(f.slice(4, 6), 16) / 255) };
};
const arr = (a) => ({ r: r4(a[0]), g: r4(a[1]), b: r4(a[2]) });
const solid = (c, opacity = 1, blendMode) => ({ type: 'SOLID', color: c, opacity: r4(Math.min(1, opacity)), ...(blendMode && { blendMode }) });
const texture = (s) =>
  s.grain > 0 && s.texture !== 'smooth'
    ? TEX[s.texture]
      ? [{ type: 'IMAGE', imageHash: TEX[s.texture], scaleMode: 'TILE', scalingFactor: r4(0.75 * s.grainScale), opacity: r4(s.grain), blendMode: 'SOFT_LIGHT' }]
      : (flags.push(`texture ${s.texture} missing`), [])
    : [];
function sheen(s, tints) {
  const tl = { x: Math.cos(-s.rotation * RAD) * -1 - Math.sin(-s.rotation * RAD) * -1, y: Math.sin(-s.rotation * RAD) * -1 + Math.cos(-s.rotation * RAD) * -1 };
  const u = Math.hypot(tl.x, tl.y);
  const a = { x: (0.5 + (tl.x / u) * 0.5) * s.w, y: (0.5 + (tl.y / u) * 0.5) * s.h };
  const b = { x: (0.5 - (tl.x / u) * 0.5) * s.w, y: (0.5 - (tl.y / u) * 0.5) * s.h };
  const d = { x: b.x - a.x, y: b.y - a.y };
  const L2 = d.x * d.x + d.y * d.y;
  const r7 = (v) => Math.round(v * 1e7) / 1e7;
  return {
    G: [[r7(d.x / L2), r7(d.y / L2), r7(-(d.x * a.x + d.y * a.y) / L2)], [r7(-d.y / L2), r7(d.x / L2), r7(0.5 - (-d.y * a.x + d.x * a.y) / L2)]],
    stops: [
      { position: 0, color: { ...arr(tints.light), a: 0.55 } },
      { position: 0.5, color: { r: 0.502, g: 0.502, b: 0.502, a: 0 } },
      { position: 1, color: { ...arr(tints.shade), a: 0.45 } },
    ],
  };
}
const shadowColor = (a) => ({ r: 20 / 255, g: 14 / 255, b: 10 / 255, a: r4(Math.min(1, a)) });
const ds = (c, x, y, radius, blendMode = 'NORMAL') => ['D', r4(c.r), r4(c.g), r4(c.b), r4(c.a), r4(x), r4(y), r4(radius), blendMode];
const is = (c, x, y, radius, blendMode = 'NORMAL') => ['I', r4(c.r), r4(c.g), r4(c.b), r4(c.a), r4(x), r4(y), r4(radius), blendMode];

function sheetShadows(s) {
  const t = s.thickness, strength = s.shadow ?? 1, lift = s.lift ?? 1, soft = s.softness ?? 1;
  const untouched = s.shadow === undefined && s.lift === undefined && s.softness === undefined;
  if (strength <= 0 || (t <= 0.001 && untouched)) return [];
  const a = (0.6 + s.opacity * 0.4) * strength;
  const near = (0.6 + t * 2) * lift, far = (3 + t * 16) * lift;
  return [
    ds(shadowColor((0.22 + t * 0.16) * a), near * 0.4, near, 2 * near * 1.6 * soft),
    ds(shadowColor((0.1 + t * 0.16) * a), far * 0.35, far, 2 * far * 1.6 * soft),
  ];
}
const LIGHT = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
function lipEffects(s, tints, hasCuts) {
  const t = s.thickness;
  const blur = 0.7 + t * 1.8, gain = 0.65 + t * 0.45, k = blur * 0.75;
  const out = [
    is({ ...arr(tints.shade), a: r4(Math.min(1, 0.7 * gain)) }, LIGHT.x * k, LIGHT.y * k, blur * 2, 'MULTIPLY'),
    is({ ...arr(tints.light), a: r4(Math.min(1, 0.6 * gain)) }, -LIGHT.x * k, -LIGHT.y * k, blur * 2, 'SCREEN'),
  ];
  if (hasCuts && t > 0.05) {
    const wall = 0.6 + t * 2.6, soften = 0.25 + t * 1.2;
    out.unshift(ds({ ...rgb(tints.core), a: 1 }, -wall, -wall, soften * 2));
  }
  return out;
}
function debossEffects(s, m, tints, mul = 1) {
  const dent = m.depth * 4.6 * (0.75 + s.thickness * 0.6);
  const blur = 1.1 + dent * 0.8, k = blur * 0.6, gain = 0.9 + m.depth * 1.5;
  const out = [
    is({ ...arr(tints.shade), a: r4(Math.min(1, 0.8 * gain * mul)) }, -LIGHT.x * k, -LIGHT.y * k, blur * 1.1, 'MULTIPLY'),
    is({ ...arr(tints.light), a: r4(Math.min(1, 0.9 * gain * 0.7 * mul)) }, LIGHT.x * k, LIGHT.y * k, blur * 1.1, 'SCREEN'),
  ];
  if (m.inkOpacity > 0) out.push(is({ ...arr(m.inkTints.light), a: r4(0.5 * m.inkOpacity * mul) }, LIGHT.x * k * 0.6, LIGHT.y * k * 0.6, blur * 1.2, 'SCREEN'));
  // The plate's shoulder runs past the mark's edge too: the same two walls, mirrored outside it
  const outside = out.slice(0, 2).map((e) => ['D', ...e.slice(1, 5), r4(-e[5] * 1.2), r4(-e[6] * 1.2), r4(e[7] * 1.3), e[8]]);
  return [...outside, ...out];
}

/* ---------------- fonts ---------------- */
const FAM = { display: 'Playfair Display', serif: 'Newsreader', sans: 'Bricolage Grotesque', blackletter: 'UnifrakturMaguntia', cook: 'UnifrakturCook', script: 'Pinyon Script', mono: 'IBM Plex Mono' };
const WN = { 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
function fontName(id, weight, italic) {
  if (id === 'aktura') return { family: 'Aktura', style: 'Regular' };
  if (id === 'avestrava') return { family: 'Avestrava Regular Personal Use Only', style: 'Regular' };
  if (id === 'blackletter') return { family: 'UnifrakturMaguntia', style: 'Book' };
  if (id === 'cook') return { family: 'UnifrakturCook', style: 'Bold' };
  if (id === 'script') return { family: 'Pinyon Script', style: 'Regular' };
  const fam = FAM[id] || FAM.display;
  let w = WN[weight] || 'Regular';
  if (fam === 'IBM Plex Mono' && weight > 600) w = 'Bold';
  if (fam === 'Bricolage Grotesque' && italic) { flags.push(`Bricolage has no italic`); italic = false; }
  const style = italic ? (w === 'Regular' ? 'Italic' : `${w} Italic`) : w;
  return { family: fam, style };
}
// Aktura and Avestrava are uploaded to the Figma team now, so they set as live text.
// OUTLINE_FONTS=1 brings back the old outlines for a file that doesn't have them.
const OUTLINED = process.env.OUTLINE_FONTS !== '1' ? {} : { aktura: process.env.HOME + '/Library/Fonts/Aktura-Regular.otf', avestrava: process.env.HOME + '/Library/Fonts/Avestrava Regular Personal Use Only.ttf' };
const glyphCache = {};
function glyphs(font, chars) {
  const key = font + chars;
  if (!glyphCache[key]) glyphCache[key] = JSON.parse(execFileSync('python3', [__dirname + '/glyphs.py', OUTLINED[font], chars]).toString());
  return glyphCache[key];
}

/* ---------------- marks ---------------- */
const box = (w, h, cx, cy, rot) => {
  const c = Math.cos(rot * RAD), s = Math.sin(rot * RAD);
  return [c, s, -s, c, cx - (c * w) / 2 + (s * h) / 2, cy - (s * w) / 2 - (c * h) / 2];
};
const fig = (m) => [[r4(m[0]), r4(m[2]), r4(m[4])], [r4(m[1]), r4(m[3]), r4(m[5])]];

function shapeNode(s, m, fills, effects, tonesFn) {
  const def = m.def;
  const local = mul(S(m.w / def.vw, m.h / def.vh), T(-def.ox, -def.oy));
  const t = fig(box(m.w, m.h, s.w / 2 + m.x, s.h / 2 + m.y, m.rotation));
  const wr = def.evenodd ? 'EVENODD' : 'NONZERO';
  PREC = def.d.length > 8000 ? 1 : 10;
  const main = { k: 'vec', name: m.name, t, paths: [{ w: wr, subs: serialize(parsePath(def.d), local) }], fills, effects, hidden: m.hidden };
  if (!def.tones.length) { PREC = 10; return main; }
  const tones = def.tones.map((tn, i) => ({ k: 'vec', name: `${m.name} · sheer ${i + 1}`, t, paths: [{ w: wr, subs: serialize(parsePath(tn.d), local) }], ...tonesFn(tn.opacity) }));
  PREC = 10;
  return { k: 'group', name: m.name, hidden: m.hidden, kids: [...tones, { ...main, name: `${m.name} · solid`, hidden: false }] };
}

function textNode(s, m, fills, effects) {
  const cx = s.w / 2 + m.x, cy = s.h / 2 + m.y;
  if (OUTLINED[m.font]) {
    // Not in Figma's font list: set as outlines, glyph for glyph where the browser placed them
    const chars = [...new Set(m.text.replace(/\s/g, ''))].join('');
    const g = glyphs(m.font, chars);
    const k = m.size / g.upm;
    const lineH = m.size * m.leading;
    const h = m.size2.h;
    const subs = [];
    m.lines.forEach((runs, li) => {
      if (runs.length > 1 || Object.keys(runs[0].style).length) flags.push(`${sc.name} / ${m.name}: styled runs in an outlined (${m.font}) text are set in the mark's own style`);
      const r = runs[0];
      const track = m.tracking * m.size;
      const n = r.text.length;
      const total = r.adv[n] + track * n;
      const start = (track / 2) - total / 2;
      const central = -h / 2 + lineH * (li + 0.5);
      const base = central + (r.metrics.asc - r.metrics.desc) / 2;
      [...r.text].forEach((ch, i) => {
        if (!g.glyphs[ch]) return;
        const x = start + r.adv[i] + track * i;
        subs.push(...serialize(parsePath(g.glyphs[ch]), [k, 0, 0, -k, x, base]));
      });
    });
    flags.push(`${sc.name} / ${m.name}: "${m.text.replace(/\n/g, ' ')}" is set in ${m.font === 'aktura' ? 'Aktura' : 'Avestrava'}, which Figma can't load here, so it's vector outlines (not live text)`);
    const c = Math.cos(m.rotation * RAD), sn = Math.sin(m.rotation * RAD);
    return { k: 'vec', name: m.name, t: fig([c, sn, -sn, c, cx, cy]), paths: [{ w: 'NONZERO', subs }], fills, effects, hidden: m.hidden };
  }
  if ((m.spans || []).some((sp) => OUTLINED[sp.font] || sp.rise)) return mixedText(s, m, fills, effects, cx, cy);
  const ranges = [];
  for (const sp of m.spans || []) {
    const r = { s: sp.start, e: sp.end };
    if (sp.font || sp.weight !== undefined || sp.italic !== undefined) r.font = fontName(sp.font ?? m.font, sp.weight ?? m.weight, sp.italic ?? m.italic);
    if (sp.scale) r.size = m.size * sp.scale;
    if (sp.tracking !== undefined) r.ls = sp.tracking * 100;
    if (sp.ink && m.mode !== 'cut') r.fills = fills.map((f, i) => (i === fills.length - 1 - (fills._inkFromTop || 0) && f.type === 'SOLID' ? { ...f, color: rgb(sp.ink) } : f));
    if (sp.rise) flags.push(`${sc.name} / ${m.name}: a raised/lowered run (rise ${sp.rise}) can't be expressed in Figma text; left on the baseline`);
    if (OUTLINED[sp.font]) flags.push(`${sc.name} / ${m.name}: a run set in ${sp.font} uses a Figma fallback`);
    ranges.push(r);
  }
  return { k: 'text', name: m.name, c: [r4(cx), r4(cy)], r: m.rotation, chars: m.text, font: fontName(m.font, m.weight, m.italic), size: m.size, ls: r4(m.tracking * 100), lh: r4(m.size * m.leading), fills, effects, ranges, hidden: m.hidden, };
}

// A text with runs in a font Figma can't load: each line is laid out run by run where the browser put it.
// Outlined runs become vectors; every other run stays live text in its own node.
function mixedText(s, m, fills, effects, cx, cy) {
  const lineH = m.size * m.leading, h = m.size2.h;
  const c = Math.cos(m.rotation * RAD), sn = Math.sin(m.rotation * RAD);
  const kids = [];
  m.lines.forEach((runs, li) => {
    const tr = (r) => (r.style.tracking ?? m.tracking) * m.size * (r.style.scale ?? 1);
    const total = runs.reduce((a, r) => a + r.adv[r.text.length] + tr(r) * r.text.length, 0);
    const end = [...runs].reverse().find((r) => r.text) || runs[0];
    let x = tr(end) / 2 - total / 2;
    const central = -h / 2 + lineH * (li + 0.5);
    const base0 = central + (runs[0].metrics.asc - runs[0].metrics.desc) / 2;
    for (const r of runs) {
      const st = r.style, n = r.text.length, t = tr(r), size = m.size * (st.scale ?? 1);
      const base = base0 - (st.rise ?? 0) * m.size;
      if (st.rise) flags.push(`${sc.name} / ${m.name}: the "${r.text}" run sits ${st.rise > 0 ? 'raised' : 'lowered'} (rise ${st.rise}) by being placed as its own layer`);
      if (OUTLINED[st.font]) {
        const g = glyphs(st.font, [...new Set(r.text.replace(/\s/g, ''))].join(''));
        const k = size / g.upm, subs = [];
        [...r.text].forEach((ch, i) => { if (g.glyphs[ch]) subs.push(...serialize(parsePath(g.glyphs[ch]), [k, 0, 0, -k, x + r.adv[i] + t * i, base])); });
        if (subs.length) kids.push({ k: 'vec', name: r.text, t: fig([c, sn, -sn, c, cx, cy]), paths: [{ w: 'NONZERO', subs }], fills, effects, hidden: m.hidden });
        flags.push(`${sc.name} / ${m.name}: the "${r.text}" run is set in ${st.font === 'aktura' ? 'Aktura' : 'Avestrava'}, which Figma can't load here, so it's vector outlines; the rest of the text is live, one layer per run`);
      } else {
        const lead = r.text.length - r.text.trimStart().length, txt = r.text.trim();
        if (txt) {
          const j = lead + txt.length;
          const x0 = x + r.adv[lead] + t * lead, w = r.adv[j] - r.adv[lead] + t * (txt.length - 1);
          const lx = x0 + w / 2, ly = central + (base - base0);
          const font = fontName(st.font ?? m.font, st.weight ?? m.weight, st.italic ?? m.italic);
          const f = st.ink && m.mode !== 'cut' ? fills.map((p, i) => (i === fills.length - 1 - (fills._inkFromTop || 0) && p.type === 'SOLID' ? { ...p, color: rgb(st.ink) } : p)) : fills;
          kids.push({ k: 'text', name: txt, c: [r4(cx + c * lx - sn * ly), r4(cy + sn * lx + c * ly)], r: m.rotation, chars: txt, font, size, ls: r4(((st.tracking ?? m.tracking)) * 100), lh: r4(lineH), fills: f, effects, ranges: [], hidden: m.hidden });
        }
      }
      x += r.adv[n] + t * n;
    }
  });
  return { k: 'group', name: m.name, hidden: m.hidden, kids };
}

function markNode(s, m) {
  const op = 1;
  if (m.mode === 'cut') return m.type === 'shape' ? shapeNode(s, m, [solid({ r: 0, g: 0, b: 0 })], [], () => ({ fills: [solid({ r: 0, g: 0, b: 0 })] })) : textNode(s, m, [solid({ r: 0, g: 0, b: 0 })], []);
  if (m.mode === 'print') {
    const fills = [solid(rgb(m.ink), m.inkOpacity * op), ...texture(s)];
    fills._inkFromTop = texture(s).length;
    const node = m.type === 'shape' ? shapeNode(s, m, fills, [], (o) => ({ fills: [solid(rgb(m.ink), m.inkOpacity * op * o), ...texture(s)], sh: 1 })) : textNode(s, m, fills, []);
    return tagSheen(node);
  }
  // deboss: an opaque floor of the paper's own colour so the pressed walls (inner shadows) render at full strength
  const floor = (o) => [solid(rgb(s.color), op * o), solid(arr(s.tints.floor), (0.04 + m.depth * 0.14) * o, 'MULTIPLY'), ...(m.inkOpacity > 0 ? [solid(rgb(m.ink), m.inkOpacity * o)] : []), ...texture(s)];
  const fills = floor(1);
  fills._inkFromTop = texture(s).length;
  return tagSheen(m.type === 'shape' ? shapeNode(s, m, fills, debossEffects(s, m, s.tints), (o) => ({ fills: floor(o), effects: debossEffects(s, m, s.tints, o), sh: 1 })) : textNode(s, m, fills, debossEffects(s, m, s.tints)));
}
function tagSheen(n) {
  if (n.k === 'group') n.kids.forEach(tagSheen);
  else n.sh = 1;
  return n;
}

function sheetNode(s) {
  if (s.outlineSpec.tones?.length) flags.push(`${sc.name} / ${s.name}: sheer parts of the sheet's die-cut outline are drawn solid`);
  const om = parseTransform(s.outlineSpec.transform);
  const outline = { k: 'vec', name: 'Outline', t: fig(I), paths: [{ w: s.outlineSpec.evenodd ? 'EVENODD' : 'NONZERO', subs: serialize(parsePath(s.outlineSpec.d), om) }], fills: [solid(rgb(s.color))] };
  const cuts = s.marks.filter((m) => m.mode === 'cut');
  const others = s.marks.filter((m) => m.mode !== 'cut');
  const fills = [solid(rgb(s.color)), ...texture(s)];
  const effects = lipEffects(s, s.tints, cuts.some((m) => !m.hidden));
  const paper = cuts.length
    ? { k: 'bool', name: 'Paper', kids: [outline, ...cuts.map((m) => markNode(s, m))], fills, effects, sh: 1 }
    : { ...outline, name: 'Paper', fills, effects, sh: 1 };
  return {
    k: 'frame',
    name: s.name,
    w: s.w,
    h: s.h,
    t: fig(box(s.w, s.h, s.x, s.y, s.rotation)),
    clip: true,
    opacity: s.opacity,
    sheen: sheen(s, s.tints),
    // Translucent stock: CSS drop-shadow shows through the paper, so the shadow rides on a frost layer underneath
    frost: s.opacity < 1 ? { blur: s.blur > 0 ? r4(4.5 * Math.round(s.blur * 24 * 10) / 10) : 0, shadows: sheetShadows(s).map((e) => { const o = [...e]; o[4] = r4(o[4] * s.opacity); return o; }) } : null,
    effects: s.opacity < 1 ? [] : sheetShadows(s),
    hidden: s.hidden,
    kids: [paper, ...others.map((m) => markNode(s, m))],
  };
}

/* ---------------- output ---------------- */
const tree = { name: sc.name, id: sc.id, w: sc.width, h: sc.height, bg: rgb(sc.background), sheets: sc.sheets.map(sheetNode) };
fs.mkdirSync(`${outDir}/svg`, { recursive: true });
let nsvg = 0;
const svgs = [];
function walk(node) {
  if (node.k === 'vec') {
    // bbox over all coordinates
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of node.paths) for (const sub of p.subs) {
      const nums = sub.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
      for (let i = 0; i + 1 < nums.length; i += 2) { x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]); y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]); }
    }
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    const key = `${sc.id}-${String(nsvg++).padStart(3, '0')}`;
    const body = node.paths.map((p) => `<path fill="#000" fill-rule="${p.w === 'EVENODD' ? 'evenodd' : 'nonzero'}" d="${p.subs.join(' ')}"/>`).join('');
    fs.writeFileSync(`${outDir}/svg/${key}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}">${body}</svg>`);
    svgs.push(key);
    node.svg = key;
    node.o = [x0, y0];
    delete node.paths;
  }
  (node.kids || []).forEach(walk);
}
tree.sheets.forEach(walk);
fs.writeFileSync(`${outDir}/${sc.id}-tree.json`, JSON.stringify(tree));
fs.writeFileSync(`${outDir}/${sc.id}-svgs.json`, JSON.stringify(svgs));
fs.writeFileSync(`${outDir}/${sc.id}-flags.json`, JSON.stringify([...new Set(flags)], null, 1));
console.log(sc.name, 'svgs', svgs.length, 'tree bytes', JSON.stringify(tree).length);
