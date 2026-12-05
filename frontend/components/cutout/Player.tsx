'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { SheetView } from './SheetView';
import { fontVariables } from './fonts';
import { setFontRoot } from './geometry';
import { loadLibrary } from './shapes';
import { isDoc, normalizeDoc, type Doc, type Screen, type Sheet } from './model';
import { carry, IDLE_PERIOD, motionOf, offset, opposite, REST, shift, slidesOf, takesOf, type Slide } from './motion';
import styles from './player.module.css';

/**
 * Plays the Studio's screens as the story: one take of each slide, sheets
 * sliding on and off the table between them and idling while they show.
 *
 *   /cutout/play                     the story, with a panel to pick takes
 *   /cutout/play?screen=<id>&still   one screen at rest, nothing else (for checks and stills)
 */

/** Sheets travel the whole table, so they get a little longer than UI motion; no bounce, paper doesn't spring back */
const ARRIVE = { type: 'spring', visualDuration: 0.85, bounce: 0 } as const;
const LEAVE = { type: 'spring', visualDuration: 0.7, bounce: 0 } as const;
/** Leaving sheets get this head start before the next screen's begin to arrive */
const LEAD = 0.06;
const STAGGER = 0.06;
const PICKS = 'cutout-play-picks';
const SLIDE_SECONDS = 7;

type Step = { screen: Screen; from: Screen | null; dir: 1 | -1; n: number };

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
    ]).then(([d]) => {
      setFontRoot(rootRef.current);
      if (isDoc(d)) setDoc(normalizeDoc(d));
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
      <main ref={rootRef} className={`${styles.root} ${styles.still} ${fontVariables}`}>
        {sc && <Stage step={{ screen: sc, from: null, dir: 1, n: 0 }} doc={doc} still />}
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
      <div className={styles.phone}>
        <div className={styles.threads}>
          {slides.map((s, i) => (
            <span key={s.slide} data-done={i < at} data-on={i === at} style={{ '--dur': `${SLIDE_SECONDS}s` } as CSSProperties} data-auto={auto} />
          ))}
        </div>
        {step && <Stage key="stage" step={step} doc={doc} />}
        <button type="button" className={styles.back} aria-label="Previous slide" onClick={() => go(-1)} />
        <button type="button" className={styles.next} aria-label="Next slide" onClick={() => go(1)} />
      </div>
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
            Tap the right of the phone or → for next, ← for back, P to play, H to hide this. Picks are kept in this browser.
          </p>
        </aside>
      )}
    </div>
  );
}

/** One screen on the table, with the one before it on its way out. */
function Stage({ step, doc, still }: { step: Step; doc: Doc; still?: boolean }) {
  const { screen, from, dir } = step;
  const W = screen.width;
  const H = screen.height;
  const boxRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  const [gone, setGone] = useState<number>(-1);

  useLayoutEffect(() => {
    const el = boxRef.current?.parentElement;
    if (!el) return;
    const fit = () => setZoom(Math.min(el.clientWidth / W, el.clientHeight / H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  // Clear the screen that left once it's off the table
  useEffect(() => {
    const t = setTimeout(() => setGone(step.n), 2400);
    return () => clearTimeout(t);
  }, [step.n]);

  const custom = doc.customShapes;
  const leaving = from && gone !== step.n && from.id !== screen.id ? from : null;
  const carried = (s: Sheet) => motionOf(s, screen).enter === 'stay' && !!from?.sheets.find((x) => x.name === s.name && !x.hidden);

  const incoming = screen.sheets.map((s, i) => {
    const m = motionOf(s, screen);
    const prev = from?.sheets.find((x) => x.name === s.name && !x.hidden);
    let initial = REST;
    if (!still && from && from.id !== screen.id) {
      if (m.enter === 'stay') initial = prev ? carry(prev, s) : REST;
      else initial = shift(offset(s, dir === 1 ? m.enter : m.exit === 'stay' ? opposite(m.enter) : m.exit, W, H));
    }
    const delay = m.enter === 'stay' ? (m.delay ?? 0) : LEAD + (m.delay ?? 0) + i * STAGGER;
    return { s, i, initial, delay, stays: m.enter === 'stay' };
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
      return [{ s, i, to: shift(offset(s, way, W, H)), delay: (m.delay ?? 0) * 0.5 + (leaving.sheets.length - 1 - i) * STAGGER * 0.6 }];
    }) ?? [];

  return (
    <MotionConfig reducedMotion="user">
      <div ref={boxRef} className={styles.table} style={{ width: W, height: H, zoom, background: screen.background }}>
        {incoming
          .filter(under)
          .map((x) => (
            <Piece key={`${step.n}-${x.s.id}`} sheet={x.s} layer={x.i} custom={custom} initial={x.initial} delay={x.delay} still={still} />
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
            <SheetView sheet={x.s} custom={custom} layer={x.i} />
          </motion.div>
        ))}
        {incoming
          .filter((x) => !under(x))
          .map((x) => (
            <Piece key={`${step.n}-${x.s.id}`} sheet={x.s} layer={x.i} custom={custom} initial={x.initial} delay={x.delay} still={still} />
          ))}
      </div>
    </MotionConfig>
  );
}

function Piece({ sheet: s, layer, custom, initial, delay, still }: { sheet: Sheet; layer: number; custom: Doc['customShapes']; initial: string; delay: number; still?: boolean }) {
  const idle = s.motion?.idle ?? 'none';
  const amount = s.motion?.amount ?? 0.5;
  const period = s.motion?.period ?? IDLE_PERIOD[idle];
  // A different phase per sheet, so neighbors never loop in step
  const phase = useMemo(() => -((s.id.charCodeAt(1) * 7 + s.id.charCodeAt(2) * 13) % 97) / 97, [s.id]);
  const origin = `${s.x}px ${s.y}px`;
  return (
    <motion.div className={styles.piece} style={{ transformOrigin: origin }} initial={{ transform: initial }} animate={{ transform: REST }} transition={{ ...ARRIVE, delay }}>
      <div
        className={styles.idle}
        data-idle={still ? 'none' : idle}
        style={{ transformOrigin: origin, '--a': amount, '--p': `${period}s`, animationDelay: `${phase * period}s` } as CSSProperties}
      >
        <SheetView sheet={s} custom={custom} layer={layer} />
      </div>
    </motion.div>
  );
}
