export type PrintStyle = 'receipt' | 'ticker' | 'blank';
export type Typeface = 'mono' | 'serif' | 'sans';

export interface PrintOptions {
  style: PrintStyle;
  text: string;
  typeface: Typeface;
  size: number;
  paper: string;
  ink: string;
  showThrough: number; // How much of the print reads through from the back
}

export interface Print {
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
  /** Tile length over strip width: the print repeats every `aspect` widths. */
  aspect: number;
}

const H = 320; // Pixels across the strip

/** Canvas can't read CSS variables, so resolve the fonts next/font loaded. */
function family(typeface: Typeface) {
  if (typeface === 'mono') return '"Courier New", Courier, monospace';
  const name = typeface === 'serif' ? '--font-serif' : '--font-sans';
  const resolved = getComputedStyle(document.body).getPropertyValue(name).trim();
  return resolved || (typeface === 'serif' ? 'Georgia, serif' : 'system-ui, sans-serif');
}

export function fontFor(options: PrintOptions, px: number, weight = 400) {
  return `${weight} ${Math.round(px)}px ${family(options.typeface)}`;
}

/** Letters as a 7×9 grid of printer dots, sampled from the real glyph. */
const COLS = 7;
const ROWS = 9;
const glyphCache = new Map<string, boolean[]>();

function dotGlyph(char: string): boolean[] {
  const cached = glyphCache.get(char);
  if (cached) return cached;
  const cell = 12;
  const canvas = document.createElement('canvas');
  canvas.width = COLS * cell;
  canvas.height = ROWS * cell;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.font = `700 ${ROWS * cell * 1.32}px "Courier New", Courier, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(char, canvas.width / 2, canvas.height * 0.97);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const dots: boolean[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      let covered = 0;
      for (let y = 0; y < cell; y++)
        for (let x = 0; x < cell; x++) covered += data[((row * cell + y) * canvas.width + col * cell + x) * 4 + 3];
      dots.push(covered / (cell * cell * 255) > 0.3);
    }
  }
  glyphCache.set(char, dots);
  return dots;
}

function words(text: string, upper: boolean) {
  const list = (upper ? text.toUpperCase() : text).split(/\s+/).filter(Boolean);
  return list.length ? list : ['·'];
}

/**
 * The continuous printout from the reference photo: a dot-matrix initial, a stacked label
 * and a block of text, repeated down the strip. Lines run along the strip, as they
 * would come off a line printer.
 */
function layoutReceipt(ctx: CanvasRenderingContext2D, o: PrintOptions, maxWidth: number) {
  const upper = o.typeface === 'mono';
  const stream = words(o.text, upper);
  let w = 0;
  const next = () => stream[w++ % stream.length];

  const pad = H * 0.09;
  const inner = H - pad * 2;
  const glyphH = Math.min(inner, H * 0.6 * o.size);
  const cell = glyphH / ROWS;
  const body = Math.max(9, H * 0.06 * o.size);
  const leading = body * 1.12;
  const lines = Math.max(1, Math.floor(inner / leading));
  const column = body * 26;
  const labelSize = body * 1.08;

  const ops: (() => void)[] = [];
  let x = pad * 2;
  for (let section = 0; ; section++) {
    const initial = (stream[w % stream.length].match(/[A-Za-z0-9]/)?.[0] ?? 'A').toUpperCase();
    const label = [next(), next()];
    ctx.font = fontFor(o, labelSize, 700);
    const labelW = Math.max(...label.map((l) => ctx.measureText(l).width));
    const blockW = COLS * cell + pad + labelW + body * 1.6 + column;
    if (section > 0 && x + blockW + pad * 3 > maxWidth) break;

    const lineTexts: string[] = [];
    ctx.font = fontFor(o, body);
    for (let l = 0; l < lines; l++) {
      let line = '';
      for (;;) {
        const word = stream[w % stream.length];
        const candidate = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(candidate).width > column) break;
        line = candidate;
        w++;
        if (ctx.measureText(line).width > column) break;
      }
      lineTexts.push(line);
    }

    const at = x;
    ops.push(() => {
      const dots = dotGlyph(initial);
      const top = (H - glyphH) / 2;
      dots.forEach((on, i) => {
        if (!on) return;
        const dot = cell * 0.62;
        ctx.fillRect(at + (i % COLS) * cell + (cell - dot) / 2, top + Math.floor(i / COLS) * cell + (cell - dot) / 2, dot, dot);
      });
      let cx = at + COLS * cell + pad;
      ctx.font = fontFor(o, labelSize, 700);
      ctx.textBaseline = 'top';
      ctx.textAlign = 'right';
      label.forEach((l, i) => ctx.fillText(l, cx + labelW, pad + i * labelSize * 1.05));
      cx += labelW + body * 0.5;
      ctx.fillRect(cx, pad + labelSize * 0.2, body * 0.55, body * 0.55);
      cx += body * 1.1;
      ctx.textAlign = 'left';
      ctx.font = fontFor(o, body);
      lineTexts.forEach((line, i) => ctx.fillText(line, cx, pad + i * leading));
    });
    x += blockW + pad * 3;
  }
  return { width: Math.ceil(x), draw: () => ops.forEach((op) => op()) };
}

/** One line of large type running the length of the strip. */
function layoutTicker(ctx: CanvasRenderingContext2D, o: PrintOptions, maxWidth: number) {
  const text = (o.typeface === 'mono' ? o.text.toUpperCase() : o.text).trim() || ' ';
  let size = Math.min(H * 0.9, H * 0.58 * o.size);
  const weight = o.typeface === 'sans' ? 800 : o.typeface === 'serif' ? 500 : 700;
  const unit = `${text}   ·   `;
  ctx.font = fontFor(o, size, weight);
  let unitW = ctx.measureText(unit).width;
  if (unitW > maxWidth) {
    size *= maxWidth / unitW;
    ctx.font = fontFor(o, size, weight);
    unitW = ctx.measureText(unit).width;
  }
  const repeats = Math.max(1, Math.floor(maxWidth / unitW));
  return {
    width: Math.ceil(unitW * repeats),
    draw: () => {
      ctx.font = fontFor(o, size, weight);
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      for (let i = 0; i < repeats; i++) ctx.fillText(unit, i * unitW, H / 2 + size * 0.04);
    },
  };
}

function paper(ctx: CanvasRenderingContext2D, color: string, width: number) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, H);
  // A little tooth, so flat-lit paper doesn't read as plastic
  const grain = ctx.getImageData(0, 0, width, H);
  const d = grain.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 9;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  ctx.putImageData(grain, 0, 0);
}

export function drawPrint(o: PrintOptions, maxWidth: number): Print {
  const ink = document.createElement('canvas');
  const ictx = ink.getContext('2d')!;
  const layout =
    o.style === 'receipt'
      ? layoutReceipt(ictx, o, maxWidth)
      : o.style === 'ticker'
        ? layoutTicker(ictx, o, maxWidth)
        : { width: H * 8, draw: () => {} };

  const width = Math.min(layout.width, maxWidth);
  ink.width = width;
  ink.height = H;
  ictx.fillStyle = o.ink;
  layout.draw();

  const front = document.createElement('canvas');
  const back = document.createElement('canvas');
  for (const [canvas, alpha] of [
    [front, 0.94],
    [back, o.showThrough],
  ] as const) {
    canvas.width = width;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    paper(ctx, o.paper, width);
    ctx.globalAlpha = alpha;
    ctx.drawImage(ink, 0, 0);
  }
  return { front, back, aspect: width / H };
}
