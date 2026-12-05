import type { Screen, Sheet } from './model';

/**
 * The library: every design system's screens in one place, grouped by
 * system and by beat (the slide of the story a screen tells), so takes of
 * the same beat can be compared side by side and their pieces clipped.
 *
 * A system is read off a screen's name, "Beat · System · what it shows".
 * Screens that don't follow it are the user's own, under "Mine".
 */

export const MINE = 'Mine';

export type Source = 'doc' | 'code' | 'archive';

export type Take = {
  /** Unique across the library: a screen id, prefixed for anything not in the document */
  key: string;
  screen: Screen;
  system: string;
  /** The story slide it tells, normalized so systems line up ("Cover" is a Hook) */
  beat: string;
  /** What this take shows, the third part of its name */
  title: string;
  source: Source;
};

export type Kit = {
  /** Paper colors by how much of the work they cover, largest first */
  papers: { hex: string; share: number }[];
  /** Ink colors on printed and pressed marks */
  inks: string[];
  /** Font ids by how often they're set */
  fonts: string[];
  textures: string[];
  edges: string[];
  /** Shape ids the system cuts with or cuts its paper to */
  shapes: string[];
};

export type System = {
  name: string;
  /** Where its screens come from: still in the document, drawn in code, or retired to the archive */
  source: Source;
  /** The paper that stands for it: its most used ground */
  swatch: string;
  takes: Take[];
  kit: Kit;
  blurb: string;
};

/** Brand concepts, in the order they were made, with a line on what each is about. */
const KNOWN: Record<string, { blurb: string; order: number }> = {
  Nouveau: { order: 0, blurb: 'Carved arches, lancets and portholes. The year read through stone and stained glass.' },
  Cloth: { order: 1, blurb: 'Bookcloth covers, pasted labels and gilt plates. Cloth redrafts Bindery.' },
  Folio: { order: 2, blurb: 'Envelopes, tags, stamps and doilies. Folio redrafts Herbarium.' },
  Commonplace: { order: 3, blurb: 'A commonplace book: slips, lace and cuttings pasted onto bookcloth.' },
  Herbarium: { order: 4, blurb: 'Pressed specimens, seed packets and luggage tags. Retired for Folio.' },
  Bindery: { order: 5, blurb: 'Catalogue cards, ribbon markers and leaning piles. Retired for Cloth.' },
  [MINE]: { order: 6, blurb: 'Your own screens: the final designs, made from pieces of the rest.' },
};

/** Different names systems gave the same beat. */
const BEAT_ALIASES: Record<string, string> = {
  Cover: 'Hook',
  Rating: 'Ratings',
  'Average rating': 'Ratings',
  'How tall': 'Pages',
};

const parse = (name: string) => {
  const [beat, system, ...rest] = name.split(' · ');
  if (!system) return null;
  return { beat: BEAT_ALIASES[beat] ?? beat, system, title: rest.join(' · ') };
};

export function takeFromDoc(screen: Screen): Take {
  const p = parse(screen.name);
  // A copy of a system's screen is the user's now: it's in Mine, still filed under its beat
  if (p && !/\bcopy\b/.test(p.title)) return { key: screen.id, screen, system: p.system, beat: p.beat, title: p.title, source: 'doc' };
  const slide = screen.story?.slide;
  const beat = p?.beat ?? (slide && (BEAT_ALIASES[slide] ?? slide)) ?? BEAT_ALIASES[screen.name] ?? (screen.id === 'home' ? 'Home' : '');
  return { key: screen.id, screen, system: MINE, beat, title: p ? `${p.title} (${p.system})` : screen.name, source: 'doc' };
}

export function takeFromOutside(screen: Screen, system: string, source: Source, prefix: string): Take {
  const p = parse(screen.name);
  const beat = p?.beat ?? BEAT_ALIASES[screen.name] ?? screen.name;
  return { key: `${prefix}:${screen.id}`, screen, system: p?.system ?? system, beat, title: p?.title ?? screen.name, source };
}

const tally = <T extends string>(list: T[]) => {
  const m = new Map<T, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

/** Reads a system's materials off its screens: which papers, inks, faces and shapes it actually uses. */
export function kitOf(takes: Take[]): Kit {
  const area = new Map<string, number>();
  const inks: string[] = [];
  const fonts: string[] = [];
  const textures: string[] = [];
  const edges: string[] = [];
  const shapes: string[] = [];
  let total = 0;
  for (const { screen } of takes) {
    screen.sheets.forEach((s, i) => {
      if (s.hidden) return;
      // The ground under everything counts once, not by its full-bleed area, or it would drown out every paper on it
      const a = i === 0 && s.w >= screen.width * 0.9 ? (screen.width * screen.height) / 4 : s.w * s.h * s.opacity;
      const hex = s.color.toLowerCase();
      area.set(hex, (area.get(hex) ?? 0) + a);
      total += a;
      textures.push(s.texture);
      edges.push(s.edge);
      if (s.outline) shapes.push(s.outline);
      for (const m of s.marks) {
        if (m.hidden) continue;
        if (m.mode !== 'cut') inks.push(m.ink.toLowerCase());
        if (m.type === 'text') {
          fonts.push(m.font);
          for (const sp of m.spans ?? []) if (sp.font) fonts.push(sp.font);
        } else shapes.push(m.shape);
      }
    });
  }
  const papers = [...area.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([hex, a]) => ({ hex, share: a / (total || 1) }));
  const top = <T extends string>(l: T[], n: number) => tally(l).slice(0, n).map(([x]) => x);
  return { papers, inks: top(inks, 8), fonts: top(fonts, 6), textures: top(textures, 6), edges: top(edges, 3), shapes: top(shapes, 16) };
}

const lightness = (hex: string) => {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

/** The paper that says most about a system: its most used one with some color in it, not the black table or the white slips. */
const swatchOf = (kit: Kit) => kit.papers.find((p) => lightness(p.hex) > 0.16 && lightness(p.hex) < 0.86)?.hex ?? kit.papers[0]?.hex ?? '#444';

export function buildSystems(takes: Take[]): System[] {
  const by = new Map<string, Take[]>();
  for (const t of takes) by.set(t.system, [...(by.get(t.system) ?? []), t]);
  return [...by.entries()]
    .map(([name, list]) => {
      const kit = kitOf(list);
      return { name, source: list[0].source, swatch: swatchOf(kit), takes: list, kit, blurb: KNOWN[name]?.blurb ?? '' };
    })
    .sort((a, b) => (KNOWN[a.name]?.order ?? 5.5) - (KNOWN[b.name]?.order ?? 5.5) || a.name.localeCompare(b.name));
}

/** Beats in story order: as the document lists them first, then any only other sources have. */
export function beatOrder(takes: Take[]): string[] {
  const out: string[] = [];
  for (const t of takes) if (t.beat && !out.includes(t.beat)) out.push(t.beat);
  return out;
}

/* -------------------------------------------------------------- clippings -- */

/**
 * A piece kept from a system to use later: one sheet, or several kept
 * together as they were arranged. Sheets keep their place on the source
 * screen, so pasting puts them back where they sat.
 */
export type Clipping = {
  id: string;
  name: string;
  sheets: Sheet[];
  from: { system: string; screen: string; title: string };
  /** The source screen's size, to place the pieces on a screen of another size */
  width: number;
  height: number;
  background: string;
};

/** The box the clipped pieces fill, unrotated, for framing a thumbnail. */
export function boundsOf(sheets: Sheet[]) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of sheets) {
    const r = (s.rotation * Math.PI) / 180;
    const hw = (Math.abs(Math.cos(r)) * s.w + Math.abs(Math.sin(r)) * s.h) / 2;
    const hh = (Math.abs(Math.sin(r)) * s.w + Math.abs(Math.cos(r)) * s.h) / 2;
    x0 = Math.min(x0, s.x - hw);
    y0 = Math.min(y0, s.y - hh);
    x1 = Math.max(x1, s.x + hw);
    y1 = Math.max(y1, s.y + hh);
  }
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}
