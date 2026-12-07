'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@vercel/analytics';
import { Stage, type Step } from '@/components/cutout/Player';
import { fontVariables } from '@/components/cutout/fonts';
import { setFontRoot } from '@/components/cutout/geometry';
import { registerShapes, type ShapeDef } from '@/components/cutout/shapes';
import type { CustomShape, Screen } from '@/components/cutout/model';
import story from '@/designs/story-2026.json';
import { beatsFor, type Answers, type Beat } from '@/lib/wrapped/story26/beats';
import { clearStats } from '@/lib/wrapped/store';
import type { WrappedStats } from '@/lib/wrapped/types';
import { useImageExport } from '@/hooks/useImageExport';
import styles from './story26.module.css';

/**
 * Goodreads Wrapped 2026: the Studio's 2026 take, played with the reader's
 * numbers. Screens come from designs/story-2026.json (mirrored out of Cutout
 * Studio on save), so restyling a slide in the Studio restyles the story.
 *
 * The paper moves exactly as it does in the Studio's player (the same Stage):
 * sheets slide on and off between slides, and a sheet named the same on both
 * sides of a step is carried across. The four questions are clear buttons laid
 * over the paper they belong to, in the table's own design px.
 */

const TEMPLATES = (story as unknown as { screens: Screen[] }).screens;
const DOC = { customShapes: ((story as { customShapes?: CustomShape[] }).customShapes ?? []) as CustomShape[] };
registerShapes((story as unknown as { libraryShapes?: ShapeDef[] }).libraryShapes ?? []);

/** Faces the screens set type in, loaded up front: text is measured to fit it. */
const FACES = ['--font-display', '--font-serif', '--font-blackletter', '--font-aktura', '--font-mono-plex'];
/** A press longer than this pauses the slide instead of moving on. */
const HOLD_MS = 200;
/** How long the seal has to be held down. */
const SEAL_MS = 1100;
/** The design's own shape; a wide window gets a phone of it, centered. */
const ASPECT = 1080 / 1920;

async function loadFaces(root: HTMLElement) {
  const css = getComputedStyle(root);
  const loads = FACES.flatMap((v) => {
    const family = css.getPropertyValue(v).trim();
    if (!family) return [];
    return [`400 40px ${family}`, `italic 400 40px ${family}`].map((f) => document.fonts.load(f).catch(() => []));
  });
  await Promise.all(loads);
  await document.fonts.ready;
}

/** The frame the story plays in: the whole window on a phone, a phone-shaped frame on anything wider. */
function useFrame() {
  const [size, setSize] = useState<{ w: number; h: number; fill: boolean } | null>(null);
  useLayoutEffect(() => {
    const fit = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      if (W / H <= 0.7) return setSize({ w: W, h: H, fill: true });
      const h = Math.min(H - 48, 960);
      setSize({ w: Math.round(h * ASPECT), h: Math.round(h), fill: false });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return size;
}

export default function Story26({ stats }: { stats: WrappedStats }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    setFontRoot(root);
    loadFaces(root).then(() => {
      // Measure again now the real faces are in
      setFontRoot(root);
      setReady(true);
    });
  }, []);

  const built = useMemo(() => (ready ? beatsFor(stats, TEMPLATES) : null), [ready, stats]);

  return (
    <main ref={rootRef} className={`${styles.root} ${fontVariables}`}>
      <h1 className="sr-only">Your Goodreads Wrapped 2026</h1>
      {built && <Player beats={built.beats} imageFor={built.imageFor} title={built.facts.title} />}
    </main>
  );
}

function Player({ beats, imageFor, title }: { beats: Beat[]; imageFor: (a: Answers) => Screen; title: string }) {
  const router = useRouter();
  const frame = useFrame();
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState<Step>(() => ({ screen: beats[0].screen({}), from: null, dir: 1, n: 0 }));
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holding = useRef(false);

  const beat = beats[at];
  const waiting = !!beat.wait && beat.seconds(answers) === 0;
  const seconds = beat.seconds(answers);
  const last = at === beats.length - 1;

  // Show the beat's screen for the answers so far; a new screen is a new step
  const show = useCallback((screen: Screen, dir: 1 | -1) => {
    setStep((prev) => (prev.screen === screen ? prev : { screen, from: prev.screen, dir, n: prev.n + 1 }));
  }, []);

  const go = useCallback(
    (d: 1 | -1) => {
      const i = at + d;
      if (i < 0 || i >= beats.length) return;
      // A question holds the story until it's answered; going back is always fine
      if (d === 1 && waiting) return;
      setAt(i);
      show(beats[i].screen(answers), d);
    },
    [at, beats, answers, waiting, show],
  );

  const answer = useCallback(
    (patch: Answers) => {
      const next = { ...answers, ...patch };
      setAnswers(next);
      show(beat.screen(next), 1);
      track('Answered', { slide: beat.id });
    },
    [answers, beat, show],
  );

  useEffect(() => {
    track('Viewed Slide', { slide: beat.id });
  }, [beat.id]);

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('button, a')) return;
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') router.push('/make');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, router]);

  // Tap the left third to go back, anywhere else to go on; press and hold to pause
  const isControl = (e: PointerEvent) => (e.target as HTMLElement).closest('button, a');
  const onPointerDown = (e: PointerEvent) => {
    if (isControl(e) || !e.isPrimary) return;
    holding.current = false;
    holdTimer.current = setTimeout(() => {
      holding.current = true;
      setHeld(true);
    }, HOLD_MS);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (isControl(e) || !e.isPrimary) return;
    clearTimeout(holdTimer.current);
    if (holding.current) {
      holding.current = false;
      setHeld(false);
      return;
    }
    const { left, width } = e.currentTarget.getBoundingClientRect();
    go(e.clientX - left < width / 3 ? -1 : 1);
  };
  const onPointerCancel = () => {
    clearTimeout(holdTimer.current);
    holding.current = false;
    setHeld(false);
  };

  const exportImage = useImageExport();
  const [saving, setSaving] = useState(false);
  const imageRef = useRef<HTMLDivElement>(null);
  const save = async () => {
    setSaving(true);
    // Let the full-size copy mount and paint before it's photographed
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      if (imageRef.current) await exportImage(imageRef.current, 'goodreads-wrapped-2026.png');
      track('Saved image');
    } finally {
      setSaving(false);
    }
  };

  if (!frame) return null;
  const paused = held || hidden;

  return (
    <div className={styles.area}>
      <div
        className={styles.frame}
        data-fill={frame.fill}
        style={{ width: frame.w, height: frame.h }}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        aria-roledescription="slide"
        aria-label={`${at + 1} of ${beats.length}`}
      >
        <Stage
          step={step}
          doc={DOC}
          w={frame.w}
          h={frame.h}
          viewport={frame.w}
          overlay={(screen) => <Controls screen={screen} beat={beat} answers={answers} answer={answer} />}
        />

        <div className={styles.threads} aria-hidden>
          {beats.map((b, i) => (
            <span key={b.id}>
              <i
                key={i === at ? `${at}-${step.n}` : 'idle'}
                data-state={i < at ? 'done' : i > at ? 'todo' : seconds > 0 ? 'on' : waiting ? 'wait' : 'done'}
                data-paused={paused || undefined}
                style={{ '--dur': `${seconds}s` } as CSSProperties}
                onAnimationEnd={i === at && !last ? () => go(1) : undefined}
              />
            </span>
          ))}
        </div>

        {last && (
          <div className={styles.actions}>
            <button type="button" className={styles.action} onClick={save} disabled={saving}>
              {saving ? 'Saving…' : 'Save image'}
            </button>
            <button
              type="button"
              className={styles.action}
              data-quiet
              onClick={() => {
                clearStats();
                router.push('/make');
              }}
            >
              Start over
            </button>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {last ? `You are a ${title}.` : ''}
        </p>
      </div>

      {saving && (
        // The summary at full story size, off screen, for the saved image. The photographed
        // box is the inner one: its own styles are cloned, so it mustn't be the one moved away
        <div className={styles.image} aria-hidden>
          <div ref={imageRef} className={styles.imageInner}>
            <Stage step={{ screen: imageFor(answers), from: null, dir: 1, n: 0 }} doc={DOC} still w={1080} h={1920} viewport={frame.w} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- controls -- */

/** Clear hit area laid over a sheet as the table shows it, turned with it. */
function over(screen: Screen, id: string, pad = 0): CSSProperties | null {
  const s = screen.sheets.find((x) => x.id === id);
  if (!s) return null;
  return {
    left: s.x - s.w / 2 - pad,
    top: s.y - s.h / 2 - pad,
    width: s.w + pad * 2,
    height: s.h + pad * 2,
    transform: `rotate(${s.rotation}deg)`,
  };
}

const labelOf = (screen: Screen, id: string) =>
  screen.sheets
    .flatMap((s) => s.marks)
    .find((m) => m.id === id)
    ?.text.replace(/\n/g, ' ') ?? '';

function Controls({ screen, beat, answers, answer }: { screen: Screen; beat: Beat; answers: Answers; answer: (a: Answers) => void }) {
  if (beat.wait === 'quiz' && answers.quiz === undefined && screen.id === 'gw26-quiz') {
    return (
      <div role="group" aria-label="What was your top genre this year?">
        {[0, 1, 2, 3].map((i) => {
          const style = over(screen, `g26-quiz-tag-${i}`, 12);
          return style && <button key={i} type="button" className={styles.hit} style={style} onClick={() => answer({ quiz: i })} aria-label={labelOf(screen, `g26-quiz-label-${i}`)} />;
        })}
        <Hit screen={screen} id="g26-quiz-skip" label="I’d rather not know" onClick={() => answer({ quiz: 'skip' })} />
      </div>
    );
  }
  if (beat.wait === 'hot' && !answers.hot && screen.id === 'gw26-hottake') {
    return (
      <div role="group" aria-label="Did you rate it higher or lower than everyone else?">
        <Hit screen={screen} id="g26-hottake-choice-0" label="Higher" onClick={() => answer({ hot: 'higher' })} />
        <Hit screen={screen} id="g26-hottake-choice-1" label="Lower" onClick={() => answer({ hot: 'lower' })} />
      </div>
    );
  }
  if (beat.wait === 'boty' && answers.boty === undefined && screen.id === 'gw26-boty') {
    return (
      <div role="group" aria-label="Your book of the year?">
        <Hit screen={screen} id="g26-boty-plate-0" label={labelOf(screen, 'g26-boty-plate-title-0')} onClick={() => answer({ boty: 0 })} />
        <Hit screen={screen} id="g26-boty-plate-1" label={labelOf(screen, 'g26-boty-plate-title-1')} onClick={() => answer({ boty: 1 })} />
      </div>
    );
  }
  if (beat.wait === 'seal' && !answers.seal && screen.id === 'gw26-title') {
    return <Seal screen={screen} onOpen={() => answer({ seal: true })} />;
  }
  return null;
}

function Hit({ screen, id, label, onClick }: { screen: Screen; id: string; label: string; onClick: () => void }) {
  const style = over(screen, id, 12);
  return style && <button type="button" className={styles.hit} style={style} onClick={onClick} aria-label={label} />;
}

/**
 * Press and hold the wax seal to break it. A ring fills around it at a steady
 * pace while it's held (linear: it's a timer); let go early and it runs back.
 */
function Seal({ screen, onOpen }: { screen: Screen; onOpen: () => void }) {
  const [down, setDown] = useState(false);
  // The ring is drawn by a CSS transition; the timer is what opens it (transitionend isn't dependable mid-render)
  const open = useRef(onOpen);
  useEffect(() => {
    open.current = onOpen;
  });
  useEffect(() => {
    if (!down) return;
    const t = setTimeout(() => open.current(), SEAL_MS);
    return () => clearTimeout(t);
  }, [down]);
  const seal = screen.sheets.find((s) => s.id === 'g26-title-seal');
  if (!seal) return null;
  const r = Math.max(seal.w, seal.h) / 2 + 34;
  const size = r * 2 + 24;
  const around = 2 * Math.PI * r;

  const press = () => setDown(true);
  const release = () => setDown(false);
  const key = (e: ReactKeyboardEvent, isDown: boolean) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (isDown && e.repeat) return;
    setDown(isDown);
  };

  return (
    <>
      <svg className={styles.ring} width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ left: seal.x - size / 2, top: seal.y - size / 2 }} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className={styles.ringTrack} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className={styles.ringFill}
          data-down={down || undefined}
          style={{ strokeDasharray: around, strokeDashoffset: down ? 0 : around, '--hold': `${SEAL_MS}ms` } as CSSProperties}
        />
      </svg>
      <button
        type="button"
        className={`${styles.hit} ${styles.sealHit}`}
        style={over(screen, 'g26-title-seal', 28)!}
        aria-label="Press and hold the seal to open it"
        onPointerDown={(e) => {
          // Keep the hold while the finger wanders off the seal
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          press();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={(e) => key(e, true)}
        onKeyUp={(e) => key(e, false)}
        onBlur={release}
        onContextMenu={(e) => e.preventDefault()}
      />
    </>
  );
}
