const RAD = Math.PI / 180;
async function screenFrame(create) {
  const sec = figma.currentPage.findChild((n) => n.type === 'SECTION' && n.name === SECTION);
  let fr = sec.findChild((n) => n.type === 'FRAME' && n.name === SCREEN.name);
  if (create) {
    if (fr) fr.remove();
    fr = figma.createFrame();
    sec.appendChild(fr);
    fr.name = SCREEN.name;
    fr.resize(SCREEN.w, SCREEN.h);
    fr.x = SCREEN.x;
    fr.y = SCREEN.y;
    fr.fills = [{ type: 'SOLID', color: SCREEN.bg }];
    fr.clipsContent = true;
  }
  return fr;
}
function fontsOf(n, out) {
  if (n.k === 'text') {
    out.add(JSON.stringify(n.font));
    for (const r of n.ranges) if (r.font) out.add(JSON.stringify(r.font));
  }
  (n.kids || []).forEach((k) => fontsOf(k, out));
  return out;
}
let SHEEN = null;
function inside(fr) {
  // true when every child sits within the frame box, so dropping the clip changes nothing but the shadows
  for (const c of fr.children) {
    const R = c.relativeTransform, w = c.width, h = c.height;
    for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const X = R[0][0] * x + R[0][1] * y + R[0][2], Y = R[1][0] * x + R[1][1] * y + R[1][2];
      if (X < -0.5 || Y < -0.5 || X > fr.width + 0.5 || Y > fr.height + 0.5) return false;
    }
  }
  return true;
}
const E = (e) => {
  const o = { type: e[0] === 'D' ? 'DROP_SHADOW' : 'INNER_SHADOW', color: { r: e[1], g: e[2], b: e[3], a: e[4] }, offset: { x: e[5], y: e[6] }, radius: e[7], spread: 0, visible: true, blendMode: e[8] };
  if (e[0] === 'D') o.showShadowBehindNode = false;
  return o;
};
function finish(n, s) {
  n.name = s.name;
  if (s.fills && s.k !== 'frame') n.fills = s.fills;
  if (s.effects && s.effects.length) n.effects = s.effects.map(E);
  if (s.hidden) n.visible = false;
}
function sheen(n) {
  // the sheet's sheen, mapped into this node's own box so it lines up across paper and marks
  const R = n.relativeTransform, W = n.width || 1, H = n.height || 1, G = SHEEN.G;
  const A = [[R[0][0] * W, R[0][1] * H, R[0][2]], [R[1][0] * W, R[1][1] * H, R[1][2]]];
  const m = (g) => [g[0] * A[0][0] + g[1] * A[1][0], g[0] * A[0][1] + g[1] * A[1][1], g[0] * A[0][2] + g[1] * A[1][2] + g[2]];
  n.fills = [...n.fills, { type: 'GRADIENT_LINEAR', gradientTransform: [m(G[0]), m(G[1])], gradientStops: SHEEN.stops, opacity: 0.5, blendMode: 'SOFT_LIGHT' }];
}
async function mk(s, parent) {
  let n;
  if (s.k === 'frame') {
    n = figma.createFrame();
    parent.appendChild(n);
    n.resize(s.w, s.h);
    n.relativeTransform = s.t;
    n.fills = [];
    n.clipsContent = !!s.clip;
    if (s.opacity < 1) n.opacity = s.opacity;
    n.blendMode = 'NORMAL';
    SHEEN = s.sheen;
    for (const c of s.kids) await mk(c, n);
    if (n.clipsContent && inside(n)) n.clipsContent = false; // clipped frames swallow their shadow inside cut holes
    if (s.frost) {
      // frosted glass behind translucent stock: the paper's shape, blurring what's under it
      const fz = n.children[0].clone();
      parent.insertChild(parent.children.indexOf(n), fz);
      const a = n.relativeTransform, b = n.children[0].relativeTransform;
      fz.relativeTransform = [[a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1], a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2]], [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1], a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2]]];
      fz.name = s.name + ' · frost';
      fz.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 0.01 }];
      fz.effects = [...s.frost.shadows.map((e) => ({ ...E(e), showShadowBehindNode: true })), ...(s.frost.blur ? [{ type: 'BACKGROUND_BLUR', blurType: 'NORMAL', radius: s.frost.blur, visible: true }] : [])];
      if (s.hidden) fz.visible = false;
    }
  } else if (s.k === 'vec') {
    const imp = await figma.getNodeByIdAsync(MAP[s.svg]);
    if (!imp) throw new Error('missing svg ' + s.svg);
    const vs = imp.type === 'VECTOR' ? [imp] : imp.findAllWithCriteria({ types: ['VECTOR'] });
    n = vs.length === 1 ? vs[0] : figma.flatten(vs, imp);
    const ia = imp.absoluteTransform, va = n.absoluteTransform;
    const X = s.o[0] + va[0][2] - (imp === n ? va[0][2] : ia[0][2]), Y = s.o[1] + va[1][2] - (imp === n ? va[1][2] : ia[1][2]);
    parent.appendChild(n);
    const t = s.t;
    n.relativeTransform = [[t[0][0], t[0][1], t[0][0] * X + t[0][1] * Y + t[0][2]], [t[1][0], t[1][1], t[1][0] * X + t[1][1] * Y + t[1][2]]];
    n.strokes = [];
    if (imp !== n && !imp.removed) imp.remove();
  } else if (s.k === 'text') {
    n = figma.createText();
    parent.appendChild(n);
    n.fontName = s.font;
    n.fontSize = s.size;
    n.characters = s.chars;
    n.lineHeight = { unit: 'PIXELS', value: s.lh };
    n.letterSpacing = { unit: 'PERCENT', value: s.ls };
    n.textAlignHorizontal = 'CENTER';
    n.textAutoResize = 'WIDTH_AND_HEIGHT';
    for (const r of s.ranges) {
      if (r.font) n.setRangeFontName(r.s, r.e, r.font);
      if (r.size) n.setRangeFontSize(r.s, r.e, r.size);
      if (r.ls !== undefined) n.setRangeLetterSpacing(r.s, r.e, { unit: 'PERCENT', value: r.ls });
    }
    finish(n, s);
    for (const r of s.ranges) if (r.fills) n.setRangeFills(r.s, r.e, r.fills);
    const W = n.width, H = n.height, c = Math.cos(s.r * RAD), sn = Math.sin(s.r * RAD);
    n.relativeTransform = [[c, -sn, s.c[0] - (c * W) / 2 + (sn * H) / 2], [sn, c, s.c[1] - (sn * W) / 2 - (c * H) / 2]];
    if (s.sh) sheen(n);
    return n;
  } else if (s.k === 'bool' || s.k === 'group') {
    const kids = [];
    for (const c of s.kids) kids.push(await mk(c, parent));
    n = s.k === 'bool' ? figma.subtract(kids, parent) : figma.group(kids, parent);
  }
  finish(n, s);
  if (s.sh) sheen(n);
  return n;
}
async function main(call) {
  {
    const fr = await screenFrame(call.from === 0);
    const fonts = new Set();
    call.sheets.forEach((s) => fontsOf(s, fonts));
    await Promise.all([...fonts].map((f) => figma.loadFontAsync(JSON.parse(f))));
    const ids = [];
    for (const s of call.sheets) ids.push((await mk(s, fr)).id);
    return { screen: fr.id, sheets: ids, count: fr.children.length };
  }
}
