// Runtime for shapes.js loaders. Expects `W` = { x, y, order, cats: [{ title, note, items: [{ name, label, desc, w, h, svg, tones }] }] }.
// Builds (or extends) the "Cutout Shapes" section on the current page: one frame per category, each a wrapping
// grid of captioned components. Every path is a live vector with its fill bound to ink/Charcoal; sheer tones
// are `· sheer n` vectors under the `· solid` one, with their opacity on the fill.
const page = figma.currentPage;
await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
await figma.loadFontAsync({ family: 'Inter', style: 'Semi Bold' });
const col = (await figma.variables.getLocalVariableCollectionsAsync()).find((c) => c.name === 'Cutout');
const ink = (await figma.variables.getLocalVariablesAsync('COLOR')).find((v) => v.name === 'ink/Charcoal' && v.variableCollectionId === col.id);
// Binding the colour drops the paint's opacity, so it goes back on afterwards
const paint = (opacity) => ({ ...figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: { r: 0.12, g: 0.11, b: 0.1 } }, 'color', ink), opacity });
const GRID = 3600;

let sec = page.children.find((n) => n.type === 'SECTION' && n.name === 'Cutout Shapes');
if (!sec) {
  sec = figma.createSection();
  sec.name = 'Cutout Shapes';
  sec.x = W.x;
  sec.y = W.y;
  sec.fills = [{ type: 'SOLID', color: { r: 0.96, g: 0.94, b: 0.9 } }];
  sec.resizeWithoutConstraints(GRID + 400, 400);
}

const text = (chars, size, style, color = 0.12) => {
  const t = figma.createText();
  t.fontName = { family: 'Inter', style };
  t.fontSize = size;
  t.characters = chars;
  t.fills = [{ type: 'SOLID', color: { r: color, g: color, b: color } }];
  return t;
};

function category(c) {
  let f = sec.children.find((n) => n.type === 'FRAME' && n.name === c.title);
  if (f) return f.findOne((n) => n.name === 'Grid');
  f = figma.createFrame();
  f.name = c.title;
  sec.appendChild(f);
  f.layoutMode = 'VERTICAL';
  f.primaryAxisSizingMode = 'AUTO';
  f.counterAxisSizingMode = 'AUTO';
  f.paddingTop = f.paddingBottom = f.paddingLeft = f.paddingRight = 64;
  f.itemSpacing = 16;
  f.fills = [{ type: 'SOLID', color: { r: 0.99, g: 0.98, b: 0.96 } }];
  f.cornerRadius = 8;
  f.appendChild(text(c.title, 56, 'Semi Bold'));
  if (c.note) {
    const n = text(c.note, 22, 'Regular', 0.42);
    f.appendChild(n);
    n.textAutoResize = 'HEIGHT';
    n.resize(GRID, n.height);
  }
  const g = figma.createFrame();
  g.name = 'Grid';
  f.appendChild(g);
  g.layoutMode = 'HORIZONTAL';
  g.layoutWrap = 'WRAP';
  g.primaryAxisSizingMode = 'FIXED';
  g.counterAxisSizingMode = 'AUTO';
  g.resize(GRID, 100);
  g.itemSpacing = 48;
  g.counterAxisSpacing = 56;
  g.fills = [];
  g.paddingTop = 32;
  return g;
}

const made = [];
for (const c of W.cats) {
  const grid = category(c);
  for (const it of c.items) {
    const fr = figma.createNodeFromSvg(it.svg);
    const comp = figma.createComponent();
    comp.name = it.name;
    comp.description = it.desc;
    comp.resizeWithoutConstraints(it.w, it.h);
    comp.fills = [];
    comp.clipsContent = false;
    const vecs = fr.findAll((n) => n.type === 'VECTOR');
    const ox = fr.absoluteTransform[0][2];
    const oy = fr.absoluteTransform[1][2];
    vecs.forEach((v, i) => {
      const x = v.absoluteTransform[0][2] - ox;
      const y = v.absoluteTransform[1][2] - oy;
      comp.appendChild(v);
      v.x = x;
      v.y = y;
      const tone = i < it.tones.length ? it.tones[i] : null;
      v.name = tone == null ? '· solid' : `· sheer ${i + 1}`;
      v.fills = [paint(tone == null ? 1 : tone)];
      v.strokes = [];
      v.constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
    });
    fr.remove();
    const cell = figma.createFrame();
    cell.name = it.label;
    grid.appendChild(cell);
    cell.layoutMode = 'VERTICAL';
    cell.primaryAxisSizingMode = 'AUTO';
    cell.counterAxisSizingMode = 'AUTO';
    cell.counterAxisAlignItems = 'CENTER';
    cell.itemSpacing = 14;
    cell.fills = [];
    cell.appendChild(comp);
    cell.appendChild(text(it.label, 18, 'Regular', 0.36));
    made.push(comp.id);
  }
}

// Stack the category frames in library order and fit the section around them
let y = 120;
const frames = W.order.map((t) => sec.children.find((n) => n.type === 'FRAME' && n.name === t)).filter(Boolean);
for (const f of frames) {
  f.x = 120;
  f.y = y;
  y += f.height + 120;
}
sec.resizeWithoutConstraints(Math.max(...frames.map((f) => f.width)) + 240, y);
return { section: sec.id, made: made.length, first: made[0], cats: W.cats.map((c) => c.title) };
