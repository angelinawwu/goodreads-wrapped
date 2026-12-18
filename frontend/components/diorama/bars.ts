import { clamp, ease } from './anim';
import { matchTemplate, windowTemplates } from './match';
import type { Layer, Project, WindowKit, WindowSlot } from './model';
import { bookFor, coverOf, holeFor, kitOf, type SlotView } from './windows';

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
export function barsScene(project: Pick<Project, 'windows' | 'cutouts' | 'assets' | 'sample'>, sample: Record<string, string>, W: number, H: number) {
  const kit = kitOf(project);
  const genres = genresOf(sample);
  // The quiz's own picks for its windows, so each scene is the one the reader already met
  const quiz = windowTemplates(kit, genres.slice(0, kit.slots.length));
  const templates = genres.map((g, i) => (i < quiz.length ? quiz[i] : matchTemplate(kit, g)));
  const barKit: WindowKit = { ...kit, slots: barSlots(genres.map((_, i) => share(sample[`genre${i + 1}Pct`]))) };
  const slots: SlotView[] = genres.map((genre, i) => ({ template: templates[i], genre, book: bookFor(project, genre, sample[`genre${i + 1}Pct`] ?? '') }));
  const top = templates[0];
  const insideKp = top && kit.slots[0] ? coverOf(holeFor(top.shape, kit.slots[0], 0), W, H) * Math.max(1, top.enter.zoom) : undefined;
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

/** How far a bar swings at most, as a share of its own length */
const JOSTLE_AMP = 0.14;
/** The longest any bar may reach while jostling, as a fraction of the frame from the bars' left edge */
const JOSTLE_REACH = 0.9 - BAR_LEFT;

/**
 * The bars, before they settle, as times their settled length. They move
 * across the travel onto their screen, from the moment it starts (when the
 * bars first come into view) to the moment it lands, and are still from
 * then on: each grows and shrinks a little against the others, like a count
 * still coming in, then rests on its share. Null while they're still.
 *
 * Each bar sways on one slow sine of its own, about one swing across the
 * travel, so no two move in step, under a p²(1 − p)² envelope that rises
 * from and falls back to nothing with zero slope at both ends: the bars
 * leave and reach their lengths without a jolt in speed. The swing is
 * centred so a bar never grows past the frame; the longest has no room, so
 * it only dips and comes back.
 */
export function jostleAt(project: Pick<Project, 'screens'>, layer: Layer, t: number, widths: number[]): number[] | null {
  if (!isBars(layer) || !layer.screen) return null;
  const screens = project.screens;
  const i = screens.findIndex((x) => x.id === layer.screen);
  const from = screens[i - 1], to = screens[i];
  if (!from || !to) return null;
  const start = from.t + from.hold;
  if (t <= start || t >= to.t) return null;
  const p = (t - start) / Math.max(1e-4, to.t - start);
  const env = 16 * p * p * (1 - p) * (1 - p);
  return widths.map((w, j) => {
    // Between 0.8 and 1.4 swings across the travel, each bar starting at its own point in it
    const cycles = 0.8 + ((j * 0.23) % 0.6);
    const sway = Math.sin(2 * Math.PI * cycles * p + j * 1.9);
    const up = clamp(JOSTLE_REACH / Math.max(1e-6, w) - 1, 0, JOSTLE_AMP), down = JOSTLE_AMP;
    return 1 + env * ((up - down) / 2 + ((up + down) / 2) * sway);
  });
}
