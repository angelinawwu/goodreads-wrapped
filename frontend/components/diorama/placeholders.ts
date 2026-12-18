'use client';

import { toast } from 'sonner';
import { newLayer, newPage, newScreen, sortScreens, type Advance, type Layer, type Project, type Screen, type TextSource } from './model';
import { placeArchetypeLabels, placeArchetypeScene, TEXT_DEFAULT } from './place';
import { useStudio } from './store';

/**
 * Placeholder screens for the beats of the story (docs/storyboard.md) that
 * the book doesn't have yet: one rough page each, already bound to the
 * reader's data, so the whole story plays end to end while the real screens
 * get made. Each is a page turn onto its own blank page, off to the side of
 * everything else in the world, so it never shows through anything.
 *
 * A beat counts as made once any layer prints its line token (say
 * {pileLine}), or a screen has its placeholder's name.
 */

type Ink = 'dark' | 'light';

type Bit = (ctx: { cam: Screen['camera']; F: number; ink: string; at: (x: number, y: number, i: number) => Pick<Layer, 'x' | 'y' | 'z' | 'rotation'> }) => Layer[];

type Beat = {
  name: string;
  /** Tokens any of which, printed in the book, means the beat has a screen */
  marks: string[];
  ink: Ink;
  /** The story's show flag for it: its layers only draw for readers who get the beat */
  show?: string;
  advance?: Advance;
  hold?: number;
  bits: Bit;
};

const PAPER: Record<Ink, string> = { light: '#efe5d0', dark: '#1d1a16' };
const INK: Record<Ink, string> = { light: '#1d1a16', dark: '#f4ecdc' };

const text = (name: string, t: string, style: Partial<TextSource>, ink: string, pos: Pick<Layer, 'x' | 'y' | 'z' | 'rotation'>, screen: string, extra: Partial<Layer> = {}) =>
  newLayer({ name, source: { ...TEXT_DEFAULT, color: ink, ...style, text: t }, shadow: 0, screen, ...pos, ...extra });

const CAPTION: Partial<TextSource> = { size: 26, width: 320 };
const ASIDE: Partial<TextSource> = { size: 18, italic: true, width: 300 };
const NUMBER: Partial<TextSource> = { font: 'display', size: 120, weight: 900, width: 0, leading: 1 };

/** Line and aside, the shape most beats take */
const lines =
  (line: string, aside?: string, y = 0): Bit =>
  ({ ink, at }) => [text('Line', `{${line}}`, CAPTION, ink, at(0, y, 1), ''), ...(aside ? [text('Aside', `{${aside}}`, ASIDE, ink, at(0, y + 110, 2), '')] : [])];

const BEATS: Beat[] = [
  {
    name: '11 · All genres',
    marks: ['genresLine', 'genre4', 'genre5'],
    ink: 'light',
    show: 'showGenres',
    bits: (c) => [
      ...lines('genresLine', undefined, -250)(c),
      // A bar per genre, filled by its share (a third of the year fills it)
      ...[1, 2, 3, 4, 5].flatMap((n) => {
        const y = -110 + (n - 1) * 78;
        return [
          text(`Genre ${n}`, `{genre${n}}`, { size: 18, align: 'left', width: 260 }, c.ink, c.at(-20, y - 22, 10 + n), ''),
          newLayer({
            name: `Genre ${n} bar`,
            source: { kind: 'paper', w: 280, h: 22, color: ['#7a2e2a', '#33476b', '#5a6b3a', '#c99b3b', '#8c6d8f'][n - 1], shape: 'rect', edge: 'deckle' },
            pivot: 'left',
            fill: { token: `genre${n}Pct`, max: 34 },
            shadow: 0.6,
            screen: '',
            ...c.at(0, y + 8, 20 + n),
          }),
          text(`Genre ${n} %`, `{genre${n}Pct}%`, { size: 14, font: 'mono', width: 0 }, c.ink, c.at(165, y - 22, 30 + n), ''),
        ];
      }),
    ],
  },
  { name: '12 · Darker turn', marks: ['darkerLine'], ink: 'dark', show: 'showDarker', bits: lines('darkerLine') },
  {
    name: '13 · Want to read',
    marks: ['pileLine', 'wantToRead'],
    ink: 'dark',
    show: 'showPile',
    bits: (c) => [text('Pile', '{wantToRead}', NUMBER, c.ink, c.at(0, -150, 1), ''), ...lines('pileLine', 'pileAside', 20)(c)],
  },
  {
    name: '13b · Did not finish',
    marks: ['dnfLine'],
    ink: 'dark',
    show: 'showDnf',
    bits: (c) => [text('DNF', '{dnf}', NUMBER, c.ink, c.at(0, -150, 1), ''), ...lines('dnfLine', 'dnfAside', 20)(c)],
  },
  {
    name: '14 · Hot take',
    marks: ['hotTakeLine'],
    ink: 'dark',
    show: 'showHotTake',
    bits: (c) => [newLayer({ name: 'Hot take cover', source: { kind: 'cover', slot: 'hotTake' }, shadow: 1, screen: '', scale: 0.8, ...c.at(0, -170, 1) }), ...lines('hotTakeLine', 'hotTakeAside', 80)(c)],
  },
  { name: '15 · Real role', marks: ['roleLine'], ink: 'light', bits: lines('roleLine') },
  {
    name: '16 · Drumroll',
    marks: ['drumrollLine'],
    ink: 'dark',
    advance: 'hold',
    bits: (c) => [
      text('Line', '{drumrollLine}', CAPTION, c.ink, c.at(0, -300, 3), ''),
      newLayer({ name: 'Double doors', source: { kind: 'paper', w: 300, h: 420, color: '#7a2e2a', shape: 'arch', edge: 'deckle' }, shadow: 1, screen: '', ...c.at(0, 60, 1) }),
      newLayer({ name: 'Door seam', source: { kind: 'paper', w: 4, h: 380, color: '#1d1a16', shape: 'rect' }, shadow: 0, screen: '', ...c.at(0, 80, 2) }),
      text('Hold', 'press and hold', { size: 14, font: 'mono', width: 0, tracking: 120 }, c.ink, c.at(0, 340, 4), ''),
    ],
  },
  {
    name: '17 · Archetype',
    marks: ['archetype', 'archetypeLine'],
    ink: 'dark',
    // Long enough for the scene's reveal to finish
    hold: 3.4,
    // The scene and its labels are placed by place.ts (see build)
    bits: () => [],
  },
  {
    name: '18 · Summary',
    marks: ['summaryLine'],
    ink: 'light',
    bits: (c) => [
      text('Heading', 'your 2026, wrapped', { font: 'display', size: 34, weight: 700, width: 320 }, c.ink, c.at(0, -330, 1), ''),
      ...[1, 2, 3].map((n) => newLayer({ name: `Favourite ${n}`, source: { kind: 'cover', slot: `top${n}` }, shadow: 1, screen: '', scale: 0.42, ...c.at((n - 2) * 95, -170, 2 + n), rotation: (n - 2) * 6 })),
      text('Stats', '{books} books · {pages} pages\ntop author: {topAuthor}\ntop genre: {genre1}', { size: 18, width: 320, leading: 1.5 }, c.ink, c.at(0, 30, 6), ''),
      text('Archetype', 'you are {archetype}', { font: 'display', size: 26, weight: 700, italic: true, width: 320 }, c.ink, c.at(0, 160, 7), ''),
      text('Line', '{summaryLine}', ASIDE, c.ink, c.at(0, 260, 8), ''),
    ],
  },
];

/** Whether the book already has a screen for a beat */
function made(project: Project, beat: Beat) {
  if (project.screens.some((s) => s.name === beat.name)) return true;
  if (beat.name.startsWith('17') && project.layers.some((l) => l.source.kind === 'windows' && l.source.scene === 'archetype')) return true;
  return project.layers.some((l) => l.source.kind === 'text' && beat.marks.some((m) => (l.source as TextSource).text.includes(`{${m}}`)));
}

/** The beats still to make, in story order */
export const missingBeats = (project: Project) => BEATS.filter((b) => !made(project, b));

/** Adds a placeholder screen after the last one for each beat still to make. Undoes in one step. */
export function addPlaceholderScreens() {
  const st = useStudio.getState();
  const project = st.project;
  const todo = missingBeats(project);
  if (!todo.length) {
    toast('Every beat of the story has a screen already');
    return;
  }
  const F = project.focal;
  const screens = sortScreens(project.screens);
  const last = screens[screens.length - 1];
  // Clear of everything in the world, so nothing shows through
  const right = Math.max(0, ...project.layers.map((l) => l.x), ...screens.map((s) => s.camera.x));
  const x0 = right + project.frame.w * 6;
  let t = last ? last.t + last.hold + 1.6 : 0;
  const newScreens: Screen[] = [];
  const layers: Layer[] = [];
  todo.forEach((beat, i) => {
    const cam = { x: x0 + i * project.frame.w * 4, y: 0, z: 0, roll: 0 };
    const screen = newScreen({
      name: beat.name,
      t,
      hold: beat.hold ?? 2.6,
      camera: cam,
      advance: beat.advance,
      travel: { ...newScreen().travel, mode: 'page', page: { ...newPage(), paper: PAPER[beat.ink], wipe: true } },
    });
    t += screen.hold + 1.6;
    newScreens.push(screen);
    const ink = INK[beat.ink];
    // Frame px from the middle of the screen (y down), on its page, a hair apart so they stack in order
    const at = (x: number, y: number, k: number) => ({ x: cam.x + x, y: cam.y - y, z: cam.z - F * (1 - 0.0004 * k), rotation: 0 });
    // A beat this reader doesn't get stays a blank page (with its caption), until screens can be skipped
    const own: Layer[] = beat.bits({ cam, F, ink, at }).map((l) => ({ ...l, screen: screen.id, ...(beat.show ? { when: { token: beat.show, op: '>=' as const, value: 1 } } : {}) }));
    if (beat.name.startsWith('17')) own.push(placeArchetypeScene(project, screen), ...placeArchetypeLabels(project, screen));
    // Says what it stands in for, small and faint at the top
    own.push(text('Placeholder', `placeholder · ${beat.name}${beat.show ? ` · ${beat.show} = {${beat.show}}` : ''}`, { size: 12, font: 'mono', width: 340, tracking: 80 }, ink, at(0, -project.frame.h / 2 + 40, 50), screen.id, { opacity: 0.45 }));
    layers.push(...own);
  });
  st.edit((p) => ({ ...p, screens: sortScreens([...p.screens, ...newScreens]), layers: [...p.layers, ...layers] }));
  st.goToScreen(newScreens[0].id);
  toast.success(`Added ${todo.length} placeholder screen${todo.length === 1 ? '' : 's'}`, { description: todo.map((b) => b.name.split(' · ')[1]).join(', ') });
}
