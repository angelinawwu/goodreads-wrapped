const P = (c) => ({ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity: c.a ?? 1 });
await Promise.all(['Regular', 'Bold', 'Medium'].map((s) => figma.loadFontAsync({ family: 'IBM Plex Mono', style: s })));
function build(s, parent) {
  if (s.k === 'text') {
    const t = figma.createText();
    parent.appendChild(t);
    t.fontName = { family: 'IBM Plex Mono', style: s.style };
    t.fontSize = s.fs;
    t.characters = s.chars;
    t.name = s.chars.slice(0, 40);
    t.fills = [{ type: 'SOLID', color: s.fill, opacity: s.a ?? 1 }];
    if (s.ls) t.letterSpacing = { unit: 'PIXELS', value: s.ls };
    if (s.lh) t.lineHeight = { unit: 'PIXELS', value: s.lh };
    if (s.wrap) { t.textAutoResize = 'HEIGHT'; t.resize(parent.width, t.height); t.x = 0; t.y = s.y + (s.h - t.height) / 2; }
    else { t.textAutoResize = 'WIDTH_AND_HEIGHT'; if (parent.layoutMode === 'NONE') { t.x = s.x + (s.w - t.width) / 2; t.y = s.y + (s.h - t.height) / 2; } }
    return t;
  }
  const f = figma.createFrame();
  parent.appendChild(f);
  f.name = s.name;
  f.resize(Math.max(0.01, s.w), Math.max(0.01, s.h));
  f.x = s.x; f.y = s.y;
  f.fills = s.fill ? [P(s.fill)] : [];
  f.clipsContent = !!s.clip;
  if (s.r) f.cornerRadius = s.r;
  if (s.op !== undefined && s.op < 1) f.opacity = s.op;
  if (s.stroke) { f.strokes = [P(s.stroke.c)]; f.strokeWeight = s.stroke.w; f.strokeAlign = s.stroke.align; }
  if (s.fx && s.fx.length) f.effects = s.fx.map((e) => ({ type: 'DROP_SHADOW', color: e.c, offset: { x: e.x, y: e.y }, radius: e.r, spread: e.s || 0, visible: true, blendMode: 'NORMAL', showShadowBehindNode: false }));
  const kids = s.kids || [];
  // a chip: one label centred in its own box
  if ((s.fill || s.stroke) && kids.length === 1 && kids[0].k === 'text') {
    f.layoutMode = 'HORIZONTAL'; f.primaryAxisAlignItems = 'CENTER'; f.counterAxisAlignItems = 'CENTER';
    f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED';
  }
  for (const k of kids) build(k, f);
  return f;
}
