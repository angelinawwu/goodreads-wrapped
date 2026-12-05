import { TRANSITION, type Idle, type Motion, type Screen, type Sheet, type Way } from './model';

/**
 * The story's motion, worked out from the screens. Sheets travel on and off
 * the table along a side; a sheet set to 'stay' is carried over from the
 * screen before and glides into its new place. While a screen shows, each
 * sheet can keep up a small idle loop.
 */

export const IDLES: { value: Idle; label: string; title: string }[] = [
  { value: 'none', label: 'Still', title: 'Lies flat' },
  { value: 'sway', label: 'Sway', title: 'Rocks a little about its center, like a hung card' },
  { value: 'float', label: 'Float', title: 'Rises and settles, as if on a draught' },
  { value: 'breathe', label: 'Breathe', title: 'Swells and eases, very slightly' },
  { value: 'drift', label: 'Drift', title: 'Slides side to side' },
  { value: 'flutter', label: 'Flutter', title: 'Quick small tremble, like a loose leaf' },
  { value: 'turn', label: 'Turn', title: 'Spins slowly all the way round' },
];

/** Default loop length per idle, in seconds */
export const IDLE_PERIOD: Record<Idle, number> = { none: 0, sway: 7, float: 6, breathe: 5, drift: 9, flutter: 2.6, turn: 60 };

export const motionOf = (s: Sheet, screen: Screen): Required<Pick<Motion, 'enter' | 'exit'>> & Motion => {
  const t = screen.transition ?? TRANSITION;
  return { ...s.motion, enter: s.motion?.enter ?? t.enter, exit: s.motion?.exit ?? t.exit };
};

/** Half the sheet's reach from its center, whichever way it's turned. */
const reach = (s: Sheet) => Math.hypot(s.w, s.h) / 2;

/** How far to move a sheet so it sits just past the given side of a W × H table. */
export function offset(s: Sheet, way: Way, W: number, H: number) {
  const r = reach(s) + 40;
  switch (way) {
    case 'left':
      return { x: -(s.x + r), y: 0 };
    case 'right':
      return { x: W - s.x + r, y: 0 };
    case 'top':
      return { x: 0, y: -(s.y + r) };
    case 'bottom':
      return { x: 0, y: H - s.y + r };
  }
}

export const opposite = (w: Way): Way => ({ left: 'right', right: 'left', top: 'bottom', bottom: 'top' })[w] as Way;

/** The transform that puts `s` where `from` sat, for a sheet carried over between screens. */
export function carry(from: Sheet, s: Sheet) {
  const sx = from.w / s.w;
  const sy = from.h / s.h;
  return `translate(${from.x - s.x}px, ${from.y - s.y}px) rotate(${from.rotation - s.rotation}deg) scale(${sx}, ${sy})`;
}

export const REST = 'translate(0px, 0px) rotate(0deg) scale(1, 1)';
export const shift = (p: { x: number; y: number }) => `translate(${p.x}px, ${p.y}px) rotate(0deg) scale(1, 1)`;

/* --------------------------------------------------------------- story -- */

export type Slide = { slide: string; takes: Screen[] };

/** The story's slides in list order; each lists its takes. Screens with no slide play as one-take slides of their own. */
export function slidesOf(screens: Screen[]): Slide[] {
  const keys = screens.filter((s) => !s.between);
  const told = keys.some((s) => s.story);
  const out: Slide[] = [];
  for (const sc of keys) {
    if (told && !sc.story) continue;
    const name = sc.story?.slide ?? sc.name;
    const hit = out.find((x) => x.slide === name);
    if (hit) hit.takes.push(sc);
    else out.push({ slide: name, takes: [sc] });
  }
  return out;
}

/** Every take name in the story, in first-seen order: the directions a whole story can be played in. */
export const takesOf = (slides: Slide[]) => [...new Set(slides.flatMap((s) => s.takes.map((t) => t.story?.take ?? '')))].filter(Boolean);
