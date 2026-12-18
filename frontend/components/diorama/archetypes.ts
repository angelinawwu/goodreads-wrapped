import { ARCHETYPE_NAMES, type ArchetypeId } from '@/lib/wrapped/archetype';
import { ease } from './anim';
import { matchTemplate } from './match';
import { newLayer, uid, type Layer, type Project, type ShapeId, type WindowKit, type WindowLayer, type WindowSlot, type WindowTemplate } from './model';

/**
 * Archetype scenes: the "you are the ___" screen shows a little diorama made
 * for the reader's archetype, full screen. Each scene is built exactly like a
 * genre window's (windows.ts): paper and cut pieces standing at depths behind
 * the frame, lit as a box, with idle loops and a look that tilts. The only
 * difference is the window: it's the whole frame, with no page over it, so
 * "stepping in" is the reveal, a slow push into the scene as it arrives,
 * with each layer free to move to its own resting place on the way.
 *
 * A scene stands for one archetype (its `genres` hold the archetype's id),
 * so the same matching picks it: `{archetypeId}` from the story finds it.
 */

export const ARCHETYPES = (Object.keys(ARCHETYPE_NAMES) as ArchetypeId[]).map((id) => ({ id, name: ARCHETYPE_NAMES[id] }));

export const nameOfArchetype = (id: string) => ARCHETYPE_NAMES[id as ArchetypeId] ?? id;

/** The scene's window: the whole frame */
export const FULL_FRAME: WindowSlot = { x: 0.5, y: 0.5, w: 1, h: 1 };

export const newSceneKit = (): WindowKit => ({ paper: '#1d1a16', slots: [FULL_FRAME], templates: [], fullShadow: true });

/** The book's archetype scenes, always seen through the whole frame */
export const sceneKitOf = (p: Pick<Project, 'archetypes'>): WindowKit => (p.archetypes ? { ...p.archetypes, slots: [FULL_FRAME] } : newSceneKit());

/** The scene for an archetype id: its own, else the one for any archetype without one */
export const sceneFor = (kit: WindowKit, archetypeId: string) => matchTemplate(kit, archetypeId);

/** A layer is the reader's archetype scene, rather than the genre windows */
export const isScene = (l: Pick<Layer, 'source'>) => l.source.kind === 'windows' && l.source.scene === 'archetype';

/* --------------------------------------------------------------- starters -- */

type Bit = [name: string, shape: ShapeId, w: number, h: number, color: string, x: number, y: number, z: number, extra?: Partial<WindowLayer>];

/** Starts this far below its place and rises into it as the scene arrives (resolved against its y below) */
const rise = (by: number): Partial<WindowLayer> => ({ inside: { y: by } });

/**
 * A first draft of each archetype's scene: its sky and a few paper shapes in
 * depth, so there's parallax to see straight away. Everything is meant to be
 * replaced with real pieces.
 */
const STARTERS: Record<ArchetypeId, { backdrop: string; bits: Bit[] }> = {
  'main-character': {
    backdrop: '#e9c46a',
    bits: [
      ['Spotlight', 'circle', 360, 360, '#fff3cf', 0, 120, -1400, rise(60)],
      ['Far hills', 'hill', 900, 360, '#c98b3a', 0, -260, -900],
      ['Stage', 'rect', 760, 420, '#7a2e2a', 0, -510, -400, rise(90)],
      ['Star', 'star', 90, 86, '#fffaf0', 0, 40, -250, { idle: { type: 'float', amount: 0.5, period: 5 } }],
    ],
  },
  villain: {
    backdrop: '#2a1420',
    bits: [
      ['Moon', 'circle', 300, 300, '#e8dcc8', 90, 260, -1500, rise(80)],
      ['Far crags', 'hill', 1000, 420, '#3b1a24', 0, -230, -1000],
      ['Tower', 'arch', 160, 520, '#120a10', -90, -160, -500, rise(120)],
      ['Near crags', 'hill', 760, 420, '#0c0609', 60, -470, -260],
    ],
  },
  rebel: {
    backdrop: '#c8553d',
    bits: [
      ['Sun', 'circle', 260, 260, '#f4d58d', -80, 220, -1400],
      ['Far ridge', 'hill', 900, 380, '#8c2f20', 0, -250, -900],
      ['Spark', 'star', 120, 114, '#fffaf0', 70, 60, -500, { rotation: 18, idle: { type: 'flicker', amount: 0.5, period: 3 } }],
      ['Near ridge', 'hill', 760, 420, '#2b1410', -40, -480, -300, rise(80)],
    ],
  },
  mentor: {
    backdrop: '#33476b',
    bits: [
      ['Star', 'star', 70, 66, '#c99b3b', -100, 280, -1400, { idle: { type: 'flicker', amount: 0.4, period: 4 } }],
      ['Star', 'star', 50, 48, '#c99b3b', 120, 200, -1300, { idle: { type: 'flicker', amount: 0.4, period: 5 } }],
      ['Far hills', 'hill', 900, 380, '#22304d', 0, -260, -900],
      ['Doorway', 'arch', 200, 320, '#f4d58d', 0, -170, -500, rise(70)],
      ['Near hills', 'hill', 760, 420, '#141c2e', 50, -480, -280],
    ],
  },
  'hopeless-romantic': {
    backdrop: '#e8b4b8',
    bits: [
      ['Sun', 'circle', 280, 280, '#fbe3d6', 0, 180, -1400, rise(70)],
      ['Cloud', 'cloud', 300, 140, '#fffaf0', -110, 300, -900, { idle: { type: 'drift', amount: 0.5, period: 8 } }],
      ['Far hills', 'hill', 900, 360, '#c9737c', 0, -250, -800],
      ['Near hills', 'hill', 760, 420, '#8e3b4a', -60, -480, -300, rise(70)],
    ],
  },
  sidekick: {
    backdrop: '#b9c4c9',
    bits: [
      ['Big moon', 'circle', 280, 280, '#f4ecdc', -60, 220, -1400],
      ['Little moon', 'circle', 120, 120, '#f4ecdc', 120, 300, -1200, { idle: { type: 'bob', amount: 0.5, period: 4 } }],
      ['Far hills', 'hill', 900, 360, '#7e9184', 0, -260, -900],
      ['Near hills', 'hill', 760, 420, '#3f5243', 40, -480, -300, rise(70)],
    ],
  },
  'comic-relief': {
    backdrop: '#f2d16b',
    bits: [
      ['Cloud', 'cloud', 300, 140, '#fffaf0', 90, 280, -1200, { idle: { type: 'bob', amount: 0.6, period: 3 } }],
      ['Star', 'star', 110, 104, '#c8553d', -90, 140, -800, { rotation: -14, idle: { type: 'sway', amount: 0.7, period: 2.5 } }],
      ['Far hills', 'hill', 900, 360, '#d39b3a', 0, -260, -900],
      ['Waves', 'wave', 760, 360, '#33476b', 0, -490, -300, { ...rise(90), idle: { type: 'sway', amount: 0.4, period: 3 } }],
    ],
  },
  adventurer: {
    backdrop: '#9fc3c9',
    bits: [
      ['Sun', 'circle', 220, 220, '#f4ecdc', 110, 260, -1400],
      ['Mountains', 'hill', 1000, 460, '#5f7d86', 0, -200, -1000],
      ['Cloud', 'cloud', 260, 120, '#fffaf0', -100, 120, -700, { idle: { type: 'drift', amount: 0.5, period: 9 } }],
      ['Sea', 'wave', 760, 380, '#33476b', 0, -490, -300, { ...rise(80), idle: { type: 'sway', amount: 0.3, period: 5 } }],
    ],
  },
  narrator: {
    backdrop: '#e9dcc0',
    bits: [
      ['Page', 'rect', 300, 400, '#fffaf0', -70, 90, -1200, { rotation: -6 }],
      ['Page', 'rect', 300, 400, '#f4ecdc', 60, 60, -800, { rotation: 5, ...rise(50) }],
      ['Quill', 'arch', 60, 300, '#1d1a16', 80, -90, -400, { rotation: 22, idle: { type: 'sway', amount: 0.4, period: 4 } }],
      ['Desk', 'rect', 760, 380, '#7a5a3a', 0, -510, -280, rise(60)],
    ],
  },
  everyman: {
    backdrop: '#d8c7a3',
    bits: [
      ['Sun', 'circle', 240, 240, '#fffaf0', -80, 230, -1400],
      ['Cloud', 'cloud', 260, 120, '#fffaf0', 100, 280, -1000, { idle: { type: 'drift', amount: 0.4, period: 10 } }],
      ['Far hills', 'hill', 900, 360, '#8c9670', 0, -260, -900],
      ['Near hills', 'hill', 760, 420, '#55613f', 50, -480, -300, rise(70)],
    ],
  },
  'blank-page': {
    backdrop: '#f4ecdc',
    bits: [
      ['Blank page', 'rect', 300, 400, '#fffaf0', 0, 60, -900, rise(60)],
      ['Star', 'star', 70, 66, '#c99b3b', 90, 250, -600, { idle: { type: 'flicker', amount: 0.4, period: 4 } }],
    ],
  },
};

/** A new scene for an archetype, from its starter */
export function newArchetypeScene(id: ArchetypeId): WindowTemplate {
  const { backdrop, bits } = STARTERS[id] ?? STARTERS.everyman;
  return {
    id: uid('w_'),
    name: ARCHETYPE_NAMES[id] ?? id,
    genres: [id],
    shape: 'pane',
    backdrop,
    layers: bits.map(([name, shape, w, h, color, x, y, z, extra]) => {
      const by = extra?.inside?.y;
      const l: WindowLayer = newLayer({ name, source: { kind: 'paper', w, h, color, shape, edge: 'deckle' }, x, y, z, shadow: 1, softness: 0.2, ...extra });
      // Its y is where it comes to rest: it starts lower
      if (by !== undefined) Object.assign(l, { y: y - by, inside: { y } });
      return l;
    }),
    enter: { duration: 2.4, ease: { id: 'out-quart' }, zoom: 1.12, pan: { x: 0, y: 0 } },
  };
}

/* ----------------------------------------------------------------- reveal -- */

/**
 * How far a scene has revealed at time t, eased, 0–1: from the moment the
 * camera arrives on its screen, over the scene's duration (or the screen's
 * rest, if that's shorter, so it always finishes before you move on).
 */
export function revealAt(project: Pick<Project, 'screens'>, layer: Layer, template: WindowTemplate | null, t: number) {
  if (!template || !layer.screen) return 0;
  const screen = project.screens.find((s) => s.id === layer.screen);
  if (!screen) return 0;
  const span = Math.max(0.05, screen.hold > 0 ? Math.min(template.enter.duration, screen.hold) : template.enter.duration);
  const raw = (t - screen.t) / span;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return ease(template.enter.ease, raw);
}
