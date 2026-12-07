'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { SheetView } from './SheetView';
import { fontVariables } from './fonts';
import { setFontRoot } from './geometry';
import { loadLibrary } from './shapes';
import { adaptScreen } from './adapt';
import { withOutside } from './outside';
import { isDoc, normalizeDoc, type Doc, type Screen, type Sheet } from './model';
import { carry, IDLE_PERIOD, motionOf, offset, opposite, REST, shift, slidesOf, takesOf, type Slide } from './motion';
import styles from './player.module.css';

/**
 * Plays the Studio's screens as the story: one take of each slide, sheets
 * sliding on and off the table between them and idling while they show.
 *
 *   /cutout/play                     the story, with a panel to pick takes
 *   /cutout/play?screen=<id>&still   one screen at rest, filling the window (for checks and stills)
 *
 * Every screen is laid out again for the frame it plays in (see adapt.ts),
 * so the story can be watched as it would sit on a small phone, a tall one,
 * a tablet or a laptop, or filling the window.
 */

/**
 * Sheets travel the whole table, so they get a little longer than UI motion.
 * These are curves, not springs: a spring with no bounce starts from rest,
 * which left the first four frames after a tap almost still (0-6% of the way)
 * and let the new page trail the old one, baring a strip of table between them.
 * Both curves start fast; the new page follows the old one a few percent
 * behind all the way across, and the layers above it trail by STAGGER, so the
 * paper settles from the ground up.
 */
const ARRIVE = { duration: 0.85, ease: [0.165, 0.84, 0.44, 1] } as const; // ease-out-quart
const LEAVE = { duration: 0.7, ease: [0.215, 0.61, 0.355, 1] } as const; // ease-out-cubic
/** A sheet carried from one screen to the next moves within the table, so it eases in and out */
const CARRY = { duration: 0.8, ease: [0.645, 0.045, 0.355, 1] } as const; // ease-in-out-cubic
/** Leaving sheets get this head start before the next screen's begin to arrive */
const LEAD = 0.04;
/** Each layer trails the one under it by this much, until the whole stack has spread over SPREAD */
const STAGGER = 0.06;
const SPREAD = 0.3;
/** Seconds between neighbouring layers for a stack of n: a dense collage settles as quickly as a sparse one */
const layerGap = (n: number) => Math.min(STAGGER, SPREAD / Math.max(1, n - 1));
const PICKS = 'cutout-play-picks';
const DEVICE = 'cutout-play-device';

/** Frames to watch the story in, in CSS px. Fill takes whatever room the window has. */
const DEVICES = {
  fill: { label: 'Fill', w: 0, h: 0 },
  small: { label: 'Small phone', w: 375, h: 667 },
  phone: { label: 'Phone', w: 390, h: 844 },
  tablet: { label: 'Tablet', w: 820, h: 1180 },
  laptop: { label: 'Laptop', w: 1440, h: 900 },
} as const;
type DeviceId = keyof typeof DEVICES;

/**
 * The table a frame of w × h CSS px gets, in design px: a portrait frame is
 * 1080 across, the width the screens are drawn at; a landscape one is 1080 tall.
 */
export function tableFor(w: number, h: number) {
  return w <= h ? { W: 1080, H: Math.round((1080 * h) / w) } : { W: Math.round((1080 * w) / h), H: 1080 };
}

/** Measures an element's content box. */
function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box] as const;
}
const SLIDE_SECONDS = 7;

export type Step = { screen: Screen; from: Screen | null; dir: 1 | -1; n: number };

export default function Player() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [ready, setReady] = useState(false);
  const [params] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search)));
  const still = params?.has('still') ?? false;
  const only = params?.get('screen') ?? null;

  useLayoutEffect(() => {
    setFontRoot(rootRef.current);
    Promise.all([
      fetch('/api/cutout', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      loadLibrary(),
      document.fonts.ready,
    ]).then(async ([d]) => {
      setFontRoot(rootRef.current);
      // A still of an outside system's screen (Bindery, Herbarium, Commonplace), for the Figma rebuild
      const q = new URLSearchParams(window.location.search);
      if (isDoc(d)) setDoc(q.has('still') && q.has('outside') ? await withOutside(normalizeDoc(d)) : normalizeDoc(d));
      setReady(true);
    });
  }, []);

  const slides = useMemo(() => (doc ? slidesOf(doc.screens) : []), [doc]);

  if (!ready) return <main ref={rootRef} className={`${styles.root} ${fontVariables}`} />;
  if (!doc) {
    return (
      <main ref={rootRef} className={`${styles.root} ${fontVariables}`}>
        <p className={styles.note}>No Cutout Studio document to play.</p>
      </main>
    );
  }
  if (still && only) {
    const sc = doc.screens.find((s) => s.id === only || s.name === only);
    return (
      <main ref={rootRef} className={`${styles.root} ${styles.stillRoot} ${fontVariables}`}>
        {sc && <Frame step={{ screen: sc, from: null, dir: 1, n: 0 }} doc={doc} still />}
      </main>
    );
  }
  return (
    <main ref={rootRef} className={`${styles.root} ${fontVariables}`}>
      <Story doc={doc} slides={slides} start={only} />
    </main>
  );
}

/** Which take plays on each slide: saved picks first; a screen to start on is picked for its slide, and its take leads the slides with no pick saved. */
function usePicks(slides: Slide[], start: string | null) {
  const [picks, setPicks] = useState<Record<string, string>>({});
  useEffect(() => {
    let saved: Record<string, string> = {};
    try {
      saved = JSON.parse(localStorage.getItem(PICKS) ?? '{}');
    } catch {}
    const first = start ? slides.flatMap((s) => s.takes).find((t) => t.id === start || t.name === start) : undefined;
    const lead = first?.story?.take;
    const next: Record<string, string> = {};
    for (const s of slides) {
      const keep =
        s.takes.find((t) => t === first) ??
        s.takes.find((t) => t.id === saved[s.slide]) ??
        (lead ? s.takes.find((t) => t.story?.take === lead) : undefined) ??
        s.takes.find((t) => t.story?.picked) ??
        s.takes[0];
      next[s.slide] = keep.id;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks come from storage, only readable after mount
    setPicks(next);
  }, [slides, start]);
  const pick = useCallback((slide: string, id: string) => {
    setPicks((p) => {
      const next = { ...p, [slide]: id };
      localStorage.setItem(PICKS, JSON.stringify(next));
      return next;
    });
  }, []);
  return [picks, pick, setPicks] as const;
}

function Story({ doc, slides, start }: { doc: Doc; slides: Slide[]; start: string | null }) {
  const [picks, pick, setPicks] = usePicks(slides, start);
  const takes = useMemo(() => takesOf(slides), [slides]);
  const startAt = Math.max(0, start ? slides.findIndex((s) => s.takes.some((t) => t.id === start || t.name === start)) : 0);
  const [at, setAt] = useState(startAt);
  const [step, setStep] = useState<Step | null>(null);
  const [auto, setAuto] = useState(false);
  const [panel, setPanel] = useState(true);
  const [device, setDevice] = useState<DeviceId>('phone');
  useEffect(() => {
    const saved = localStorage.getItem(DEVICE);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the device comes from storage, only readable after mount
    if (saved && saved in DEVICES) setDevice(saved as DeviceId);
  }, []);
  const chooseDevice = (d: DeviceId) => {
    setDevice(d);
    localStorage.setItem(DEVICE, d);
  };

  const screenAt = useCallback(
    (i: number) => {
      const s = slides[i];
      if (!s) return null;
      return s.takes.find((t) => t.id === picks[s.slide]) ?? s.takes[0];
    },
    [slides, picks],
  );

  // Show the first screen once picks are known, and follow a change of take in place
  useEffect(() => {
    const sc = Object.keys(picks).length ? screenAt(at) : null;
    if (!sc) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new pick swaps the screen on show
    setStep((prev) => (prev?.screen.id === sc.id ? prev : { screen: sc, from: prev?.screen ?? null, dir: 1, n: (prev?.n ?? 0) + 1 }));
  }, [at, screenAt, picks]);

  const go = useCallback(
    (d: 1 | -1) => {
      const i = at + d;
      const sc = screenAt(i);
      if (!sc) return;
      setAt(i);
      setStep((prev) => ({ screen: sc, from: prev?.screen ?? null, dir: d, n: (prev?.n ?? 0) + 1 }));
    },
    [at, screenAt],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        go(1);
      } else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'p') setAuto((a) => !a);
      else if (e.key === 'h') setPanel((p) => !p);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go]);

  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => (at < slides.length - 1 ? go(1) : setAuto(false)), SLIDE_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [auto, at, go, slides.length, step?.n]);

  const direction = (take: string) =>
    setPicks(() => {
      const next: Record<string, string> = {};
      for (const s of slides) next[s.slide] = (s.takes.find((t) => t.story?.take === take) ?? s.takes[0]).id;
      localStorage.setItem(PICKS, JSON.stringify(next));
      return next;
    });

  return (
    <div className={styles.layout}>
      <Frame step={step} doc={doc} device={device}>
        <div className={styles.threads}>
          {slides.map((s, i) => (
            <span key={s.slide} data-done={i < at} data-on={i === at} style={{ '--dur': `${SLIDE_SECONDS}s` } as CSSProperties} data-auto={auto} />
          ))}
        </div>
        <button type="button" className={styles.back} aria-label="Previous slide" onClick={() => go(-1)} />
        <button type="button" className={styles.next} aria-label="Next slide" onClick={() => go(1)} />
      </Frame>
      {panel && (
        <aside className={styles.panel}>
          <header>
            <b>Story</b>
            <span>
              {at + 1} / {slides.length}
            </span>
          </header>
          <div className={styles.controls}>
            <button type="button" onClick={() => go(-1)}>
              ←
            </button>
            <button type="button" onClick={() => setAuto((a) => !a)} data-on={auto}>
              {auto ? 'Pause' : 'Play'}
            </button>
            <button type="button" onClick={() => go(1)}>
              →
            </button>
            <a href="/cutout">Studio</a>
          </div>
          <div className={styles.directions}>
            <span>Watch on</span>
            {(Object.keys(DEVICES) as DeviceId[]).map((d) => (
              <button key={d} type="button" data-on={device === d} onClick={() => chooseDevice(d)}>
                {DEVICES[d].label}
              </button>
            ))}
          </div>
          {takes.length > 1 && (
            <div className={styles.directions}>
              <span>Play every slide as</span>
              {takes.map((t) => (
                <button key={t} type="button" onClick={() => direction(t)}>
                  {t}
                </button>
              ))}
            </div>
          )}
          <ol className={styles.slides}>
            {slides.map((s, i) => (
              <li key={s.slide} data-on={i === at}>
                <button type="button" className={styles.slideName} onClick={() => setAt(i)}>
                  {s.slide}
                </button>
                {s.takes.length > 1 && (
                  <div className={styles.takes}>
                    {s.takes.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        data-on={picks[s.slide] === t.id}
                        title={t.name}
                        onClick={() => {
                          pick(s.slide, t.id);
                          setAt(i);
                        }}
                      >
                        {t.story?.take || t.name}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p className={styles.hint}>
            Tap the right of the frame or → for next, ← for back, P to play, H to hide this. Picks are kept in this browser.
          </p>
        </aside>
      )}
    </div>
  );
}

/**
 * The frame the story plays in: a device's shape fitted into the room there
 * is, or all of it. A device frame is drawn at the device's own CSS size and
 * zoomed down to fit, so type sits at the size it would on the device.
 */
function Frame({ step, doc, device = 'fill', still, children }: { step: Step | null; doc: Doc; device?: DeviceId; still?: boolean; children?: React.ReactNode }) {
  const [areaRef, area] = useBox<HTMLDivElement>();
  const d = DEVICES[device];
  const fill = device === 'fill' || still;
  const w = fill ? area.w : d.w;
  const h = fill ? area.h : d.h;
  const fit = fill ? 1 : Math.min(area.w / d.w, area.h / d.h, 1);
  return (
    <div ref={areaRef} className={styles.area}>
      {w > 0 && h > 0 && (
        <div className={`${styles.phone} ${still ? styles.still : ''}`} data-fill={fill} style={{ width: w * fit, height: h * fit }}>
          {step && <Stage step={step} doc={doc} still={still} w={w * fit} h={h * fit} viewport={w} />}
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * A live pose for one sheet, on top of where the story put it: a door pulled ajar while it's
 * held, say. `hinge` is the edge it turns about; the transform is applied with `transition`.
 */
export type Pose = { transform: string; transition: string; hinge?: 'left' | 'right' | 'center' };

const hingeOf = (s: Sheet, hinge: Pose['hinge']) => `${hinge === 'left' ? s.x - s.w / 2 : hinge === 'right' ? s.x + s.w / 2 : s.x}px ${s.y}px`;

/** The wrapper a pose moves. Always there, so a pose arriving never remounts the paper under it. */
function Posed({ sheet, pose, children }: { sheet: Sheet; pose?: Pose; children: React.ReactNode }) {
  return (
    <div className={styles.pose} style={pose && { transform: pose.transform, transition: pose.transition, transformOrigin: hingeOf(sheet, pose.hinge) }}>
      {children}
    </div>
  );
}

/**
 * One screen on the table, laid out for it, with the one before it on its way out.
 * `overlay` draws live controls over the laid-out screen, in the table's own design px.
 * `poses` moves sheets live by id, on the screen showing and on the one leaving.
 */
export function Stage({
  step,
  doc,
  still,
  w,
  h,
  viewport,
  overlay,
  poses,
}: {
  step: Step;
  doc: Pick<Doc, 'customShapes'>;
  still?: boolean;
  w: number;
  h: number;
  viewport: number;
  overlay?: (screen: Screen) => React.ReactNode;
  poses?: Record<string, Pose>;
}) {
  const { dir } = step;
  const { W, H } = tableFor(w, h);
  const zoom = w / W;
  const screen = useMemo(() => adaptScreen(step.screen, W, H, viewport), [step.screen, W, H, viewport]);
  const from = useMemo(() => (step.from ? adaptScreen(step.from, W, H, viewport) : null), [step.from, W, H, viewport]);
  const [gone, setGone] = useState<number>(-1);

  // Clear the screen that left once it's off the table
  useEffect(() => {
    const t = setTimeout(() => setGone(step.n), 2400);
    return () => clearTimeout(t);
  }, [step.n]);

  const custom = doc.customShapes;
  const leaving = from && gone !== step.n && from.id !== screen.id ? from : null;
  const carried = (s: Sheet) => motionOf(s, screen).enter === 'stay' && !!from?.sheets.find((x) => x.name === s.name && !x.hidden);

  const inStep = layerGap(screen.sheets.length);
  const incoming = screen.sheets.map((s, i) => {
    const m = motionOf(s, screen);
    const prev = from?.sheets.find((x) => x.name === s.name && !x.hidden);
    let initial = REST;
    if (!still && from && from.id !== screen.id) {
      if (m.enter === 'stay') initial = prev ? carry(prev, s) : REST;
      else initial = shift(offset(s, dir === 1 ? m.enter : m.exit === 'stay' ? opposite(m.enter) : m.exit, W, H));
    }
    const delay = m.enter === 'stay' ? (m.delay ?? 0) : LEAD + (m.delay ?? 0) + i * inStep;
    return { s, i, initial, delay, stays: m.enter === 'stay', moves: m.enter === 'stay' && initial !== REST };
  });
  // Sheets that stay put at the bottom of the stack lie under the screen that's leaving; everything from the first sheet that travels up goes over it
  const travels = incoming.findIndex((x) => !x.stays);
  const under = (x: { i: number }) => travels < 0 || x.i < travels;

  const outgoing =
    leaving?.sheets.flatMap((s, i) => {
      const m = motionOf(s, leaving);
      // Carried into the new screen: the new copy takes over at once
      if (screen.sheets.some((x) => x.name === s.name && carried(x))) return [];
      const way = dir === 1 ? (m.exit === 'stay' ? null : m.exit) : m.enter === 'stay' ? null : m.enter;
      if (!way) return [];
      return [{ s, i, to: shift(offset(s, way, W, H)), delay: (m.delay ?? 0) * 0.5 + (leaving.sheets.length - 1 - i) * layerGap(leaving.sheets.length) * 0.6 }];
    }) ?? [];

  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.table} style={{ width: W, height: H, zoom, background: screen.background }}>
        {incoming
          .filter(under)
          .map((x) => (
            <Piece key={`${step.n}-${x.s.id}`} sheet={x.s} layer={x.i} custom={custom} initial={x.initial} delay={x.delay} carried={x.moves} still={still} pose={poses?.[x.s.id]} />
          ))}
        {outgoing.map((x) => (
          <motion.div
            key={`out-${step.n}-${x.s.id}`}
            className={styles.piece}
            style={{ transformOrigin: `${x.s.x}px ${x.s.y}px` }}
            initial={{ transform: REST }}
            animate={{ transform: x.to }}
            transition={{ ...LEAVE, delay: x.delay }}
          >
            <Posed sheet={x.s} pose={poses?.[x.s.id]}>
              <SheetView sheet={x.s} custom={custom} layer={x.i} />
            </Posed>
          </motion.div>
        ))}
        {incoming
          .filter((x) => !under(x))
          .map((x) => (
            <Piece key={`${step.n}-${x.s.id}`} sheet={x.s} layer={x.i} custom={custom} initial={x.initial} delay={x.delay} carried={x.moves} still={still} pose={poses?.[x.s.id]} />
          ))}
        {overlay?.(screen)}
      </div>
    </MotionConfig>
  );
}

function Piece({
  sheet: s,
  layer,
  custom,
  initial,
  delay,
  carried,
  still,
  pose,
}: {
  sheet: Sheet;
  layer: number;
  custom: Doc['customShapes'];
  initial: string;
  delay: number;
  carried?: boolean;
  still?: boolean;
  pose?: Pose;
}) {
  const idle = s.motion?.idle ?? 'none';
  const amount = s.motion?.amount ?? 0.5;
  const period = s.motion?.period ?? IDLE_PERIOD[idle];
  // A different phase per sheet, so neighbors never loop in step
  const phase = useMemo(() => ([...s.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7) % 97) / 97, [s.id]);
  // Where the loop is now, read off the clock when the piece mounts: a sheet carried into the
  // next screen is a new piece, and it picks the loop up where the old one was instead of
  // jumping back to its start. (Alternate loops take two periods to come round.)
  const [mounted] = useState(() => performance.now() / 1000);
  const cycle = idle === 'flutter' || idle === 'turn' ? period : period * 2;
  const idleDelay = -((mounted + phase * period) % cycle);
  const origin = `${s.x}px ${s.y}px`;
  // Paper hung from the top edge swings from where it hangs, not about its middle
  const idleOrigin = s.y - s.h / 2 <= 0 ? `${s.x}px 0px` : origin;
  return (
    <motion.div className={styles.piece} style={{ transformOrigin: origin }} initial={{ transform: initial }} animate={{ transform: REST }} transition={{ ...(carried ? CARRY : ARRIVE), delay }}>
      <div
        className={styles.idle}
        data-idle={still ? 'none' : idle}
        style={{ transformOrigin: idleOrigin, '--a': amount, '--p': `${period}s`, animationDelay: `${idleDelay}s` } as CSSProperties}
      >
        <Posed sheet={s} pose={pose}>
          <SheetView sheet={s} custom={custom} layer={layer} />
        </Posed>
      </div>
    </motion.div>
  );
}
