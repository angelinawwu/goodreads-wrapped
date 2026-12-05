// Applies the Cutout design system to built screens: effect styles (Lift / Edge / Press / Frost),
// paper + ink colour variables, and translucent sheets as fill opacity with shadow + frost on the Paper layer.
// Needs: TT (tone tints from sys/system.json), IDS (screen frame ids), NOSTYLE (ids whose subtree keeps raw effects).
const LIGHT = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
const SH = { r: 20 / 255, g: 14 / 255, b: 10 / 255 };
const B = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.65, 0.85];
const DB = [1, 1.5, 2, 2.5, 3, 4];
const snap = (L, v) => L.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const c3 = (a) => ({ r: a[0], g: a[1], b: a[2] });
const hexOf = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const toneOf = (c) => (lum(c) < 0.2 ? 'Dark' : lum(c) < 0.5 ? 'Mid' : 'Light');
let BLUR, VARS = {}, STYLES = {};
const sh = (type, c, a, x, y, r, bm = 'NORMAL') => ({ type, color: { ...c, a: r4(Math.min(1, a)) }, offset: { x: r4(x), y: r4(y) }, radius: r4(r), spread: 0, visible: true, blendMode: bm, ...(type === 'DROP_SHADOW' ? { showShadowBehindNode: false } : {}) });
const hard = (e) => figma.variables.setBoundVariableForEffect(e, 'radius', BLUR);
function liftFx(t, k = 1) {
  const near = 0.6 + t * 2, far = 3 + t * 16;
  return [hard(sh('DROP_SHADOW', SH, (0.22 + t * 0.16) * k, near * 0.4, near, 1.75)), hard(sh('DROP_SHADOW', SH, (0.1 + t * 0.16) * k, far * 0.35, far, 1.75))];
}
function edgeFx(t, tone, cut, k = 1) {
  const T = TT[tone], blur = 0.7 + t * 1.8, gain = 0.65 + t * 0.45, kk = blur * 0.75;
  const out = [
    sh('INNER_SHADOW', c3(T.shade), 0.7 * gain * k, LIGHT.x * kk, LIGHT.y * kk, blur * 2, 'MULTIPLY'),
    sh('INNER_SHADOW', c3(T.light), 0.6 * gain * k, -LIGHT.x * kk, -LIGHT.y * kk, blur * 2, 'SCREEN'),
  ];
  if (cut) { const wall = 0.6 + t * 2.6; out.unshift(hard(sh('DROP_SHADOW', c3(T.core), k, -wall, -wall, 1.75))); }
  return out;
}
function pressFx(d, tone, ink) {
  const T = TT[tone], blur = 1.1 + d * 0.8, k = blur * 0.6, depth = d / (4.6 * 0.95), gain = 0.9 + depth * 1.5;
  const inner = [
    sh('INNER_SHADOW', c3(T.shade), 0.8 * gain, -LIGHT.x * k, -LIGHT.y * k, blur * 1.1, 'MULTIPLY'),
    sh('INNER_SHADOW', c3(T.light), 0.63 * gain, LIGHT.x * k, LIGHT.y * k, blur * 1.1, 'SCREEN'),
  ];
  if (ink) inner.push(sh('INNER_SHADOW', c3(T.light), 0.45, LIGHT.x * k * 0.6, LIGHT.y * k * 0.6, blur * 1.2, 'SCREEN'));
  const outside = inner.slice(0, 2).map((e) => sh('DROP_SHADOW', e.color, e.color.a, -e.offset.x * 1.2, -e.offset.y * 1.2, e.radius * 1.3, e.blendMode));
  return [...outside, ...inner];
}
function style(name, fx, desc) {
  let s = STYLES[name];
  if (!s) { s = figma.createEffectStyle(); s.name = name; s.effects = fx; s.description = desc; STYLES[name] = s; }
  return s;
}
const fxOf = (n, type) => n.effects.filter((e) => e.type === type);
// thickness back out of the built effects (see build.js sheetShadows / lipEffects / debossEffects)
const liftT = (ds) => snap(B.slice(1), (ds.offset.y - 0.6) / 2);
const edgeT = (is) => snap(B, (is.radius / 2 - 0.7) / 1.8);
const dentOf = (is) => snap(DB, (is.radius / 1.1 - 1.1) / 0.8);
const firstSolid = (n) => (Array.isArray(n.fills) ? n.fills.find((p) => p.type === 'SOLID') : null);

function fade(n, op) {
  // a layer's opacity moves onto its paints and effects, so a drop shadow behind it stays hidden
  if ('fills' in n) {
    if (n.fills === figma.mixed) {
      for (const seg of n.getStyledTextSegments(['fills'])) n.setRangeFills(seg.start, seg.end, seg.fills.map((p) => ({ ...p, opacity: r4((p.opacity ?? 1) * op) })));
    } else if (n.type !== 'BOOLEAN_OPERATION' || true) n.fills = n.fills.map((p) => ({ ...p, opacity: r4((p.opacity ?? 1) * op) }));
  }
  if ('effects' in n && n.effects.length) n.effects = n.effects.map((e) => (e.color ? { ...e, color: { ...e.color, a: r4(e.color.a * op) } } : e));
  if ('children' in n && n.type !== 'BOOLEAN_OPERATION') n.children.forEach((c) => fade(c, op));
  if (n.opacity < 1) { const o = n.opacity; n.opacity = 1; if ('children' in n) n.children.forEach((c) => fade(c, o)); }
}
function bindPaints(paints, isInk) {
  return paints.map((p) => {
    if (p.type !== 'SOLID' || (p.boundVariables && p.boundVariables.color)) return p;
    const h = hexOf(p.color);
    const v = (isInk && VARS['ink:' + h]) || VARS['paper:' + h];
    // binding takes the variable's alpha as the paint opacity; keep the paint's own
    return v ? { ...figma.variables.setBoundVariableForPaint(p, 'color', v), opacity: p.opacity ?? 1 } : p;
  });
}
function bindColors(n, inPaper) {
  if ('fills' in n) {
    const ink = !inPaper && n.name !== 'Paper';
    // Assigning a freshly bound paint resets its opacity to the variable's alpha (1);
    // a second assignment with the opacity restored sticks. So: bind, then put the opacities back.
    const keep = (was, now) => now.map((q, i) => ({ ...q, opacity: was[i].opacity ?? 1 }));
    if (n.fills === figma.mixed) for (const seg of n.getStyledTextSegments(['fills'])) { n.setRangeFills(seg.start, seg.end, bindPaints(seg.fills, ink)); n.setRangeFills(seg.start, seg.end, keep(seg.fills, n.getRangeFills(seg.start, seg.end))); }
    else if (n.fills.length) { const was = n.fills; n.fills = bindPaints(was, ink); n.fills = keep(was, n.fills); }
  }
  if ('children' in n && n.type !== 'BOOLEAN_OPERATION') n.children.forEach((c) => bindColors(c, inPaper));
}
const counts = { lift: 0, edge: 0, press: 0, frost: 0, faded: 0 };
function pressAll(n) {
  for (const c of n.children) {
    if (c.name === 'Paper' || c.type === 'BOOLEAN_OPERATION') continue;
    const is = fxOf(c, 'INNER_SHADOW');
    if (is.length) {
      const fill = firstSolid(c), tone = fill ? toneOf(fill.color) : 'Mid', d = dentOf(is[0]), ink = is.length > 2;
      c.effectStyleId = style(`Press/${tone}/${d.toFixed(1)}${ink ? ' · inked' : ''}`, pressFx(d, tone, ink), `Deboss, dent ≈ ${d}px on ${tone.toLowerCase()} stock. Studio: SheetView deboss filter (depth × 4.6 × (0.75 + thickness × 0.6)).`).id;
      counts.press++;
    } else if ('children' in c) pressAll(c);
  }
}
function sheet(F, styled) {
  const paper = F.children.find((c) => c.name === 'Paper');
  const op = F.opacity;
  if (op < 1) {
    const frost = F.parent.children.find((c) => c.name === F.name + ' · frost' && F.parent.children.indexOf(c) === F.parent.children.indexOf(F) - 1) || F.parent.children.find((c) => c.name === F.name + ' · frost');
    F.opacity = 1;
    // Paper and pressed marks fade with the stock; printed ink sits on top of it, so it keeps more body
    // (a CSS-opacity sheet mixes ink with what's behind; fill opacity mixes it with the pale paper instead)
    const pressed = (c) => (c.effects || []).some((e) => e.type === 'INNER_SHADOW') || ('children' in c && c.type !== 'BOOLEAN_OPERATION' && c.children.some(pressed));
    F.children.forEach((c) => fade(c, c.name.startsWith('Paper') || pressed(c) ? op : (1 + op) / 2));
    counts.faded++;
    if (paper) {
      const ds = frost ? fxOf(frost, 'DROP_SHADOW') : [], bb = frost ? fxOf(frost, 'BACKGROUND_BLUR')[0] : null;
      const is = fxOf(paper, 'INNER_SHADOW'), cut = fxOf(paper, 'DROP_SHADOW').length > 0;
      const fill = firstSolid(paper), tone = fill ? toneOf(fill.color) : 'Light', tE = is.length ? edgeT(is[0]) : 0.1;
      const tL = ds.length ? liftT(ds[0]) : null, blur = bb ? Math.round(bb.radius * 10) / 10 : 0;
      if (styled) {
        const fx = [...(tL !== null ? liftFx(tL, op) : []), ...(bb ? [{ type: 'BACKGROUND_BLUR', blurType: 'NORMAL', radius: blur, visible: true }] : []), ...edgeFx(tE, tone, cut, op)];
        const name = `Frost/${Math.round(op * 100)}% · blur ${blur}${tL !== null ? ' · lift ' + Math.round(tL * 100) : ''} · ${tone} ${Math.round(tE * 100)}${cut ? ' · cut' : ''}`;
        paper.effectStyleId = style(name, fx, `Translucent stock at ${Math.round(op * 100)}%: the opacity lives on the fills; drop shadows don't show behind the paper; background blur ${blur}. Studio: sheet.opacity + sheet.blur (×24 css px, ×4.5 here).`).id;
      } else if (frost) paper.effects = [...ds.map((e) => ({ ...e, showShadowBehindNode: false })), ...(bb ? [bb] : []), ...paper.effects];
      counts.frost++;
    }
    if (frost) frost.remove();
  } else if (styled) {
    const ds = fxOf(F, 'DROP_SHADOW');
    if (ds.length) { const t = liftT(ds[0]); F.effectStyleId = style(`Lift/${Math.round(t * 100)}`, liftFx(t), `Sheet lift for thickness × lift ≈ ${t}. Hard edges: radius bound to shadow/blur. Studio: sheetShadows (near + far drop-shadow).`).id; counts.lift++; }
    if (paper) {
      const is = fxOf(paper, 'INNER_SHADOW'), cut = fxOf(paper, 'DROP_SHADOW').length > 0;
      if (is.length) { const fill = firstSolid(paper), tone = fill ? toneOf(fill.color) : 'Mid', t = edgeT(is[0]);
        paper.effectStyleId = style(`Edge/${tone}/${Math.round(t * 100)}${cut ? ' · cut' : ''}`, edgeFx(t, tone, cut), `Paper lip for thickness ≈ ${t} on ${tone.toLowerCase()} stock${cut ? ', with the cut wall (hard)' : ''}. Studio: lip bevel + cut-wall core.`).id; counts.edge++; }
    }
  }
  if (styled) pressAll(F);
  bindColors(F, false);
}
async function apply() {
  BLUR = (await figma.variables.getLocalVariablesAsync('FLOAT')).find((v) => v.name === 'shadow/blur');
  for (const v of await figma.variables.getLocalVariablesAsync('COLOR')) {
    const col = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
    let val = v.valuesByMode[col.modes[0].modeId];
    while (val && val.type === 'VARIABLE_ALIAS') { const t = await figma.variables.getVariableByIdAsync(val.id); val = t.valuesByMode[col.modes[0].modeId]; }
    VARS[(v.name.startsWith('ink/') ? 'ink:' : 'paper:') + hexOf(val)] = v;
  }
  for (const s of await figma.getLocalEffectStylesAsync()) STYLES[s.name] = s;
  const out = [];
  for (const id of IDS) {
    const scr = await figma.getNodeByIdAsync(id);
    const texts = scr.findAllWithCriteria({ types: ['TEXT'] });
    const fonts = new Set();
    for (const t of texts) for (const f of t.getRangeAllFontNames(0, t.characters.length)) fonts.add(JSON.stringify(f));
    await Promise.all([...fonts].map((f) => figma.loadFontAsync(JSON.parse(f))));
    const styled = !NOSTYLE.includes(id);
    if (scr.fills.length) { const was = scr.fills; scr.fills = bindPaints(was, false); scr.fills = scr.fills.map((q, i) => ({ ...q, opacity: was[i].opacity ?? 1 })); }
    for (const F of scr.children.filter((c) => c.type === 'FRAME')) sheet(F, styled);
    out.push(scr.name);
  }
  return { done: out.length, counts, styles: Object.keys(STYLES).length };
}
