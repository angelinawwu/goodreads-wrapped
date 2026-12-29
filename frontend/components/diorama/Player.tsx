'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Hand, Maximize, Minimize, Pause, Play } from 'lucide-react';
import { useFullscreen } from '@/hooks/useFullscreen';
import { cameraAt, pageAt } from './anim';
import { buildPiece, loadPlates } from './assets';
import { fillText, passes, playAs, skippedScreens } from './data';
import { cardsFor, endKitOf } from './ends';
import { DioramaFx, graveyardLightningAt } from './fx';
import { fitReader } from './fitReader';
import { upgradeBook } from './link';
import type { Project } from './model';
import PlayerEnds from './PlayerEnds';
import { fitToDevice, groupsOf, keepInView, type Box, type Fit, type Group, type Responsive } from './responsive';
import { createLookDrag } from './useLookDrag';
import { doorOrder, doorOutlines, World } from './world';
import s from './player.module.css';

/**
 * A Diorama book played for one reader: their story's tokens (lib/wrapped/story)
 * in every {token}, "show when", "fill from" and cover slot, and only the screens
 * their story has (Screen.when). It plays like the Studio's tap-through Present:
 * each screen plays out its rest and waits for a tap; a hold screen waits for a
 * press and hold; an auto one moves on by itself. Screens the reader skips are
 * flown straight past, quickly. After the last screen come the end cards this
 * reader gets (PlayerEnds), to keep. Like a story, it also autoplays: each screen's
 * bar fills across its play and DWELL seconds of rest, then it moves on by itself
 * (a hold screen still waits for its hold; a finger down pauses).
 */

/** How much faster the camera flies past a screen the reader skips */
const PAST = 4;
/** Longest the book waits for its pieces before starting anyway, ms */
const PRELOAD_CAP = 8000;
/**
 * Autoplay: how long a screen sits, once its motion has played out, before it moves
 * on by itself (s). Its progress bar fills across the play and this wait together.
 */
const DWELL = 4;

/** Screens with subtle distant graveyard lightning behind dark silhouettes */
const GRAVEYARD_SCREENS = new Set(['s_myg95dc63l', 's_se08no9x0s', 's_69jwkvp69o', 's_u27zeoljbo', 's_0dtqtv3s7r', 's_lgkljc61b0']);
/** Screen where the hot-take book lands with a heavy thud & dust puff */
const HOT_TAKE_LAND_ID = 's_0dtqtv3s7r';

/** On a hold screen: how long it rests before a pulse shows where to press, and before it opens by itself (s) */
const HOLD_PROMPT = 4.5;
const HOLD_AUTO = 10;
/** How far a book lifts under the pointer, frame px */
const LIFT = 16;
/** After a guess is locked in: how long the verdict reads before the window opens (s) */
const VERDICT = 2.1;
/** The guess's question giving way to its answer: the question rises and goes, then the answer rises in (s, frame px) */
const ASK_OUT = 0.32;
const ANSWER_IN = 0.45;
const ANSWER_AFTER = 0.16;
const ASK_RISE = 18;
const ANSWER_RISE = 14;

type Run = { to: number; then?: () => void };
type Fav = { id: string; slot: string };

export default function Player({
  book,
  tokens,
  onDone,
  responsive,
  link,
  shared,
}: {
  book: Project;
  tokens: Record<string, string>;
  onDone?: () => void;
  /** Plays full screen, each layer pinned to its screen's edges (responsive.ts); unset or off keeps the designed frame, letterboxed */
  responsive?: Responsive | null;
  /** A link to this story, for its reader to share */
  link?: string;
  /** Played from someone's link: whoever's watching may not have one of their own yet */
  shared?: boolean;
}) {
  // Laid out for this reader once, from the story's first tokens (the guess only adds a verdict)
  const [first] = useState(tokens);
  const project = useMemo(() => fitReader(upgradeBook(book), first), [book, first]);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  // The current screen's progress bar, filled every frame
  const fillRef = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  // The browser's own full screen (no address bar): a button where the browser allows it
  const fullscreen = useFullscreen();
  // Full screen: the pins in force (a ref, so /devices can change them live), and the frame they give
  const fitOn = !!responsive?.enabled;
  const rulesRef = useRef({ rules: responsive ?? null, version: 0 });
  // Laid out full screen: the frame, and where the genre windows page landed on it (its doors go there too)
  const [fit, setFit] = useState<{ fit: Fit; page: Box | null } | null>(null);
  // The book as last laid out full screen: what the world must be synced with, never the book as designed
  const fittedRef = useRef<Project | null>(null);
  const [dragging, setDragging] = useState(false);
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
  const lookRef = useRef<ReturnType<typeof createLookDrag> | null>(null);
  const worldRef = useRef<World | null>(null);
  // Autoplay held by the play/pause button (desktop), apart from a finger down
  const [paused, setPausedState] = useState(false);
  const setPaused = (v: boolean) => {
    setPausedState(v);
    ctl.current?.pause(v, 'user');
  };
  // A hold screen waiting a while: a pulse shows where to press
  const [nudgeHold, setNudgeHold] = useState(false);
  // Who started the hold in progress, so only they end it
  const heldBy = useRef<'pointer' | 'key' | 'auto' | null>(null);
  // The favourite book under the pointer (desktop) or tapped (phone), and where its name goes
  const [fav, setFavState] = useState<Fav | null>(null);
  const favRef = useRef<Fav | null>(null);
  const setFav = (v: Fav | null) => {
    favRef.current = v;
    setFavState(v);
    ctl.current?.pause(!!v, 'peek');
  };
  const tipRef = useRef<HTMLDivElement>(null);
  // The genre guess: the window hovered, the one picked, and whether it's locked in
  const [door, setDoor] = useState<{ hover: number | null; picked: number | null; locked: boolean }>({ hover: null, picked: null, locked: false });
  // Drag-to-look: whether this reader has turned a scene yet (the hint goes once they have)
  const [looked, setLooked] = useState(false);
  const lookedRef = useRef(false);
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
  // The screens it stops on, one progress bar each: a screen that moves on by itself is only the first step of the next one's travel
  const stops = useMemo(() => shown.filter((i) => !passesOn(screens, shown, i)), [screens, shown]);
  // The end cards this reader gets: fancy designed ones first (archetype, genre, classic if present); PlayerEnds adds simple paper options after
  const cards = useMemo(() => {
    const picks = cardsFor(endKitOf(project), { ...project.sample, ...tokens });
    return [picks.archetype, picks.genre, picks.classic].filter((c) => !!c);
  }, [project, tokens]);
  const hotTakeLandT = useMemo(() => screens.find((sc) => sc.id === HOT_TAKE_LAND_ID)?.t ?? null, [screens]);
  const sample = useMemo(() => ({ ...project.sample, ...tokens }), [project, tokens]);
  /** The genre page: windows torn through it, and the screen after it steps through one */
  const guessId = useMemo(() => {
    const i = screens.findIndex((sc, k) => screens[k + 1]?.travel.mode === 'window' && project.layers.some((l) => l.screen === sc.id && l.source.kind === 'windows' && !l.source.scene));
    return i < 0 ? null : screens[i].id;
  }, [project, screens]);
  const guessLayer = useMemo(() => project.layers.find((l) => l.screen === guessId && l.source.kind === 'windows'), [project, guessId]);
  const doors = useMemo(() => {
    if (!guessLayer || guessLayer.source.kind !== 'windows') return [];
    return doorOutlines(project, sample, guessLayer.source.w, guessLayer.source.h);
  }, [project, sample, guessLayer]);
  const order = useMemo(() => doorOrder(sample, doors.length || 3), [sample, doors.length]);
  /**
   * Screens drawn flat on one canvas (the windows, the genre bars, the archetype
   * scene, and anything stepped into through a window): they turn inside it, as in
   * the Studio's editors, while the camera holds straight
   */
  const flat = useMemo(() => {
    const ids = new Set<string>();
    for (const l of project.layers) if (l.source.kind === 'windows' && l.screen) ids.add(l.screen);
    for (const sc of screens) if (sc.travel.mode === 'window') ids.add(sc.id);
    return ids;
  }, [project, screens]);
  /** Where "drag to look" is pointed out: inside the top genre's window, and the archetype scene */
  const hinted = useMemo(() => {
    const ids = new Set<string>();
    const g = screens.findIndex((sc) => sc.id === guessId);
    if (g >= 0 && screens[g + 1]) ids.add(screens[g + 1].id);
    for (const l of project.layers) if (l.source.kind === 'windows' && l.source.scene === 'archetype' && l.screen) ids.add(l.screen);
    return ids;
  }, [project, screens, guessId]);
  /** The favourite books: cover slots top1…top5, by screen */
  const favs = useMemo(
    () => project.layers.filter((l) => l.source.kind === 'cover' && /^top\d$/.test(l.source.slot)).map((l) => ({ id: l.id, slot: l.source.kind === 'cover' ? l.source.slot : '', screen: l.screen })),
    [project],
  );
  /** A hold screen's type ("press and hold"): never cut off, whatever the screen's shape */
  const keep = useMemo(() => {
    const hold = new Set(screens.filter((sc) => sc.advance === 'hold').map((sc) => sc.id));
    return project.layers.filter((l) => l.source.kind === 'text' && l.screen && hold.has(l.screen)).map((l) => l.id);
  }, [project, screens]);
  /** The guess page's question and the answer that takes its place */
  const guessLines = useMemo(() => {
    const on = project.layers.filter((l) => l.screen === guessId && l.source.kind === 'text');
    const find = (token: string) => on.find((l) => l.source.kind === 'text' && l.source.text.includes(`{${token}}`))?.id ?? null;
    return { ask: find('guessPrompt'), answer: find('guessVerdict') };
  }, [project, guessId]);

  useEffect(() => {
    // The reader's data, over the book's sample, for as long as their story is up
    playAs(tokens);
    fittedRef.current = null;
    const world = new World(canvasRef.current!);
    worldRef.current = world;
    const fx = new DioramaFx();
    const look = createLookDrag(() => {
      setDragging(true);
      if (press.current) press.current.pending = false;
      if (!lookedRef.current) {
        lookedRef.current = true;
        setLooked(true);
      }
    }, project.frame.w);
    lookRef.current = look;
    const lifts = new Map<string, number>();
    let prevTime = 0;
    let frame = 0;
    let thudFired = false;
    const c = controller(project, skipped, (index, resting) => {
      setAt({ index, resting });
      // A last screen that moves on by itself goes on to the cards once it has rested
      if (resting && cards.length && screens[index].advance === 'auto' && nextShown(shown, index) < 0) setEnds(true);
    }, () => {
      // The last screen's bar has filled: on to the cards, if there are any
      if (cards.length) setEnds(true);
    }, guessId ? [guessId] : []);
    ctl.current = c;
    if (paused) c.pause(true, 'user');
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __story: c, __world: world });
    let raf = 0;
    let last = performance.now();
    let size = { w: 0, h: 0 };
    let zoom = 1;
    let fitted = -1;
    let groups: Group[] | undefined;
    let alive = true;
    let release = 0;
    // Dev (/capture): one frame drawn `width` device px wide, saved as a PNG, then back to the screen's own size
    let snap: { width: number; done: (b: Blob | null) => void } | null = null;
    if (process.env.NODE_ENV !== 'production')
      Object.assign(window, { __still: (width: number) => new Promise<Blob | null>((done) => (snap = { width, done })) });
    // Dev (/devices): new pins, laid out again on the next frame
    if (process.env.NODE_ENV !== 'production')
      Object.assign(window, {
        __fit: (r: Responsive) => {
          rulesRef.current = { rules: r, version: rulesRef.current.version + 1 };
        },
      });

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      c.tick(dt);
      // Reset thud latch when rewinding / watching again
      if (c.time < prevTime - 0.5) {
        thudFired = false;
        fx.reset();
      }
      if (hotTakeLandT != null && !thudFired && !skipped.has(HOT_TAKE_LAND_ID) && prevTime < hotTakeLandT && c.time >= hotTakeLandT) {
        thudFired = true;
        fx.burstThud(0.5, 0.62);
      }
      prevTime = c.time;

      if (fillRef.current) fillRef.current.style.transform = `scaleX(${c.progress()})`;
      const el = frameRef.current;
      // The end cards cover the stage: nothing to draw under them
      if (!el || endsRef.current) return;
      const w = el.clientWidth, h = el.clientHeight;
      const rules = rulesRef.current;
      if (w !== size.w || h !== size.h || rules.version !== fitted) {
        size = { w, h };
        fitted = rules.version;
        world.setSize(w, h, Math.min(2, window.devicePixelRatio || 1));
        if (fitOn && rules.rules) {
          // The rules can set layers apart or bind them, so groups follow them
          groups = groupsOf(project, rules.rules);
          const f = keepInView(fitToDevice(project, { w, h }, rules.rules, groups), keep, insetsOf(el));
          fittedRef.current = f.project;
          world.sync(f.project);
          zoom = f.fit.zoom;
          const page = (guessLayer && f.layerBoxes.get(guessLayer.id)) ?? null;
          setFit((was) => (JSON.stringify(was) === JSON.stringify({ fit: f.fit, page }) ? was : { fit: f.fit, page }));
        } else zoom = w / project.frame.w;
      }
      if (snap) world.setSize(w, h, snap.width / w, 8);
      const pane = { x: 0, y: 0, w, h };
      const board = { zoom, x: 0, y: 0 };
      const shakeY = fx.tickAndShake(dt);
      const baseEye = cameraAt(project, c.time);
      const eye = shakeY ? { ...baseEye, y: baseEye.y + shakeY } : baseEye;
      const idleT = c.idle;

      // Subtle atmospheric lightning behind the silhouettes in the graveyard / darker-turn section
      const curId = c.currentScreenId();
      world.setBackdropFlash(graveyardLightningAt(idleT, GRAVEYARD_SCREENS.has(curId)));

      // Drag to look: the 3D screens orbit the focal plane, the flat ones turn inside their canvas
      const resting = c.restingOn() >= 0;
      frame++;
      look.setScale(project.frame.w / w);
      look.setHint(hinted.has(curId) && resting && !lookedRef.current);
      const swing = look.step(dt);
      world.setLookOffset(swing.yaw, swing.pitch);
      world.setLook(swing.x, swing.y, flat.has(curId));

      // A press that landed while a hold screen was still arriving holds once it's there
      const p = press.current;
      if (p?.pending && c.holdable() && !look.isDragging()) {
        p.pending = false;
        p.hold = true;
        heldBy.current = 'pointer';
        c.holdStart();
        setHeld({ x: p.x, y: p.y });
      }
      // A hold screen left waiting: point at where to press, then open by itself
      const waiting = c.holdable() && !c.holding() && !heldRef.current;
      const due = waiting && !c.isPaused() ? c.dwelt() : 0;
      setNudgeHold(waiting && c.dwelt() > HOLD_PROMPT);
      if (waiting && due > HOLD_AUTO) {
        heldBy.current = 'auto';
        c.holdStart();
        setHeld({ x: 0.5, y: 0.5 });
      }

      // A mouse resting over a favourite as it arrives (no move to say so) still lifts it
      const m = mouseRef.current;
      if (m && !press.current && frame % 3 === 0) {
        const f = favUnder(c, world, favs, m);
        if (f?.id !== favRef.current?.id) setFav(f);
      }
      // Favourite books lift under the pointer, and their name sits over the one that's up
      const up = favRef.current;
      const still = reducedMotion();
      for (const f of favs) {
        const want = up?.id === f.id && !still ? LIFT : 0;
        const cur = lifts.get(f.id) ?? 0;
        const next = cur + (want - cur) * (1 - Math.exp(-dt * 16));
        lifts.set(f.id, Math.abs(next - want) < 0.05 ? want : next);
        world.setNudge(f.id, lifts.get(f.id)!);
      }
      if (up && curId !== favs.find((f) => f.id === up.id)?.screen) setFav(null);
      const tip = tipRef.current;
      if (tip && up) {
        const box = world.corners(up.id, pane);
        if (box) {
          const top = Math.min(...box.map((b) => b.y)), mid = box.reduce((a, b) => a + b.x, 0) / box.length;
          // Kept inside the frame: a name near an edge slides in rather than running off it
          const tag = tip.firstElementChild as HTMLElement | null;
          const half = (tag?.offsetWidth ?? 0) / 2, tall = tag?.offsetHeight ?? 0;
          const x = Math.min(w - half - 8, Math.max(half + 8, mid));
          const y = Math.max(tall + 16, top);
          tip.style.transform = `translate(${x}px, ${y}px)`;
        }
      }

      // The guess's question rises away, and its answer rises in where it stood
      const g = answeredAt.current;
      if (g && guessLines.ask) {
        const u = Math.min(1, Math.max(0, (now - g) / 1000 / ASK_OUT));
        const v = Math.min(1, Math.max(0, ((now - g) / 1000 - ANSWER_AFTER) / ANSWER_IN));
        world.setFade(guessLines.ask, 1 - easeOut(u));
        world.setNudge(guessLines.ask, still ? 0 : ASK_RISE * easeOut(u));
        if (guessLines.answer) {
          world.setFade(guessLines.answer, easeOut(v));
          world.setNudge(guessLines.answer, still ? 0 : -ANSWER_RISE * (1 - easeOut(v)));
        }
      }

      world.pose(c.time, eye, [], true, idleT);
      world.aimScreen(eye, pane, board);
      world.render('screen', pane, h, { showHelpers: false, eye, gizmoOn: false });
      const turn = pageAt(project, c.time);
      if (turn) world.renderPageTurn(turn, pane, h, board, c.time, eye, [], idleT);
      world.finish(pane, h);
      if (fxRef.current) fx.draw(fxRef.current, w, h, dt);
      if (snap) {
        const { done } = snap;
        snap = null;
        // Read before the frame goes to the screen: the drawing buffer isn't kept past it
        canvasRef.current!.toBlob(done, 'image/png');
        world.setSize(w, h, Math.min(2, window.devicePixelRatio || 1));
      }
      if (ringRef.current) ringRef.current.style.strokeDashoffset = String(RING * (1 - c.holdProgress()));
      // Arrived, or let go and run back: the ring goes
      if (heldRef.current && !c.holding()) {
        heldRef.current = false;
        heldBy.current = null;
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
      // Once on the GPU, the pieces' canvases go (a phone can't hold both), and so does any built later
      world.releaseCanvases();
      world.onPieceReady = () => {
        window.clearTimeout(release);
        // After every layer sharing the piece has it
        release = window.setTimeout(() => alive && world.releaseCanvases(), 250);
      };
      setReady(true);
      raf = requestAnimationFrame(loop);
      c.start();
    })();

    // A phone's browser can take the WebGL context back under memory pressure: its textures go with it
    const canvas = canvasRef.current!;
    const restored = () => world.rebuild();
    canvas.addEventListener('webglcontextrestored', restored);

    return () => {
      alive = false;
      window.clearTimeout(release);
      canvas.removeEventListener('webglcontextrestored', restored);
      cancelAnimationFrame(raf);
      look.dispose();
      world.dispose();
      worldRef.current = null;
      playAs(null);
      ctl.current = null;
    };
    // `paused` is read once, so a remount keeps it; toggling it goes through setPaused
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, skipped, tokens, cards, screens, shown, hotTakeLandT, guessId, guessLayer, flat, hinted, favs, guessLines, keep, fitOn]);

  // Keys: → Space Enter on, ← back, Esc out. Space or Enter held on a hold screen holds.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const c = ctl.current;
      if (!c || e.metaKey || e.ctrlKey || e.altKey) return;
      // Space or Enter on a focused button presses that button, not the story
      if ((e.key === ' ' || e.key === 'Enter') && e.target instanceof HTMLElement && e.target.closest('button')) return;
      // Esc in full screen is the browser's, to leave it: never also out of the story
      if (e.key === 'Escape' && document.fullscreenElement) return;
      if (endsRef.current) {
        if (e.key === 'Escape') onDone?.();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        if (c.holdable()) {
          heldBy.current = 'key';
          c.holdStart();
          setHeld({ x: 0.5, y: 0.86 });
        } else if (atEnd.current) setEnds(true);
        else {
          resume();
          c.next();
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        resume();
        c.back();
      } else if (e.key === 'Escape') onDone?.();
    };
    const up = (e: KeyboardEvent) => {
      if ((e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') && heldBy.current === 'key') ctl.current?.holdEnd();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDone]);

  /** A step on or back while paused plays on from there, as in a story */
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  const resume = () => {
    if (pausedRef.current) setPaused(false);
  };
  /** Where the mouse rests over the frame, as the world's NDC (null when it's off it) */
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  /** When the guess was answered (performance.now()), for its words' hand-over */
  const answeredAt = useRef(0);

  /** A finger or button down: whether it holds, or will once the hold screen it pressed on arrives */
  const press = useRef<{ hold: boolean; pending: boolean; x: number; y: number } | null>(null);
  const ended = at.resting && nextShown(shown, at.index) < 0;
  // Resting on the last screen with cards to come: a tap on goes to them
  useEffect(() => {
    atEnd.current = ended && cards.length > 0;
  }, [ended, cards.length]);
  const again = () => {
    setEnds(false);
    resetGuess();
    ctl.current?.restart();
  };

  /* --------------------------------------------------------- the guess -- */
  const onGuess = guessId != null && screens[at.index]?.id === guessId;
  const guessTimer = useRef(0);
  const resetGuess = () => {
    window.clearTimeout(guessTimer.current);
    setDoor({ hover: null, picked: null, locked: false });
    answeredAt.current = 0;
    playAs(tokens);
    const world = worldRef.current;
    if (!world) return;
    for (const id of [guessLines.ask, guessLines.answer]) {
      if (!id) continue;
      world.setFade(id, 1);
      world.setNudge(id, 0);
    }
    world.sync(laidOut());
  };
  useEffect(() => () => window.clearTimeout(guessTimer.current), []);
  /** The book the world draws: laid out for the screen when full screen */
  const laidOut = () => (fitOn && fittedRef.current) || project;
  const lockIn = () => {
    const c = ctl.current;
    if (door.picked == null || door.locked || !c || !guessId) return;
    // Which of the top genres stands behind the window picked: 0 is the top one
    const rank = order[door.picked] ?? -1;
    // Every window is one of their top genres: a miss is still close
    const verdict = (rank === 0 ? tokens.guessRight : tokens.guessClose) || (rank === 0 ? 'Correct.' : 'Close.');
    setDoor((d) => ({ ...d, hover: null, locked: true }));
    // The question gives way to the verdict (the loop moves them), then the right window opens
    const world = worldRef.current;
    if (world && guessLines.answer) world.setFade(guessLines.answer, 0);
    playAs({ ...tokens, guessVerdict: verdict, guessLocked: '1', ...(guessLines.answer ? {} : { guessPrompt: verdict }) });
    // Full screen, the laid-out book: the book as designed would letterbox every screen after this one
    world?.sync(laidOut());
    answeredAt.current = performance.now() + 60;
    guessTimer.current = window.setTimeout(() => {
      c.open(guessId);
      c.next();
    }, VERDICT * 1000);
  };

  /** The frame's point under a pointer, as a share of its size and as the world's NDC */
  const pointOf = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    return { x, y, r, ndc: { x: x * 2 - 1, y: 1 - y * 2 } };
  };
  /** The favourite book under a point, on the screen that shows them, once there */
  const favAt = (ndc: { x: number; y: number }): Fav | null => (ctl.current && worldRef.current ? favUnder(ctl.current, worldRef.current, favs, ndc) : null);
  const step = stops.indexOf(stopOf(screens, shown, at.index));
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
    <div className={`${s.root} phone-shell`} style={{ background: project.background }}>
      <div
        ref={frameRef}
        className={`${s.frame} phone-screen`}
        data-dragging={dragging || undefined}
        data-fit={fitOn ? 'device' : undefined}
        style={{
          ...(fitOn ? {} : { aspectRatio: `${project.frame.w} / ${project.frame.h}` }),
          ['--frame-ratio' as string]: project.frame.w / project.frame.h,
        }}
        onPointerDown={(e) => {
          const c = ctl.current;
          if (!c || e.button !== 0 || endsRef.current) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // A pointer that's already gone: nothing to capture
          }
          lookRef.current?.down(e.pointerId, e.clientX, e.clientY);
          // A finger down holds the autoplay, as in a story
          c.pause(true);
          const pt = pointOf(e, e.currentTarget);
          // A finger hides what's under it: the ring fills just above it
          const ring = ringAt(pt, e.pointerType === 'touch');
          // Pressed while a hold screen is still arriving: it holds once it's there
          press.current = { hold: c.holdable(), pending: !c.holdable() && c.arrivingHold(), x: ring.x, y: ring.y };
          if (!press.current.hold) return;
          heldBy.current = 'pointer';
          c.holdStart();
          setHeld(ring);
        }}
        onPointerMove={(e) => {
          if (endsRef.current) return;
          // A hold being pressed stays a hold, however the finger wanders
          if (press.current?.hold) return;
          if (press.current) {
            lookRef.current?.move(e.pointerId, e.clientX, e.clientY);
            return;
          }
          // Hovering (a mouse, no button down): the favourite under it lifts and says its name
          if (e.pointerType !== 'mouse') return;
          const ndc = pointOf(e, e.currentTarget).ndc;
          mouseRef.current = ndc;
          const f = favAt(ndc);
          if (f?.id !== favRef.current?.id) setFav(f);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return;
          mouseRef.current = null;
          if (!press.current && favRef.current) setFav(null);
        }}
        onPointerUp={(e) => {
          const wasDrag = lookRef.current?.up(e.pointerId) ?? false;
          if (wasDrag) setDragging(false);
          const c = ctl.current, p = press.current;
          press.current = null;
          c?.pause(false);
          if (!c || !p) return;
          // Dragging peeks around the diorama in 3D instead of tapping forward/back
          if (wasDrag) return;
          // A press that started a hold never also taps on, even once the hold has arrived
          if (p.hold) {
            if (heldBy.current === 'pointer') c.holdEnd();
            return;
          }
          const pt = pointOf(e, e.currentTarget);
          // A tap on a favourite book says its name (a tap on it again, or anywhere else, puts it back)
          const f = favAt(pt.ndc);
          if (f) return setFav(favRef.current?.id === f.id ? null : f);
          if (favRef.current) setFav(null);
          if (atEnd.current && pt.x >= 0.28) return setEnds(true);
          resume();
          if (pt.x < 0.28) c.back();
          else c.next();
        }}
        onPointerCancel={() => {
          lookRef.current?.cancel();
          setDragging(false);
          press.current = null;
          ctl.current?.pause(false);
          if (heldBy.current === 'pointer') ctl.current?.holdEnd();
        }}
        role="button"
        tabIndex={-1}
        data-screen={screens[at.index]?.id}
        data-resting={at.resting}
        aria-label="Your story. Tap to go on, tap the left edge to go back, or drag to look around in 3D."
      >
        <canvas ref={canvasRef} className={s.canvas} />
        <canvas ref={fxRef} className={s.fxCanvas} aria-hidden />
        <p className={s.said} aria-live="polite">
          {words}
        </p>
        {ends && <PlayerEnds project={project} cards={cards} onAgain={again} onDone={onDone} onBack={() => setEnds(false)} link={link} shared={shared} />}
        {shared && ready && !ends && at.index === stops[0] && <p className={s.sharedTag}>Someone shared their Wrapped with you</p>}
        {ready && stops.length + (cards.length ? 1 : 0) > 1 && (
          <div className={s.progress} data-progress aria-hidden>
            {stops.map((i, n) => (
              <span key={i} data-on={ends || n < step}>
                {!ends && n === step && <i ref={fillRef} />}
              </span>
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
        {nudgeHold && !held && (
          // Been a while on a hold screen: here's where to press
          <span className={s.pressHere} aria-hidden />
        )}
        {ready && !ends && onGuess && doors.length > 0 && guessLayer?.source.kind === 'windows' && (
          <svg
            className={s.doors}
            viewBox={`0 0 ${guessLayer.source.w} ${guessLayer.source.h}`}
            // Full screen, the windows page covers the frame as it grows: so do its doors
            preserveAspectRatio="none"
            // Full screen, the windows page is laid out again: its doors go where it went
            style={fit?.page ? pageStyle(fit.page, fit.fit) : undefined}
            data-resting={at.resting}
            data-locked={door.locked}
            role="radiogroup"
            aria-label="Which was your top genre?"
          >
            {doors.map((pts, i) =>
              pts ? (
                <path
                  key={i}
                  d={`M${pts.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join('L')}Z`}
                  className={s.door}
                  data-hover={door.hover === i}
                  data-picked={door.picked === i}
                  role="radio"
                  aria-checked={door.picked === i}
                  aria-label={sample[`door${i + 1}`] || `Window ${i + 1}`}
                  tabIndex={0}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setDoor((d) => ({ ...d, hover: i }))}
                  onPointerLeave={() => setDoor((d) => (d.hover === i ? { ...d, hover: null } : d))}
                  onClick={() => setDoor((d) => ({ ...d, picked: i }))}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDoor((d) => ({ ...d, picked: i }));
                  }}
                />
              ) : null,
            )}
          </svg>
        )}
        {onGuess && door.picked != null && !door.locked && guessLayer?.source.kind === 'windows' && doors[door.picked] && (
          // Pops up on the window picked, in its middle
          <div
            key={door.picked}
            className={s.lockBar}
            style={(() => {
              const pts = doors[door.picked]!;
              const src = guessLayer.source as { w: number; h: number };
              const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length, cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
              if (!fit?.page) return { left: `${(cx / src.w) * 100}%`, top: `${(cy / src.h) * 100}%` };
              // On the windows page, wherever it was laid out
              const { page, fit: f } = fit;
              const x = page.x0 + (cx / src.w) * (page.x1 - page.x0), y = page.y0 + (cy / src.h) * (page.y1 - page.y0);
              return { left: `${((x + f.frame.w / 2) / f.frame.w) * 100}%`, top: `${((y + f.frame.h / 2) / f.frame.h) * 100}%` };
            })()}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
          >
            <button type="button" className={s.lockIn} onClick={lockIn}>
              Lock it in
              <ArrowRight strokeWidth={2.2} aria-hidden className={s.lockArrow} />
            </button>
          </div>
        )}
        {fav && (
          <div ref={tipRef} className={s.favTip} aria-live="polite">
            <span key={fav.id}>
              <b>{sample[`${fav.slot}Title`] || 'Untitled'}</b>
              {sample[`${fav.slot}Author`] && <i>{sample[`${fav.slot}Author`]}</i>}
            </span>
          </div>
        )}
        {ready && !ends && hinted.has(screens[at.index]?.id ?? '') && at.resting && (
          <div className={s.lookHint} data-gone={looked} aria-hidden={looked}>
            <Hand size={13} className={s.lookHand} aria-hidden />
            Drag to look around
          </div>
        )}
        {ready && !ends && (
          <div className={s.corner} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            {fullscreen.supported && (
              <button
                type="button"
                className={`${s.cornerButton} ${s.fullscreen}`}
                aria-label={fullscreen.active ? 'Exit full screen' : 'Full screen'}
                aria-pressed={fullscreen.active}
                onClick={fullscreen.toggle}
              >
                {fullscreen.active ? <Minimize size={14} aria-hidden /> : <Maximize size={14} aria-hidden />}
              </button>
            )}
            <button
              type="button"
              className={`${s.cornerButton} ${s.playPause}`}
              aria-label={paused ? 'Play' : 'Pause'}
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
            </button>
          </div>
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
/** On a touchscreen the ring fills this far above the finger, CSS px, so the thumb doesn't hide it */
const RING_LIFT = 84;
/** Keeps the ring this far inside the frame's top, CSS px */
const RING_TOP = 44;

/** Where a press's ring goes, as a share of the frame: over the point, or above a finger */
const ringAt = (pt: { x: number; y: number; r: DOMRect }, touch: boolean) =>
  touch ? { x: pt.x, y: Math.max(RING_TOP / pt.r.height, pt.y - RING_LIFT / pt.r.height) } : { x: pt.x, y: pt.y };

/** The screen's safe areas (CSS px), as the page's --safe-* give them */
function insetsOf(el: HTMLElement) {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:var(--safe-top);height:var(--safe-bottom)';
  el.appendChild(probe);
  const out = { top: probe.offsetWidth, bottom: probe.offsetHeight };
  probe.remove();
  return out;
}

/** ease-out-cubic */
const easeOut = (u: number) => 1 - Math.pow(1 - u, 3);

/** The favourite book under a point, on the screen that shows them, once the camera is there */
function favUnder(c: ReturnType<typeof controller>, world: World, favs: { id: string; slot: string; screen: string | null }[], ndc: { x: number; y: number }): Fav | null {
  if (!c.arrived()) return null;
  const here = c.currentScreenId();
  const onHere = favs.filter((f) => f.screen === here);
  if (!onHere.length) return null;
  const id = world.pickLayer('screen', ndc);
  const f = onHere.find((x) => x.id === id);
  return f ? { id: f.id, slot: f.slot } : null;
}

/** A box laid out on a fitted frame, as a share of the frame for CSS */
const pageStyle = (b: Box, f: Fit) => ({
  left: `${((b.x0 + f.frame.w / 2) / f.frame.w) * 100}%`,
  top: `${((b.y0 + f.frame.h / 2) / f.frame.h) * 100}%`,
  width: `${((b.x1 - b.x0) / f.frame.w) * 100}%`,
  height: `${((b.y1 - b.y0) / f.frame.h) * 100}%`,
});

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const nextShown = (shown: number[], i: number) => shown.find((j) => j > i) ?? -1;
const prevShown = (shown: number[], i: number) => shown.findLast((j) => j < i) ?? -1;
/** A screen that moves on by itself into another shown one: passed through, never stopped on */
const passesOn = (screens: Project['screens'], shown: number[], i: number) => screens[i].advance === 'auto' && nextShown(shown, i) >= 0;
/** The screen a run onto shown screen i stops on: i, or on through the screens after it that move on by themselves */
const stopOf = (screens: Project['screens'], shown: number[], i: number) => {
  let k = i;
  while (k >= 0 && passesOn(screens, shown, k)) k = nextShown(shown, k);
  return k < 0 ? i : k;
};

/**
 * The playhead, outside React: it runs every frame. Time only ever plays forward through
 * runs (a tap's travel and the rest after it), or snaps back (← and a released hold).
 */
function controller(project: Project, skipped: Set<string>, onAt: (index: number, resting: boolean) => void, onLast?: () => void, gated: string[] = []) {
  /** Screens that wait for the reader to do something (the genre guess) before moving on */
  const screens = project.screens;
  let gates = new Set(gated);
  const isGated = (i: number) => gates.has(screens[i]?.id);
  const shown = screens.map((_, i) => i).filter((i) => !skipped.has(screens[i].id));
  const restEnd = (i: number) => screens[i].t + screens[i].hold;
  /** How long, in wall seconds, the playhead takes from a to b: screens the reader skips fly past PAST times faster */
  const wall = (a: number, b: number) => {
    let w = 0;
    screens.forEach((sc, k) => {
      const lo = Math.max(a, k ? restEnd(k - 1) : 0), hi = Math.min(b, restEnd(k));
      if (hi > lo) w += (hi - lo) / (skipped.has(sc.id) ? PAST : 1);
    });
    return w;
  };
  /** The screen the camera is travelling to or resting on at time t */
  const headingTo = (t: number) => {
    const i = screens.findIndex((_, k) => t < restEnd(k) - 1e-4);
    return i < 0 ? screens.length - 1 : i;
  };
  /** Where a run onto screen i ends: its rest, or on through the screens after it that move on by themselves */
  const stopFor = (i: number) => stopOf(screens, shown, i);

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
  /**
   * Autoplay's clock, apart from the idle one: wall seconds this screen has played
   * (`played`, of `span`), then sat at rest (`dwell`). A finger down pauses it.
   */
  let played = 0;
  let span = 0;
  let dwell = 0;
  let due = false;
  /** Why autoplay is held: a finger down, the pause button, a book being looked at */
  const held = { finger: false, user: false, peek: false };
  const paused = () => held.finger || held.user || held.peek;

  const settle = (i: number) => {
    resting = i;
    onAt(i, true);
  };
  const go = (to: number, i: number, then?: () => void) => {
    resting = -1;
    rewind = null;
    run = { to, then };
    played = 0;
    span = wall(time, to);
    dwell = 0;
    due = false;
    onAt(i, false);
  };
  /** Plays on from now onto shown screen i, through its rest */
  const onto = (i: number) => {
    const k = stopFor(i);
    go(restEnd(k), i, () => settle(k));
  };

  const api = {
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
      gates = new Set(gated);
      this.start();
    },
    /** Lets a gated screen move on */
    open(id: string) {
      gates.delete(id);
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
          // Through: the hold is done with, so nothing left of it stops a step back later
          const onward = hold.onto;
          hold = null;
          onto(onward);
        }
        return;
      }
      if (!run) {
        // At rest: autoplay counts down, then moves on as a tap would. A hold screen waits for its hold.
        if (resting < 0 || paused() || due) return;
        dwell += dt;
        if (dwell < DWELL || screens[resting].advance === 'hold' || isGated(resting)) return;
        due = true;
        if (nextShown(shown, resting) >= 0) api.next();
        else onLast?.();
        return;
      }
      // Paused with the button: the picture holds still mid-way, not just the wait after it
      if (held.user) return;
      played += dt;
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
      if (isGated(here)) return;
      const j = nextShown(shown, here);
      if (j < 0) return;
      time = Math.max(time, restEnd(here));
      onto(j);
    },
    /** Back to the screen before, played from its arrival */
    back() {
      if (hold) return;
      const here = resting >= 0 ? resting : headingTo(time);
      // Back to the screen it last stopped on, past any it only passed through
      let i = prevShown(shown, here);
      while (i >= 0 && passesOn(screens, shown, i)) i = prevShown(shown, i);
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
    /** How far through this screen autoplay is, 0 to 1, for its progress bar */
    progress() {
      return Math.min(1, (Math.min(played, span) + dwell) / Math.max(0.01, span + DWELL));
    },
    /** Holds autoplay (a finger down, unless another reason is given), or lets it go on */
    pause(v: boolean, why: keyof typeof held = 'finger') {
      held[why] = v;
    },
    isPaused() {
      return paused();
    },
    /** How long it has rested on this screen, autoplay's clock (s) */
    dwelt() {
      return resting >= 0 ? dwell : 0;
    },
    /** The camera has reached the screen it's on (resting, or playing out its rest) */
    arrived() {
      if (resting >= 0) return true;
      if (hold || rewind) return false;
      return time >= screens[headingTo(time)].t - 1e-4;
    },
    /** The screen it rests on, or -1 while travelling */
    restingOn() {
      return resting;
    },
    /** On its way to a hold screen: a press now holds once it arrives */
    arrivingHold() {
      if (resting >= 0 || hold || rewind) return false;
      const i = headingTo(time);
      return screens[i]?.advance === 'hold' && nextShown(shown, i) >= 0;
    },
    /** Dev: straight to a screen, as a step back would */
    jump(i: number) {
      hold = null;
      rewind = null;
      time = screens[i].t;
      onto(i);
    },
    currentScreenId() {
      const i = resting >= 0 ? resting : headingTo(time);
      return screens[i]?.id ?? '';
    },
  };
  return api;
}
