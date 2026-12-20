/**
 * Diorama Studio: picture-book scenes you travel *into*.
 *
 * The whole book is one 3D world and one continuous camera move. Pieces cut
 * from old illustrations stand in that world as paper planes at different
 * depths; screens are moments on the timeline where the camera rests. Moving
 * between screens is a flight down the camera path, so every layer gets its
 * parallax for free, and deeper screens sit *behind* holes cut in the ones
 * before them.
 *
 * Units: world units are CSS px on the phone frame when a plane sits exactly
 * one focal distance (`focal`) in front of the camera. The camera looks down −z.
 */

export type Vec3 = { x: number; y: number; z: number };

/** An illustration to cut from: one of the library's plates, or something dropped in. */
export type Asset = {
  id: string;
  kind: 'plate' | 'upload';
  name: string;
  /** URL to load it from. Uploads are blob: URLs rebuilt from IndexedDB on load. */
  src: string;
  w: number;
  h: number;
};

/**
 * A piece cut from an asset. The mask lives at the asset's full resolution,
 * cropped to `bbox`; the visible piece is rebuilt from asset + mask whenever
 * it's needed, so only the mask is ever stored.
 */
export type Cutout = {
  id: string;
  name: string;
  assetId: string;
  /** Asset-pixel rectangle the mask covers */
  bbox: { x: number; y: number; w: number; h: number };
  /** Cropped alpha mask as a PNG data URL (grey = alpha) */
  mask: string;
  /** Bumped on every save so textures know to rebuild */
  rev: number;
  createdAt: number;
};

export type EaseId =
  | 'linear'
  | 'ease'
  | 'out-quad'
  | 'out-cubic'
  | 'out-quart'
  | 'out-quint'
  | 'out-expo'
  | 'in-out-quad'
  | 'in-out-cubic'
  | 'in-out-quart'
  | 'in-out-quint'
  | 'in-out-expo'
  | 'bounce'
  | 'hold'
  /** A key's default: whatever the screen travel it plays during uses */
  | 'travel'
  | 'custom';

export type Easing = { id: EaseId; /** cubic-bezier control points when id = custom */ bezier?: [number, number, number, number] };

/**
 * A keyframe. Keys either sit at a time on the timeline, or belong to a
 * screen — then they hold for the screen's whole rest and move when the
 * screen is retimed (that's how "the layer is here on screen 3" works).
 */
export type Key = { id: string; t?: number; screen?: string; v: number; ease: Easing };

export const ANIMATABLE = ['x', 'y', 'z', 'scale', 'rotation', 'tiltX', 'tiltY', 'opacity', 'reveal'] as const;
export type Prop = (typeof ANIMATABLE)[number];

/** A property's value on a layer from before it existed */
export const PROP_DEFAULT: Partial<Record<Prop, number>> = { reveal: 1 };

export type Idle = 'none' | 'sway' | 'float' | 'breathe' | 'flutter' | 'drift' | 'bob' | 'flicker';

/* ------------------------------------------------------------- made here -- */

/** Outlines for paper cards and the holes cut through them */
export type ShapeId = 'rect' | 'rounded' | 'arch' | 'circle' | 'star' | 'wave' | 'hill' | 'cloud';
export type HoleShape = 'rect' | 'rounded' | 'arch' | 'circle' | 'star';

export type PaperEdge = 'clean' | 'deckle' | 'torn';

/**
 * A hole cut right through a card. Centre and size are fractions of the card,
 * so it keeps its place when the card is resized. `edge` is how it was made:
 * cut clean (the default), deckled, or torn, which leaves a ragged rim of
 * paler, fibrous paper round it.
 */
export type Hole = {
  id: string;
  shape: HoleShape;
  x: number;
  y: number;
  w: number;
  h: number;
  edge?: PaperEdge;
  /**
   * Drawn this many times as wide, from its left edge, the tear stretched
   * rather than torn afresh: the genre bars grow and shrink this way so
   * their ragged edges hold still instead of crawling.
   */
  stretch?: number;
};

export type PaperSource = {
  kind: 'paper';
  w: number;
  h: number;
  color: string;
  /** Unset is a plain rectangle */
  shape?: ShapeId;
  edge?: PaperEdge;
  holes?: Hole[];
  /**
   * The page itself: a sheet filling the frame, browned towards its edges
   * like the blank page a page turn leaves, so holes can be torn in it.
   */
  page?: true;
  /** Flat colour only, no grain or aging: for paper the story's shader surfaces itself */
  bare?: true;
};

/**
 * Set type. `text` can hold {tokens} that the story fills with the reader's
 * numbers; the studio shows the book's sample reader in their place.
 */
export type TextSource = {
  kind: 'text';
  text: string;
  font: string;
  /** px at scale 1 */
  size: number;
  weight: number;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  /** Wrap width in px; 0 keeps each line as typed */
  width: number;
  /** Keep each line to one, cut with an ellipsis where it runs past the width, instead of wrapping */
  oneLine?: boolean;
  /**
   * Wraps to at most this many lines (with a width), the last cut with an
   * ellipsis if it runs on. The box keeps room for all of them, so fewer
   * lines hang from the top instead of sinking to the middle.
   */
  maxLines?: number;
  /** Line height, as a multiple of the size */
  leading: number;
  /** Letter spacing, thousandths of an em */
  tracking: number;
  /** A big first letter: plain (drop) or boxed and gilded (illuminated) */
  initial: 'none' | 'drop' | 'illuminated';
  initialColor: string;
  /** Printed flat, pressed into the paper, or raised out of it */
  finish: 'ink' | 'pressed' | 'raised';
  /**
   * scroll: written on a sheet of old parchment that unrolls both ways from
   * the middle into a flat sheet as it comes in and rolls back up as it goes (unfurlAt in
   * anim.ts). Unset is bare type.
   */
  style?: 'scroll';
  /**
   * A scroll's margin round its type, as multiples of the usual: x the sides,
   * y above and below. Unset is 1 (scrollBox in parchment.ts).
   */
  scrollPad?: { x: number; y: number };
  /**
   * Its own type for each line as typed (by paragraph, before wrapping),
   * over the layer's: a small italic line, a big name and a line under it,
   * all on one scroll. A missing entry takes the layer's type.
   */
  lineStyles?: (LineStyle | null)[];
};

/** The type one line of a text layer sets for itself; what's unset comes from the layer */
export type LineStyle = Partial<Pick<TextSource, 'font' | 'size' | 'weight' | 'italic' | 'leading'>> & {
  /** Extra room above this paragraph, px (none above the first) */
  space?: number;
  /** Shrinks this paragraph's size until it wraps to at most this many lines, every word fitting the width */
  fit?: number;
};

/** One of the reader's books, filled in by the story. The studio draws a sample cover from the sample reader. */
export type CoverSource = { kind: 'cover'; slot: string };

/**
 * The genre windows page: a w × h sheet with the project's window kit torn
 * through it, one window per top genre, drawn live from the reader's data.
 * Like a page sheet, it fills the frame of the screen it's on.
 */
export type WindowsSource = {
  kind: 'windows';
  w: number;
  h: number;
  /** The page's paper, to match the blank page its screen turns to. Unset is the window kit's. */
  paper?: string;
  /**
   * archetype: the reader's archetype scene full frame instead (archetypes.ts), revealing as its screen arrives.
   * bars: the top genres as bars torn through the page, each showing its genre's window scene (bars.ts),
   * zooming out of the top genre's scene when its screen's travel is a window.
   */
  scene?: 'archetype' | 'bars';
  /**
   * Laid out for a frame wider than the design (responsive.ts): the width, page
   * px, its windows were placed on, centred in `w`. The rest is more page.
   */
  content?: number;
};

/**
 * Text's entrance and exit around the screens it shows on. rise: fades in
 * while rising into place. fade: fades in where it stands. cut: there the
 * moment the camera arrives (or gone the moment it leaves).
 */
export type TextCue = {
  enter?: 'rise' | 'fade' | 'cut';
  /** Seconds the entrance takes, ending as the camera arrives (shorter if the travel is) */
  enterDur?: number;
  /**
   * Seconds after the camera arrives that the entrance starts, instead of
   * ending as it arrives (labels that wait for their bars to settle). Keep it
   * and enterDur inside the screen's hold, or it stops part way in.
   */
  delay?: number;
  exit?: 'fade' | 'cut';
  /**
   * roll: a scroll that, read, rolls itself shut and comes to rest lying at
   * the foot of the frame, so the whole picture shows (see restAt in
   * anim.ts). Tapping the roll in Present unrolls it again.
   */
  rest?: 'roll';
  /** Seconds after the camera arrives that it starts rolling away. Unset is SCROLL_CUE.restAfter. */
  restAfter?: number;
};

/** Only drawn while the reader's value passes, e.g. the fourth star when avgRating ≥ 3.5 */
/** At least, under, or exactly (for whole counts, such as the one half star among a reader's stars) */
export type ShowWhen = { token: string; op: '>=' | '<' | '='; value: number };

/** A data value sets how much of the layer is revealed: value ÷ max, times its own reveal. Bars in a chart. */
export type FillFrom = { token: string; max: number };
export type Pivot = 'center' | 'bottom' | 'top' | 'left' | 'right';

export type Layer = {
  id: string;
  name: string;
  /** What it shows: a cut piece, a whole plate, a sheet of paper (any shape, with holes), set type, one of the reader's books, or the genre windows */
  source: { kind: 'cutout'; id: string } | { kind: 'asset'; id: string } | PaperSource | TextSource | CoverSource | WindowsSource;
  /** The screen it was made on, for grouping in the layers list. Every layer lives in the one shared world. */
  screen: string | null;
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Roll, degrees */
  rotation: number;
  /** Hinge angles, degrees: tiltX folds it back like a pop-up flap, tiltY turns it like a door */
  tiltX: number;
  tiltY: number;
  /** Mirrored left to right / top to bottom, baked into its piece (a thread still hangs from the top) */
  flipX?: true;
  flipY?: true;
  opacity: number;
  /** How much shows, 0–1, wiped in from the hinge side (centre wipes out from the middle) */
  reveal: number;
  pivot: Pivot;
  hidden: boolean;
  locked: boolean;
  /** Die-cut paper margin around the piece, px of the source image */
  border: number;
  borderColor: string;
  /** Soft edge: how far the piece fades out inward from its edge, px of the source image. Unset means a crisp cut. */
  feather?: number;
  /** A thread it hangs from, px long, drawn up from its top edge */
  thread?: number;
  /**
   * Hangs on a string let down from the top of the frame: always straight up
   * whatever the layer's own turn, it bends a little as the layer moves (world.ts)
   */
  hang?: boolean;
  /**
   * Text shows only on its screens: from the one it was made on (`screen`)
   * for `span` screens in all, coming in as the camera arrives at the first
   * and going as it leaves the last (see cueOf in anim.ts). Its own keys
   * still move it while it shows. False keeps it in the world all the time,
   * like any other layer.
   */
  screenOnly?: false;
  /** How many screens text lasts, counting its own. Unset is 1. */
  span?: number;
  /**
   * Text lasting past its first screen keeps its place on the frame while
   * the camera moves on. This keeps it standing in the scene instead.
   */
  inScene?: true;
  /** How text comes in and goes; what's unset takes CUE's defaults (anim.ts) */
  cue?: TextCue;
  /** Only drawn while the reader's data passes this */
  when?: ShowWhen;
  /** The reader's data sets its reveal */
  fill?: FillFrom;
  /** Drop shadow onto whatever is behind, 0–1 */
  shadow: number;
  /** How far the shadow's cast blurs, 0 (hard cut paper) – 1 (very soft). Unset means SOFTNESS, nearly hard. */
  softness?: number;
  /** Colour adjustments that always apply, added on top of whatever its colour keys give (slider units, see ADJUSTMENTS) */
  adjust?: Adjust;
  /** Colour keys: whole looks at moments on the timeline, eased between like any other key */
  looks?: LookKey[];
  /** Loop it keeps up all the time */
  idle: { type: Idle; amount: number; period: number };
  /** Keyframes per property. A property with keys is driven by them. */
  tracks: Partial<Record<Prop, Key[]>>;
};

export type CameraPose = { x: number; y: number; z: number; roll: number };

/**
 * A turn swaps scenery like a theatre's sun-and-moon wheel: while the camera
 * holds its framing, the layers in `out` swing clockwise away about a point on
 * the screen and the layers in `in` swing clockwise up into place behind them.
 * Each layer turns about the spot that point covers at its own depth, so the
 * whole wheel reads as one flat turn on the screen, parallax and all.
 */
export type Turn = {
  /** Layers that swing away */
  out: string[];
  /** Layers that swing in, starting `swing` degrees back */
  in: string[];
  /** How far each one turns, degrees. 180 takes a frame-sized sky right round below the pivot. */
  swing: number;
  /** The point it all turns about, as a fraction of the frame from its top left */
  pivot: { x: number; y: number };
};

export const newTurn = (): Turn => ({ out: [], in: [], swing: 180, pivot: { x: 0.5, y: 0.92 } });

/**
 * A page turn: the screen before is a printed sheet that lifts at `corner`,
 * rolls over and turns away, face down.
 */
export type PageCurl = {
  /** The corner that lifts first */
  corner: 'br' | 'bl' | 'tr' | 'tl';
  /** The sheet's paper: its back, and the blank page a wipe leaves */
  paper: string;
  /** How loose the roll is, 1 = the default; bigger rolls wider */
  roll: number;
  /**
   * Starts afresh: from the turn on, layers from the screens before it (and
   * layers on no screen) aren't drawn, and the backdrop is blank paper. Only
   * drawing changes, so the layers are all still there to undo or reuse.
   */
  wipe: boolean;
};

export const newPage = (): PageCurl => ({ corner: 'br', paper: '#efe5d0', roll: 1, wipe: true });

/** How the camera gets *to* a screen from the one before it */
export type Travel = {
  ease: Easing;
  /**
   * zoom: distance to the destination closes geometrically, so pushing into a
   * scene reads as a steady dive (infinite-zoom feel). glide: plain spline.
   * turn: the camera keeps (or eases straight to) its framing while `turn`
   * swings scenery out and in.
   * page: the screen before is a printed page that curls up from its bottom
   * right corner and turns over, showing this screen underneath. The camera
   * cuts straight to this screen's framing.
   * window: the camera holds the framing of the screen before, whose genre
   * windows page steps through its top genre's window until that scene
   * fills the frame.
   */
  mode: 'zoom' | 'glide' | 'turn' | 'page' | 'window';
  /** Extra roll added along the way, degrees */
  twist: number;
  /**
   * Dive and glide: a straight line between the two framings instead of the
   * spline through the screens around them, which bends the path toward
   * their framings. Unset is the spline.
   */
  straight?: boolean;
  /** What swings, when mode is turn */
  turn?: Turn;
  /** How the page turns, when mode is page. Unset means newPage(). */
  page?: PageCurl;
};

/** How the reader moves on from a screen: a tap, pressing and holding, or on its own after the rest */
export type Advance = 'tap' | 'hold' | 'auto';

export type Screen = {
  id: string;
  name: string;
  /** Unset is a tap */
  advance?: Advance;
  /**
   * Only plays for readers whose data passes, e.g. the rating screen when
   * showRating ≥ 1. The story flies straight past it for everyone else,
   * without its text or covers. Unset plays for everyone.
   */
  when?: ShowWhen;
  /** When the camera arrives here, seconds from the start */
  t: number;
  /** How long it rests here */
  hold: number;
  camera: CameraPose;
  travel: Travel;
};

export type FramePreset = { id: string; label: string; w: number; h: number };
export const FRAMES: FramePreset[] = [
  { id: 'phone', label: 'Phone · 390 × 844', w: 390, h: 844 },
  { id: 'story', label: 'Story · 9:16', w: 405, h: 720 },
  { id: 'square', label: 'Square', w: 600, h: 600 },
  { id: 'wide', label: 'Wide · 16:9', w: 960, h: 540 },
];

export type Project = {
  version: 1;
  id: string;
  name: string;
  frame: { w: number; h: number };
  /** Distance from the camera at which 1 world unit = 1 frame px */
  focal: number;
  background: string;
  /** Far layers fade toward the background colour, 0–1 */
  haze: number;
  /** A colour grade over the whole book, applied after each layer's own adjustments. Always on, added on top of gradeKeys. */
  grade?: Adjust;
  /**
   * The finish: one colour grade over the whole finished frame, every screen at
   * once (paper, windows, scenes and page turns too), after everything else.
   * See finish.ts.
   */
  finish?: Finish;
  /** The book's grade over time */
  gradeKeys?: LookKey[];
  assets: Asset[];
  cutouts: Cutout[];
  layers: Layer[];
  screens: Screen[];
  /** Set once the book's old default key eases were switched to match the travel */
  matchTravel?: true;
  /** Set once the book's shadows were brought up to full, the default since layers were lit like the genre windows */
  fullShadow?: true;
  /** Set once text says which screens it shows on, instead of its keys deciding (see explicitTextCues) */
  textCues?: true;
  /** Set once the 2026 book's stand-ins were tied to the reader's data (link.ts) */
  readerLinked?: true;
  /** The 2026 book's stars hang on strings, one star a place, after the night sky turns in (link.ts) */
  starsHung?: true;
  /** The sample reader's values, over the defaults in data.ts */
  sample?: Record<string, string>;
  /** The Top genres windows: one scene per kind of genre, see windows.ts */
  windows?: WindowKit;
  /** The archetype scenes: one per archetype, each a full-frame window template, see archetypes.ts */
  archetypes?: WindowKit;
  /** The end cards: the summaries a reader picks from and saves at the end, see ends.ts */
  ends?: EndKit;
  /** Set on the home page's book: where the import slot sits over its scene, and what it says, see home.ts */
  home?: HomeKit;
  createdAt: number;
  updatedAt: number;
};

/* ---------------------------------------------------------- genre windows -- */

/** The three holes a window can be torn as: a dome (flat underneath), an oval, a pane */
export type WindowShape = 'dome' | 'oval' | 'pane';

/** What a window layer can move to once you're inside */
export const INSIDE_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const;
export type InsideProp = (typeof INSIDE_PROPS)[number];

/**
 * A piece of a window's scene. x and y are world units from the window's
 * centre (y up), z is how far behind the page it stands (negative). `inside`
 * holds where it ends up once you're through the window; whatever it leaves
 * out stays put, so only the camera move plays.
 */
export type WindowLayer = Layer & { inside?: Partial<Record<InsideProp, number>> };

/** How stepping through a window plays: the camera pushes in until the hole covers the frame */
export type WindowEnter = {
  /** Seconds */
  duration: number;
  ease: Easing;
  /** How far past "just covers the frame" the camera ends up, 1 = just covers */
  zoom: number;
  /** Where the camera ends up, world units from the window's centre (y up) */
  pan: { x: number; y: number };
};

/** One scene, shown through a window for any genre it stands for */
export type WindowTemplate = {
  id: string;
  name: string;
  /** The genres it stands for, matched without case against the reader's */
  genres: string[];
  shape: WindowShape;
  /** What shows where nothing in the scene does */
  backdrop: string;
  layers: WindowLayer[];
  enter: WindowEnter;
  /** A colour grade over the whole scene, after each layer's own colour. The same in the window and inside. */
  grade?: Adjust;
};

/** A window's place on the page: centre and size as fractions of the frame */
export type WindowSlot = { x: number; y: number; w: number; h: number };

export type WindowKit = {
  /** The page the windows are torn through */
  paper: string;
  /** Top, middle and bottom: genre 1, 2 and 3 */
  slots: WindowSlot[];
  templates: WindowTemplate[];
  /** The template for a genre nothing else stands for */
  fallback?: string;
  /** Layers were brought up to a full shadow, the default since windows were lit as a diorama */
  fullShadow?: boolean;
};

/* -------------------------------------------------------------- home page -- */

/** Where the reader is in bringing their library in, as the import slot shows it */
export type SlotState = 'start' | 'exporting' | 'drop' | 'reading';

/**
 * The import slot: the one piece of the home page that isn't drawn by the
 * world. The page puts the real buttons here (off to Goodreads' export page,
 * then choosing or dropping the file), over the book's scene. Centre and size
 * are fractions of the frame, so it keeps its place if the frame changes.
 */
export type HomeSlot = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Roll, degrees */
  rotation: number;
  /** Shows once the camera rests on this screen (and on the ones after it). Unset shows from the last screen. */
  from?: string;
  /** The card behind the words; empty for none, so the words sit straight on the scene */
  paper: string;
  /** Corner radius, frame px */
  radius: number;
  /** Inner space, frame px */
  pad: number;
  /** Drop shadow onto the scene, 0–1 */
  shadow: number;
  align: 'left' | 'center';
  ink: string;
  /** Heading type */
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  /** Everything under the heading */
  bodyFont: string;
  bodySize: number;
  /** The main button */
  button: string;
  buttonInk: string;
  /** Words for each state; `steps` holds one step a line */
  copy: {
    title: string;
    sub: string;
    go: string;
    quiet: string;
    steps: string;
    choose: string;
    reopen: string;
    drop: string;
    reading: string;
    readingSub: string;
  };
};

export type HomeKit = { slot: HomeSlot };

/* -------------------------------------------------------------- end cards -- */

/** Which reader a card is for: everyone, an archetype, or a top genre */
export type EndKind = 'classic' | 'archetype' | 'genre';

/**
 * Where the words and books always go on an end card, whatever is behind
 * them: text, covers and paper bands, in frame px from the frame's centre
 * (y up), drawn over the card's scene, in order (the last on top).
 */
export type EndLayout = {
  id: string;
  name: string;
  layers: WindowLayer[];
};

/**
 * One end card: a full-frame scene (a window template, seen whole, at rest)
 * with a layout over it. `genres` holds the archetype ids or genres it stands
 * for, matched as the archetype scenes and genre windows are; a classic card
 * stands for everyone.
 */
export type EndCard = WindowTemplate & {
  kind: EndKind;
  /** The layout over it; unset has none */
  layout?: string;
  /** Every type in its layout printed in this colour instead, for a dark scene */
  ink?: string;
  /** Layout layers this card leaves out */
  hide?: string[];
};

export type EndKit = {
  layouts: EndLayout[];
  cards: EndCard[];
  /** The card for an archetype or a genre no card stands for */
  fallback?: Partial<Record<EndKind, string>>;
};

/** Colour adjustments. Values are slider units: −100…100, hue in degrees, fade 0…100. 0 is untouched. */
export const ADJUSTMENTS = [
  { id: 'brightness', label: 'Brightness', group: 'Light', min: -100, max: 100 },
  { id: 'contrast', label: 'Contrast', group: 'Light', min: -100, max: 100 },
  { id: 'highlights', label: 'Highlights', group: 'Light', min: -100, max: 100 },
  { id: 'shadows', label: 'Shadows', group: 'Light', min: -100, max: 100 },
  { id: 'fade', label: 'Fade', group: 'Light', min: 0, max: 100 },
  { id: 'saturation', label: 'Saturation', group: 'Colour', min: -100, max: 100 },
  { id: 'warmth', label: 'Warmth', group: 'Colour', min: -100, max: 100 },
  { id: 'tint', label: 'Tint', group: 'Colour', min: -100, max: 100 },
  { id: 'hue', label: 'Hue', group: 'Colour', min: -180, max: 180 },
] as const;
export type AdjustId = (typeof ADJUSTMENTS)[number]['id'];
export type Adjust = Partial<Record<AdjustId, number>>;

/** One tonal range's colour: which way (hue, degrees), how much (0–100), and lighter or darker (−100–100) */
export type Tone = { hue: number; amount: number; lum: number };

/** The book's finish (Project.finish): slider units, every value optional and 0 when unset, strength 100 */
export type Finish = {
  exposure?: number;
  contrast?: number;
  saturation?: number;
  warmth?: number;
  tint?: number;
  fade?: number;
  /** Where shadows give way to highlights: below 0 more of the picture counts as shadow */
  balance?: number;
  /** How much of the finish shows, 0–100 */
  strength?: number;
  shadows?: Tone;
  midtones?: Tone;
  highlights?: Tone;
  /**
   * The end cards' paper texture (grain, fibres and a soft vignette) laid over
   * the frame: on every screen, or only on the blank pages (the plain paper a
   * page turn lands on, light or dark). Unset is none.
   */
  paper?: 'all' | 'blank';
  /** How much of the paper texture shows, 0–100; unset is 100 */
  paperAmount?: number;
};

/**
 * A colour key: a whole look (every adjustment at once) at one moment. Like a
 * Key it either sits at a time or is held across a screen's rest. A value it
 * leaves out is 0.
 */
export type LookKey = { id: string; t?: number; screen?: string; v: Adjust; ease: Easing };

/** Drops untouched (0) values; undefined when nothing is left. */
export function tidyAdjust(a: Adjust): Adjust | undefined {
  const out: Adjust = {};
  for (const [k, v] of Object.entries(a)) if (v) out[k as AdjustId] = v;
  return Object.keys(out).length ? out : undefined;
}

/** Keeps every value inside its slider's range. */
export function clampAdjust(a: Adjust): Adjust {
  const out: Adjust = {};
  for (const { id, min, max } of ADJUSTMENTS) {
    const v = a[id];
    if (v) out[id] = Math.min(max, Math.max(min, v));
  }
  return out;
}
/** Unset softness: the genre windows' nearly hard cast */
export const SOFTNESS = 0.2;

export const uid = (p = '') => `${p}${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;

export const EASE_TRAVEL: Easing = { id: 'in-out-cubic' };
/** Keys (layer and colour) ease like the camera does until you pick a curve, so they move in step with the travel */
export const EASE_MATCH: Easing = { id: 'travel' };

/**
 * Books made before keys matched the travel stored the old fixed defaults
 * (out-quart and in-out-cubic) on every key. Switches those to match, once.
 */
export function matchTravelEases(p: Project): Project {
  if (p.matchTravel) return p;
  const swap = <K extends { ease: Easing }>(keys: K[] | undefined, old: EaseId[]) =>
    keys?.map((k) => (old.includes(k.ease.id) ? { ...k, ease: EASE_MATCH } : k));
  return {
    ...p,
    matchTravel: true,
    gradeKeys: swap(p.gradeKeys, ['in-out-cubic']),
    layers: p.layers.map((l) => {
      const tracks = { ...l.tracks };
      for (const prop of Object.keys(tracks) as Prop[]) tracks[prop] = swap(tracks[prop], ['out-quart', 'in-out-cubic']);
      return { ...l, tracks, looks: swap(l.looks, ['in-out-cubic']) };
    }),
  };
}

export function newScreen(partial: Partial<Screen> = {}): Screen {
  return {
    id: uid('s_'),
    name: 'Screen',
    t: 0,
    hold: 1.2,
    camera: { x: 0, y: 0, z: 0, roll: 0 },
    travel: { ease: EASE_TRAVEL, mode: 'zoom', twist: 0 },
    ...partial,
  };
}

export function newLayer(partial: Partial<Layer> & Pick<Layer, 'source' | 'name'>): Layer {
  return {
    id: uid('l_'),
    screen: null,
    x: 0,
    y: 0,
    z: -1000,
    scale: 1,
    rotation: 0,
    tiltX: 0,
    tiltY: 0,
    opacity: 1,
    reveal: 1,
    pivot: 'center',
    hidden: false,
    locked: false,
    border: 0,
    borderColor: '#f4ecdc',
    shadow: 1,
    idle: { type: 'none', amount: 0.5, period: 4 },
    tracks: {},
    ...partial,
  };
}

export function newProject(name = 'Untitled book'): Project {
  const now = Date.now();
  return {
    version: 1,
    id: uid('p_'),
    name,
    frame: { w: 390, h: 844 },
    focal: 1000,
    background: '#1b1915',
    haze: 0.35,
    assets: [],
    cutouts: [],
    layers: [],
    screens: [newScreen({ name: 'Cover', t: 0, hold: 1.5 })],
    matchTravel: true,
    fullShadow: true,
    textCues: true,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Layers are lit like the genre windows now, which start every layer at a
 * full shadow. Brings each layer that casts one up to full, once; a layer
 * with none (text, labels) keeps none.
 */
export function fullShadows(p: Project): Project {
  if (p.fullShadow) return p;
  return { ...p, fullShadow: true, layers: p.layers.map((l) => (l.shadow > 0 ? { ...l, shadow: 1 } : l)) };
}

/**
 * Text used to drop its on-screen entrance by itself the moment it had an
 * opacity key or a key on another screen, and stay in the world for good.
 * Now it only does that when told to (screenOnly false), so a nudge on the
 * next screen can't change it. Says so, once, on the text that had dropped
 * it, so older books look as they did.
 */
export function explicitTextCues(p: Project): Project {
  if (p.textCues) return p;
  const across = (l: Layer) => !!l.tracks.opacity?.length || Object.values(l.tracks).some((keys) => keys?.some((k) => k.screen && k.screen !== l.screen));
  return {
    ...p,
    textCues: true,
    layers: p.layers.map((l) => (l.source.kind === 'text' && l.screen && l.screenOnly !== false && across(l) ? { ...l, screenOnly: false as const } : l)),
  };
}

/** Fills in what older books' layers don't have yet */
export function upgradeLayers(p: Project): Project {
  if (p.layers.every((l) => l.reveal != null)) return p;
  return { ...p, layers: p.layers.map((l) => (l.reveal != null ? l : { ...l, reveal: 1 })) };
}

export const INK_SWATCHES = ['#1d1a16', '#f4ecdc', '#7a2e2a', '#33476b', '#c99b3b', '#5a6b3a'];

export const PAPER_SWATCHES = ['#f4ecdc', '#fffaf0', '#e9dcc0', '#d8c7a3', '#2b2620', '#7a2e2a', '#33476b', '#5a6b3a', '#c99b3b'];

/** Total running time: the last screen's arrival plus its rest. */
export function duration(p: Pick<Project, 'screens'>) {
  const last = p.screens[p.screens.length - 1];
  return last ? last.t + last.hold : 0;
}

export const sortScreens = (screens: Screen[]) => [...screens].sort((a, b) => a.t - b.t);
