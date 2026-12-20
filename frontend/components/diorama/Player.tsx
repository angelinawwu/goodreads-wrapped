'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { cameraAt, pageAt } from './anim';
import { buildPiece, loadPlates } from './assets';
import { fillText, passes, playAs, skippedScreens } from './data';
import { cardsFor, endKitOf } from './ends';
import { upgradeBook } from './link';
import type { Project } from './model';
import PlayerEnds from './PlayerEnds';
import { World } from './world';
import s from './player.module.css';

/**
 * A Diorama book played for one reader: their story's tokens (lib/wrapped/story)
 * in every {token}, "show when", "fill from" and cover slot, and only the screens
 * their story has (Screen.when). It plays like the Studio's tap-through Present:
 * each screen plays out its rest and waits for a tap; a hold screen waits for a
 * press and hold; an auto one moves on by itself. Screens the reader skips are
 * flown straight past, quickly. After the last screen come the end cards this
 * reader gets (PlayerEnds), to keep.
 */

/** How much faster the camera flies past a screen the reader skips */
const PAST = 4;
/** Longest the book waits for its pieces before starting anyway, ms */
const PRELOAD_CAP = 8000;

type Run = { to: number; then?: () => void };

export default function Player({ book, tokens, onDone }: { book: Project; tokens: Record<string, string>; onDone?: () => void }) {
  const project = useMemo(() => upgradeBook(book), [book]);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const [ready, setReady] = useState(false);
  // Where the reader is: the screen it rests on (index into the book's screens), and whether a press-and-hold moves it on
  const [at, setAt] = useState<{ index: number; resting: boolean }>({ index: 0, resting: false });
  // A press and hold in progress: where it's held, as a fraction of the frame, for its ring
  const [held, setHeldState] = useState<{ x: number; y: number } | null>(null);
  const heldRef = useRef(false);
  const setHeld = (v: { x: number; y: number } | null) => {
    heldRef.current = !!v;
    setHeldState(v);
  };
  const ctl = useRef<ReturnType<typeof controller> | null>(null);
  // On the end cards, after the last screen
  const [ends, setEndsState] = useState(false);
  const endsRef = useRef(false);
  const atEnd = useRef(false);
  const setEnds = (v: boolean) => {
    endsRef.current = v;
    setEndsState(v);
  };

  const screens = project.screens;
  const skipped = useMemo(() => skippedScreens(project, { ...project.sample, ...tokens }), [project, tokens]);
  const shown = useMemo(() => screens.map((_, i) => i).filter((i) => !skipped.has(screens[i].id)), [screens, skipped]);
  // The end cards this reader gets: the classic one, their archetype's and their top genre's
  const cards = useMemo(() => {
    const picks = cardsFor(endKitOf(project), { ...project.sample, ...tokens });
    return [picks.classic, picks.archetype, picks.genre].filter((c) => !!c);
  }, [project, tokens]);

  useEffect(() => {
    // The reader's data, over the book's sample, for as long as their story is up
    playAs(tokens);
    const world = new World(canvasRef.current!);
    const c = controller(project, skipped, (index, resting) => {
      setAt({ index, resting });
      // A last screen that moves on by itself goes on to the cards once it has rested
      if (resting && cards.length && screens[index].advance === 'auto' && nextShown(shown, index) < 0) setEnds(true);
    });
    ctl.current = c;
    let raf = 0;
    let last = performance.now();
    let size = { w: 0, h: 0 };
    let alive = true;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      c.tick(dt);
      const el = frameRef.current;
      // The end cards cover the stage: nothing to draw under them
      if (!el || endsRef.current) return;
      const w = el.clientWidth, h = el.clientHeight;
      if (w !== size.w || h !== size.h) {
        size = { w, h };
        world.setSize(w, h, Math.min(2, window.devicePixelRatio || 1));
      }
      const pane = { x: 0, y: 0, w, h };
      const board = { zoom: w / project.frame.w, x: 0, y: 0 };
      const eye = cameraAt(project, c.time);
      const idleT = c.idle;
      world.pose(c.time, eye, [], true, idleT);
      world.aimScreen(eye, pane, board);
      world.render('screen', pane, h, { showHelpers: false, eye, gizmoOn: false });
      const turn = pageAt(project, c.time);
      if (turn) world.renderPageTurn(turn, pane, h, board, c.time, eye, [], idleT);
      if (ringRef.current) ringRef.current.style.strokeDashoffset = String(RING * (1 - c.holdProgress()));
      // Arrived, or let go and run back: the ring goes
      if (heldRef.current && !c.holding()) {
        heldRef.current = false;
        setHeldState(null);
      }
    };

    (async () => {
      // Plates first (a layer's size comes from its plate), then every piece, so nothing pops in mid-flight
      await loadPlates().catch(() => []);
      if (!alive) return;
      world.sync(project);
      const pieces = Promise.all(project.layers.map((l) => buildPiece(l, project).catch(() => null)));
      await Promise.race([pieces, new Promise((r) => setTimeout(r, PRELOAD_CAP))]);
      if (!alive) return;
      setReady(true);
      raf = requestAnimationFrame(loop);
      c.start();
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      world.dispose();
      playAs(null);
      ctl.current = null;
    };
  }, [project, skipped, tokens, cards, screens, shown]);

  // Keys: → Space Enter on, ← back, Esc out. Space or Enter held on a hold screen holds.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const c = ctl.current;
      if (!c || e.metaKey || e.ctrlKey || e.altKey) return;
      if (endsRef.current) {
        if (e.key === 'Escape') onDone?.();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        if (c.holdable()) {
          c.holdStart();
          setHeld({ x: 0.5, y: 0.86 });
        } else if (atEnd.current) setEnds(true);
        else c.next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        c.back();
      } else if (e.key === 'Escape') onDone?.();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') ctl.current?.holdEnd();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [onDone]);

  const press = useRef<{ hold: boolean } | null>(null);
  const ended = at.resting && nextShown(shown, at.index) < 0;
  // Resting on the last screen with cards to come: a tap on goes to them
  useEffect(() => {
    atEnd.current = ended && cards.length > 0;
  }, [ended, cards.length]);
  const again = () => {
    setEnds(false);
    ctl.current?.restart();
  };
  const step = shown.indexOf(at.index);
  // What the screen says, for screen readers: the canvas has no text of its own
  const words = useMemo(() => {
    const sample = { ...project.sample, ...tokens };
    const id = screens[at.index]?.id;
    return project.layers
      .filter((l) => l.screen === id && l.source.kind === 'text' && !l.hidden && passes(l, sample))
      .map((l) => (l.source.kind === 'text' ? fillText(l.source.text, sample).trim() : ''))
      .filter(Boolean)
      .join(' ');
  }, [project, tokens, screens, at.index]);

  return (
    <div className={s.root} style={{ background: project.background }}>
      <div
        ref={frameRef}
        className={s.frame}
        style={{ aspectRatio: `${project.frame.w} / ${project.frame.h}`, ['--frame-ratio' as string]: project.frame.w / project.frame.h }}
        onPointerDown={(e) => {
          const c = ctl.current;
          if (!c || e.button !== 0) return;
          press.current = { hold: c.holdable() };
          if (!press.current.hold) return;
          c.holdStart();
          const r = e.currentTarget.getBoundingClientRect();
          setHeld({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
        }}
        onPointerUp={(e) => {
          const c = ctl.current, p = press.current;
          press.current = null;
          if (!c || !p) return;
          // A press that started a hold never also taps on, even once the hold has arrived
          if (p.hold) return c.holdEnd();
          const r = e.currentTarget.getBoundingClientRect();
          if (e.clientX - r.left < r.width * 0.28) c.back();
          else if (atEnd.current) setEnds(true);
          else c.next();
        }}
        onPointerCancel={() => {
          press.current = null;
          ctl.current?.holdEnd();
        }}
        role="button"
        tabIndex={-1}
        data-screen={screens[at.index]?.id}
        data-resting={at.resting}
        aria-label="Your story. Tap to go on, or tap the left edge to go back."
      >
        <canvas ref={canvasRef} className={s.canvas} />
        <p className={s.said} aria-live="polite">
          {words}
        </p>
        {ends && <PlayerEnds project={project} cards={cards} onAgain={again} onDone={onDone} />}
        {ready && shown.length + (cards.length ? 1 : 0) > 1 && (
          <div className={s.progress} aria-hidden>
            {shown.map((i, n) => (
              <span key={i} data-on={ends || n <= step} />
            ))}
            {cards.length > 0 && <span data-on={ends} />}
          </div>
        )}
        {!ready && <p className={s.loading}>Setting the stage…</p>}
        {held && (
          // Fills round the finger as the press is held; the book says "press and hold" itself
          <svg className={s.hold} style={{ left: `${held.x * 100}%`, top: `${held.y * 100}%` }} width="64" height="64" viewBox="0 0 44 44" aria-hidden>
            <circle cx="22" cy="22" r="19" className={s.holdTrack} />
            <circle ref={ringRef} cx="22" cy="22" r="19" className={s.holdFill} strokeDasharray={RING} strokeDashoffset={RING} />
          </svg>
        )}
        {ended && !cards.length && onDone && (
          <div className={s.end} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => ctl.current?.restart()}>
              Watch again
            </button>
            <button type="button" onClick={onDone}>
              Start over
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const RING = 2 * Math.PI * 19;

const nextShown = (shown: number[], i: number) => shown.find((j) => j > i) ?? -1;
const prevShown = (shown: number[], i: number) => shown.findLast((j) => j < i) ?? -1;

/**
 * The playhead, outside React: it runs every frame. Time only ever plays forward through
 * runs (a tap's travel and the rest after it), or snaps back (← and a released hold).
 */
function controller(project: Project, skipped: Set<string>, onAt: (index: number, resting: boolean) => void) {
  const screens = project.screens;
  const shown = screens.map((_, i) => i).filter((i) => !skipped.has(screens[i].id));
  const restEnd = (i: number) => screens[i].t + screens[i].hold;
  /** The screen the camera is travelling to or resting on at time t */
  const headingTo = (t: number) => {
    const i = screens.findIndex((_, k) => t < restEnd(k) - 1e-4);
    return i < 0 ? screens.length - 1 : i;
  };
  /** Where a run onto screen i ends: its rest, or on through the screens after it that move on by themselves */
  const stopFor = (i: number) => {
    let k = i;
    while (screens[k].advance === 'auto' && nextShown(shown, k) >= 0) k = nextShown(shown, k);
    return k;
  };

  let time = 0;
  /**
   * The idle loops' (sway, float…) own clock: wall time, always moving forward at
   * one speed, so a tap, a step back, a hold let go or a fly-past never jolts them
   */
  let idle = 0;
  let run: Run | null = null;
  let resting = -1;
  let hold: { from: number; to: number; onto: number; arrived: boolean } | null = null;
  let rewind: { from: number; to: number; u: number } | null = null;

  const settle = (i: number) => {
    resting = i;
    onAt(i, true);
  };
  const go = (to: number, i: number, then?: () => void) => {
    resting = -1;
    rewind = null;
    run = { to, then };
    onAt(i, false);
  };
  /** Plays on from now onto shown screen i, through its rest */
  const onto = (i: number) => {
    const k = stopFor(i);
    go(restEnd(k), i, () => settle(k));
  };

  return {
    get time() {
      return time;
    },
    get idle() {
      return idle;
    },
    start() {
      time = 0;
      if (!shown.length) return;
      // The first screen this reader sees; anything before it is flown past
      onto(shown[0]);
    },
    restart() {
      hold = null;
      this.start();
    },
    tick(dt: number) {
      idle += dt;
      if (rewind) {
        // A hold let go early: the travel runs back, quickly
        rewind.u = Math.min(1, rewind.u + dt / 0.26);
        time = rewind.from + (rewind.to - rewind.from) * (1 - Math.pow(1 - rewind.u, 4));
        if (rewind.u >= 1) rewind = null;
        return;
      }
      if (hold && !hold.arrived) {
        time = Math.min(hold.to, time + dt * (skipped.has(screens[headingTo(time)].id) ? PAST : 1));
        if (time >= hold.to - 1e-4) {
          hold.arrived = true;
          onto(hold.onto);
        }
        return;
      }
      if (!run) return;
      time = Math.min(run.to, time + dt * (skipped.has(screens[headingTo(time)].id) ? PAST : 1));
      if (time >= run.to - 1e-4) {
        const then = run.then;
        run = null;
        then?.();
      }
    },
    /** On to the next screen, cutting short whatever is left of this one's rest. Mid-travel, it carries on. */
    next() {
      if (hold || rewind) return;
      const here = resting >= 0 ? resting : headingTo(time);
      // Still on the way there: let it arrive
      if (resting < 0 && time < screens[here].t) return;
      if (screens[here].advance === 'hold' && nextShown(shown, here) >= 0) return;
      const j = nextShown(shown, here);
      if (j < 0) return;
      time = Math.max(time, restEnd(here));
      onto(j);
    },
    /** Back to the screen before, played from its arrival */
    back() {
      if (hold) return;
      const here = resting >= 0 ? resting : headingTo(time);
      const i = prevShown(shown, here);
      if (i < 0) return;
      hold = null;
      time = screens[i].t;
      onto(i);
    },
    holdable() {
      return resting >= 0 && screens[resting].advance === 'hold' && nextShown(shown, resting) >= 0;
    },
    holdStart() {
      if (!this.holdable() || hold) return;
      const from = restEnd(resting);
      const j = nextShown(shown, resting);
      rewind = null;
      time = Math.max(time, from);
      hold = { from, to: screens[j].t, onto: j, arrived: false };
    },
    holdEnd() {
      const h = hold;
      if (!h) return;
      hold = null;
      if (!h.arrived) rewind = { from: time, to: h.from, u: 0 };
    },
    /** A hold is being pressed (or has just arrived, until the rest after it) */
    holding() {
      return !!hold && !hold.arrived;
    },
    holdProgress() {
      if (!hold) return 0;
      return Math.min(1, Math.max(0, (time - hold.from) / Math.max(0.01, hold.to - hold.from)));
    },
  };
}
