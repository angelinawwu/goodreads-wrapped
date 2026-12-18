'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@vercel/analytics';
import { Stage, type Pose, type Step } from '@/components/cutout/Player';
import { fontVariables } from '@/components/cutout/fonts';
import type { Screen } from '@/components/cutout/model';
import { DOC, TEMPLATES, useFaces, useFrame } from './frame';
import { beatsFor, type Answers, type Beat } from '@/lib/wrapped/story26/beats';
import { clearStats } from '@/lib/wrapped/store';
import type { WrappedStats } from '@/lib/wrapped/types';
import { useImageExport } from '@/hooks/useImageExport';
import { cancelHaptic, doorStrain, haptic } from '@/lib/haptics';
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

/** A press longer than this pauses the slide instead of moving on. */
const HOLD_MS = 200;
/** How long the doors have to be held before they give. */
const DOOR_MS = 1100;
/** Let go early: the paper settles back, quickly. */
const SETTLE = '200ms cubic-bezier(0.23, 1, 0.32, 1)';

/** The frame the story plays in: the whole window on a phone, a phone-shaped frame on anything wider. */
export default function Story26({ stats }: { stats: WrappedStats }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const ready = useFaces(rootRef);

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
  // Live poses for the paper a control is touching (a ribbon tugged, the doors pulled ajar)
  const [poses, setPoses] = useState<Record<string, Pose>>({});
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
      // Whatever the pointer was pressing settles back as the answer arrives, in step with the
      // paper that's carried (a picked ribbon is taken the rest of the way down by the carry)
      setPoses((p) => Object.fromEntries(Object.entries(p).map(([id, v]) => [id, { ...v, transform: 'none', transition: '0.8s cubic-bezier(0.645, 0.045, 0.355, 1)' }])));
      show(beat.screen(next), 1);
      track('Answered', { slide: beat.id });
    },
    [answers, beat, show],
  );

  useEffect(() => {
    track('Viewed Slide', { slide: beat.id });
    // A new slide starts with every sheet where the story put it
    setPoses({});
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
      haptic('selection');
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
      haptic('success');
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
          poses={poses}
          overlay={(screen) => <Controls screen={screen} beat={beat} answers={answers} answer={answer} pose={setPoses} />}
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
          {last ? `You are ${title}.` : ''}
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

type SetPoses = (fn: (p: Record<string, Pose>) => Record<string, Pose>) => void;

const fine = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

function Controls({ screen, beat, answers, answer, pose }: { screen: Screen; beat: Beat; answers: Answers; answer: (a: Answers) => void; pose: SetPoses }) {
  if (beat.wait === 'quiz' && answers.quiz === undefined && screen.id === 'gw26-quiz') {
    return (
      <div role="group" aria-label="What was your top genre this year?">
        {[0, 1, 2, 3].map((i) => (
          <Ribbon key={i} screen={screen} i={i} pose={pose} onPick={() => answer({ quiz: i })} />
        ))}
        <Hit screen={screen} id="g26-quiz-skip" label="I’d rather not know" onClick={() => answer({ quiz: 'skip' })} pose={pose} />
      </div>
    );
  }
  if (beat.wait === 'hot' && !answers.hot && screen.id === 'gw26-hottake') {
    return (
      <div role="group" aria-label="Did you rate it higher or lower than everyone else?">
        <Hit screen={screen} id="g26-hottake-choice-0" label="Higher" onClick={() => answer({ hot: 'higher' })} pose={pose} />
        <Hit screen={screen} id="g26-hottake-choice-1" label="Lower" onClick={() => answer({ hot: 'lower' })} pose={pose} />
      </div>
    );
  }
  if (beat.wait === 'boty' && answers.boty === undefined && screen.id === 'gw26-boty') {
    return (
      <div role="group" aria-label="Your book of the year?">
        <Hit screen={screen} id="g26-boty-plate-0" label={labelOf(screen, 'g26-boty-plate-title-0')} onClick={() => answer({ boty: 0 })} pose={pose} />
        <Hit screen={screen} id="g26-boty-plate-1" label={labelOf(screen, 'g26-boty-plate-title-1')} onClick={() => answer({ boty: 1 })} pose={pose} />
      </div>
    );
  }
  if (beat.wait === 'seal' && !answers.seal && screen.id === 'gw26-title') {
    return <Doors screen={screen} pose={pose} onOpen={() => answer({ seal: true })} />;
  }
  return null;
}

/**
 * A clear button over a sheet. The paper answers the pointer itself: it lifts a touch under a
 * hovering mouse and presses in under a finger, so the slide feels like it heard the tap.
 */
function Hit({ screen, id, label, onClick, pose }: { screen: Screen; id: string; label: string; onClick: () => void; pose?: SetPoses }) {
  const style = over(screen, id, 12);
  if (!style) return null;
  const to = (transform: string, transition: string) => pose?.((p) => ({ ...p, [id]: { transform, transition } }));
  return (
    <button
      type="button"
      className={styles.hit}
      style={style}
      onClick={() => {
        haptic('light');
        onClick();
      }}
      aria-label={label}
      onPointerEnter={() => fine() && to('scale(1.015)', '200ms ease')}
      onPointerLeave={() => to('none', SETTLE)}
      onPointerDown={() => to('scale(0.97)', '150ms cubic-bezier(0.25, 0.46, 0.45, 0.94)')}
      onPointerUp={() => to(fine() ? 'scale(1.015)' : 'none', SETTLE)}
    />
  );
}

/**
 * A bookmark ribbon you pull to answer. It gives a little under a pointer that hovers it,
 * more under a press, and the answer itself pulls it the rest of the way (the next screen
 * carries it down). Pulled ribbons hang from the top edge, so they only move down.
 */
function Ribbon({ screen, i, pose, onPick }: { screen: Screen; i: number; pose: SetPoses; onPick: () => void }) {
  const id = `g26-quiz-ribbon-${i}`;
  const style = over(screen, id, 12);
  if (!style) return null;
  const to = (y: number, transition: string) => pose((p) => ({ ...p, [id]: { transform: `translateY(${y}px)`, transition } }));
  return (
    <button
      type="button"
      className={styles.hit}
      style={style}
      aria-label={labelOf(screen, `g26-quiz-label-${i}`)}
      onPointerEnter={() => fine() && to(14, '200ms ease')}
      onPointerLeave={() => to(0, SETTLE)}
      onPointerDown={() => to(36, '150ms cubic-bezier(0.25, 0.46, 0.45, 0.94)')}
      onClick={() => {
        haptic('medium');
        onPick();
      }}
    />
  );
}

/**
 * Press and hold the doors to open them. While they're held they're pulled ajar at a
 * steady pace (linear: the hold is a timer); let go early and they settle shut. Held long
 * enough, they give, and the story swings them off to either side. The hand feels it too:
 * creaks that quicken as they're pulled, a thunk as they give, and nothing once let go.
 */
function Doors({ screen, pose, onOpen }: { screen: Screen; pose: SetPoses; onOpen: () => void }) {
  const [down, setDown] = useState(false);
  const open = useRef(onOpen);
  useEffect(() => {
    open.current = onOpen;
  });
  useEffect(() => {
    const ajar = `${DOOR_MS}ms linear`;
    pose((p) => ({
      ...p,
      'g26-title-door-L': down ? { transform: 'translateX(-54px) rotate(-1.2deg)', transition: ajar, hinge: 'left' } : { transform: 'none', transition: SETTLE, hinge: 'left' },
      'g26-title-door-R': down ? { transform: 'translateX(54px) rotate(1.2deg)', transition: ajar, hinge: 'right' } : { transform: 'none', transition: SETTLE, hinge: 'right' },
    }));
    if (!down) return;
    // The timer is what opens them (transitionend isn't dependable mid-render)
    const t = setTimeout(() => open.current(), DOOR_MS);
    return () => clearTimeout(t);
  }, [down, pose]);

  const l = screen.sheets.find((s) => s.id === 'g26-title-door-L');
  const r = screen.sheets.find((s) => s.id === 'g26-title-door-R');
  if (!l || !r) return null;
  const left = l.x - l.w / 2;
  const top = Math.min(l.y - l.h / 2, r.y - r.h / 2);

  // Started and stopped in the press itself, not an effect, so it's inside the gesture
  const press = (isDown: boolean) => {
    if (isDown === down) return;
    setDown(isDown);
    if (isDown) haptic(doorStrain(DOOR_MS));
    else cancelHaptic();
  };

  const key = (e: ReactKeyboardEvent, isDown: boolean) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (isDown && e.repeat) return;
    press(isDown);
  };

  return (
    <button
      type="button"
      className={`${styles.hit} ${styles.holdHit}`}
      style={{ left, top, width: r.x + r.w / 2 - left, height: Math.max(l.y + l.h / 2, r.y + r.h / 2) - top }}
      aria-label="Press and hold the doors to open them"
      onPointerDown={(e) => {
        // Keep the hold while the finger wanders
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        press(true);
      }}
      onPointerUp={() => press(false)}
      onPointerCancel={() => press(false)}
      onKeyDown={(e) => key(e, true)}
      onKeyUp={(e) => key(e, false)}
      onBlur={() => press(false)}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
