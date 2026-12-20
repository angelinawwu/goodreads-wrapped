import { clamp, ease } from './anim';
import { matchTemplate, windowTemplates } from './match';
import type { Layer, Project, WindowKit, WindowSlot } from './model';
import { bookFor, coverOf, holeFor, kitOf, spreadKit, type SlotView } from './windows';

/**
 * Genre bars: the screen after the top genre's, where the camera zooms back
 * out of that genre's scene and it turns out to be the top bar of a chart.
 * The page is the genre windows' page with the reader's top five genres torn
 * through it as horizontal bars, stacked, each as long as its genre's share
 * and showing that genre's window scene, so the chart is the same little
 * worlds as the quiz, laid out flat.
 *
 * The bars are holes on the same windows page renderer (windows.ts), all torn
 * as panes. The top three show exactly the scenes the quiz's windows did.
 */

/** Bars at most: the story counts the top five genres */
export const BAR_COUNT = 5;

/** Layout, as fractions of the frame: the first bar's middle, the step between bars, each bar's height */
export const BAR_TOP = 0.3;
export const BAR_PITCH = 0.148;
export const BAR_H = 0.082;
/** The bars' shared left edge, and the top bar's length */
export const BAR_LEFT = 0.07;
export const BAR_MAX = 0.86;
/** The shortest a bar gets, as a share of the longest, so a small genre's scene still reads */
const BAR_MIN = 0.22;

/** A layer is the genre bars page */
export const isBars = (l: Pick<Layer, 'source'>) => l.source.kind === 'windows' && l.source.scene === 'bars';

/** Each bar's place on the page, left-aligned, the longest for the biggest share */
export function barSlots(shares: number[]): WindowSlot[] {
  const top = Math.max(1e-6, ...shares);
  return shares.map((share, i) => {
    const w = BAR_MAX * clamp(share / top, BAR_MIN, 1);
    return { x: BAR_LEFT + w / 2, y: BAR_TOP + i * BAR_PITCH, w, h: BAR_H };
  });
}

const share = (s: string | undefined) => {
  const v = parseFloat((s ?? '').replace(/,/g, ''));
  return Number.isFinite(v) ? Math.max(0, v) : 0;
};

/** The reader's genres in order, up to the bar count, stopping at the first gap */
function genresOf(sample: Record<string, string>) {
  const genres: string[] = [];
  for (let n = 1; n <= BAR_COUNT; n++) {
    const g = (sample[`genre${n}`] ?? '').trim();
    if (!g) break;
    genres.push(g);
  }
  return genres;
}

/** Each bar's settled length, as a fraction of the frame */
export const barWidths = (sample: Record<string, string>) => barSlots(genresOf(sample).map((_, i) => share(sample[`genre${i + 1}Pct`]))).map((s) => s.w);

/**
 * What the bars page shows for a reader: its kit (the windows kit with a slot
 * per bar), each bar's scene, and the scale the top genre's scene was seen at
 * once stepped into on the quiz, for the zoom out to start from.
 */
export function barsScene(project: Pick<Project, 'windows' | 'cutouts' | 'assets' | 'sample'>, sample: Record<string, string>, W: number, H: number, inner = 1) {
  const kit = kitOf(project);
  const genres = genresOf(sample);
  // The quiz's own picks for its windows, so each scene is the one the reader already met
  const quiz = windowTemplates(kit, genres.slice(0, kit.slots.length));
  const templates = genres.map((g, i) => (i < quiz.length ? quiz[i] : matchTemplate(kit, g)));
  const barKit: WindowKit = { ...kit, slots: barSlots(genres.map((_, i) => share(sample[`genre${i + 1}Pct`]))) };
  const slots: SlotView[] = genres.map((genre, i) => ({ template: templates[i], genre, book: bookFor(project, genre, sample[`genre${i + 1}Pct`] ?? '') }));
  const top = templates[0];
  // On a widened sheet the quiz's top window is where it was, a smaller share of the wider page
  const first = spreadKit(kit, inner).slots[0];
  const insideKp = top && first ? coverOf(holeFor(top.shape, first, 0), W, H) * Math.max(1, top.enter.zoom) : undefined;
  return { kit: barKit, slots, insideKp };
}

/**
 * How far into the top bar the camera is at time t, eased, 1 (inside the
 * top genre's scene) to 0 (the whole page): across the travel to the bars'
 * own screen, when that travel is a window, and out from then on.
 */
export function zoomOutAt(project: Pick<Project, 'screens'>, layer: Layer, t: number) {
  if (!isBars(layer) || !layer.screen) return 0;
  const screens = project.screens;
  const i = screens.findIndex((x) => x.id === layer.screen);
  const from = screens[i - 1], to = screens[i];
  if (!from || to?.travel.mode !== 'window') return 0;
  const start = from.t + from.hold;
  if (t <= start) return 1;
  if (t >= to.t) return 0;
  return 1 - clamp(ease(to.travel.ease, (t - start) / Math.max(1e-4, to.t - start)), 0, 1);
}

/** The shortest a bar starts at, as a share of its settled length */
const GROW_FROM = 0.08;
/** When the bars start growing, as a share of the travel onto their screen (the zoom out is mostly done by then) */
const GROW_START = 0.55;
/** Seconds after landing that the last bar reaches its length */
const GROW_AFTER = 0.5;
/** Seconds between one bar starting to grow and the next */
const GROW_STAGGER = 0.06;

/**
 * The bars, before they settle, as times their settled length: each grows
 * out from short to its share, one after another, easing out as it arrives,
 * from late in the travel onto their screen to just after it lands. The top
 * genre's bar is the window the camera pulls back out of, so it stays full.
 * Null once they've settled (and before they start).
 */
export function jostleAt(project: Pick<Project, 'screens'>, layer: Layer, t: number, widths: number[]): number[] | null {
  if (!isBars(layer) || !layer.screen) return null;
  const screens = project.screens;
  const i = screens.findIndex((x) => x.id === layer.screen);
  const from = screens[i - 1], to = screens[i];
  if (!from || !to) return null;
  const start = from.t + from.hold;
  const g0 = start + (to.t - start) * GROW_START;
  const n = widths.length;
  const dur = Math.max(0.2, to.t + GROW_AFTER - g0 - GROW_STAGGER * Math.max(0, n - 2));
  if (t <= start || t >= to.t + GROW_AFTER) return null;
  return widths.map((_, j) => {
    if (j === 0) return 1;
    const q = clamp((t - g0 - GROW_STAGGER * (j - 1)) / dur, 0, 1);
    // ease-out-cubic
    const e = 1 - Math.pow(1 - q, 3);
    return GROW_FROM + (1 - GROW_FROM) * e;
  });
}
