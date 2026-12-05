// DOM records -> nested Figma spec for the Story view chrome
const fs = require('fs');
const d = JSON.parse(fs.readFileSync('../spec/story-dom.json'));
const byId = new Map(d.map((n) => [n.id, n]));
// parent = nearest earlier record with smaller depth (records are in DOM order)
const stack = [];
for (const n of d) { while (stack.length && stack[stack.length - 1].depth >= n.depth) stack.pop(); n.parent = stack.length ? stack[stack.length - 1].id : 0; n.kids = []; if (n.parent) byId.get(n.parent).kids.push(n); stack.push(n); }
const col = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { r: +(m[0] / 255).toFixed(4), g: +(m[1] / 255).toFixed(4), b: +(m[2] / 255).toFixed(4), a: m.length > 3 ? m[3] : 1 }; };
const boxy = (n) => (n.bg !== 'rgba(0, 0, 0, 0)' && col(n.bg).a > 0) || n.bw > 0 || n.sh !== 'none';
function shadows(s) {
  if (s === 'none') return { fx: [], ring: null };
  const parts = s.split(/,(?![^(]*\))/).map((x) => x.trim()); const fx = []; let ring = null;
  for (const p of parts) {
    const c = col(p.match(/rgba?\([^)]+\)/)[0]); const nums = p.replace(/rgba?\([^)]+\)/, '').trim().split(/\s+/).map(parseFloat);
    const [x, y, blur, spread = 0] = nums;
    if (!x && !y && !blur && spread) ring = { c, w: spread }; else fx.push({ c, x, y, r: blur, s: spread });
  }
  return { fx, ring };
}
const nameOf = (n) => (n.cls.match(/\.(\w+)/) || [])[1] || (n.texts[0] ? n.texts.map((t) => t.t).join(' ').slice(0, 30) : n.tag.toLowerCase());
function text(t, n, inBox) {
  const w = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold' }[t.fw] || 'Regular';
  const c = col(t.color);
  return { k: 'text', name: t.t.slice(0, 40), chars: t.t, x: t.x, y: t.y, w: t.w, h: t.h, fs: t.fs, style: w, fill: { r: c.r, g: c.g, b: c.b }, a: c.a, lh: t.lh === 'normal' ? null : parseFloat(t.lh), ls: t.ls === 'normal' ? 0 : parseFloat(t.ls), wrap: t.h > t.fs * 2.2, center: inBox };
}
function node(n, ox, oy) {
  const meaningfulKids = n.kids.map((k) => node(k, n.x, n.y)).filter(Boolean);
  const texts = n.texts.map((t) => text(t, n, boxy(n)));
  if (!boxy(n) && !texts.length && meaningfulKids.length < 2 && !n.scrolls && n.op === 1) return meaningfulKids[0] ? shiftBy(meaningfulKids[0], n.x - ox, n.y - oy) : null;
  const sh = shadows(n.sh);
  const out = { k: 'frame', name: nameOf(n), x: n.x - ox, y: n.y - oy, w: n.w, h: n.h, op: n.op, clip: n.scrolls || /phone/.test(n.cls), r: n.br,
    fill: boxy(n) && n.bg !== 'rgba(0, 0, 0, 0)' ? col(n.bg) : null, stroke: n.bw ? { c: col(n.bc), w: n.bw, align: 'INSIDE' } : sh.ring ? { c: sh.ring.c, w: sh.ring.w, align: 'OUTSIDE' } : null, fx: sh.fx,
    kids: [...texts.map((t) => ({ ...t, x: t.x - n.x, y: t.y - n.y })), ...meaningfulKids] };
  return out;
}
function shiftBy(s, dx, dy) { return { ...s, x: s.x + dx, y: s.y + dy }; }
const root = byId.get(2); // main.root
const tree = node(root, 0, 0);
tree.name = 'Story'; tree.clip = true;
fs.writeFileSync('../out/story-chrome.json', JSON.stringify(tree));
const show = (s, dd) => { console.log(' '.repeat(dd) + s.k + ' ' + s.name + ' ' + [s.x, s.y, s.w, s.h].map((v) => Math.round(v)).join(',') + (s.op < 1 ? ' op' + s.op : '') + (s.clip ? ' clip' : '')); if (dd < 6) (s.kids || []).slice(0, 6).forEach((k) => show(k, dd + 2)); };
show(tree, 0);
console.log(JSON.stringify(tree).length);
