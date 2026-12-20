'use client';

import { useEffect, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { AppWindow, ArrowLeft, BookOpen, ChevronDown, Copy, FilePlus2, House, LayoutList, PanelsTopLeft, Pencil, Play, Redo2, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { addPlaceholderScreens, missingBeats } from './placeholders';
import { newHomeBook } from './home';
import { atRest, locate, poseAt, reopened, SCROLL_CUE } from './anim';
import { InsertBar, insertCover, insertShape, insertText, ShortcutsButton } from './Insert';
import { newProject, uid, type CameraPose, type Layer, type Project } from './model';
import { disk, loadBooks, local } from './persist';
import { atDistance, framePoint, placeCutout, slotDistance, stackAround } from './place';
import { addUpload, boardFor, eyeOf, markHere, pastedImages, stage } from './Stage';
import { selectedKeyRefs, selectedLayerIds, useStudio, type LayerClip, type View } from './store';
import { sam } from './cut/segment';
import { setCompare } from './Adjust';
import Stage from './Stage';
import Timeline from './Timeline';
import Inspector from './Inspector';
import LayersPanel from './LayersPanel';
import Library from './Library';
import CutTable from './cut/CutTable';
import GenreWindows from './GenreWindows';
import EndCards from './EndCards';
import { fontVariables } from '../cutout/fonts';
import s from './diorama.module.css';

const LAST = 'last-book';
/** The 2026 story's book, to go back to from the home page when no other was open first */
const STORY = 'p_9u4o5t4fpq';
/** The book open before the home page, to go back to */
let storyBook: string | null = null;

export default function Studio() {
  const hydrated = useStudio((st) => st.hydrated);
  const present = useStudio((st) => st.present);
  useEffect(() => {
    try {
      const m = localStorage.getItem(PRESENT_MODE);
      if (m === 'play' || m === 'tap') useStudio.setState({ presentMode: m });
    } catch {}
  }, []);
  const cut = useStudio((st) => st.cut);
  const windows = useStudio((st) => st.windows);
  const leftTab = useStudio((st) => st.leftTab);
  const [books, setBooks] = useState<Project[]>([]);

  /* ---------------------------------------------------------- load */
  useEffect(() => {
    let alive = true;
    (async () => {
      const all = await loadBooks();
      const last = await local.getMeta<string>(LAST);
      if (!alive) return;
      const pick = all.find((b) => b.id === last) ?? all[0];
      if (pick) useStudio.getState().load(pick);
      else {
        const p = newProject('My first book');
        useStudio.getState().load(p);
        all.push(p);
      }
      setBooks(all);
    })();
    // Start fetching the segmentation model now, so the first cut is quick
    const idle = window.setTimeout(() => sam.warm(), 1500);
    return () => {
      alive = false;
      window.clearTimeout(idle);
    };
  }, []);

  /* ------------------------------------------------------ autosave */
  useAutosave(setBooks);
  useMoveEmbeddedImages();

  /* ------------------------------------------- pieces from the table */
  useEffect(() => {
    const place = (e: Event) => {
      const { cutoutId } = (e as CustomEvent<{ cutoutId: string }>).detail;
      const st = useStudio.getState();
      // The genre windows tool places it in its own scene
      if (st.windows) return;
      const c = st.project.cutouts.find((x) => x.id === cutoutId);
      if (!c) return;
      st.addLayer(placeCutout(st.project, c, eyeOf(), st.restingScreen()?.id ?? null));
    };
    window.addEventListener('diorama:place-cutout', place);
    return () => window.removeEventListener('diorama:place-cutout', place);
  }, []);

  useShortcuts();
  usePaste();

  if (!hydrated)
    return (
      <div className={`${s.studio} ${fontVariables}`} data-loading>
        <div className={s.boot}>Opening the studio…</div>
      </div>
    );

  return (
    <div className={`${s.studio} ${fontVariables}`} data-present={present}>
      {!present && <TopBar books={books} setBooks={setBooks} />}
      <div className={s.body}>
        {!present && (
          <aside className={s.left}>
            <div className={s.leftTabs}>
              <button className={s.leftTab} data-on={leftTab === 'library'} onClick={() => useStudio.getState().set('leftTab', 'library')}>
                Library
              </button>
              <button className={s.leftTab} data-on={leftTab === 'layers'} onClick={() => useStudio.getState().set('leftTab', 'layers')}>
                Layers
              </button>
            </div>
            <div className={s.leftBody}>{leftTab === 'library' ? <Library /> : <LayersPanel />}</div>
          </aside>
        )}
        <main className={s.center}>
          <Stage />
          {present && <PresentChrome />}
        </main>
        {!present && <Inspector />}
      </div>
      {!present && <Timeline />}
      {windows === 'ends' ? <EndCards /> : windows && <GenreWindows />}
      {/* After the windows tool, so the cutting table opens over it */}
      {cut && <CutTable />}
      <Toaster theme="dark" position="bottom-center" toastOptions={{ className: s.toast }} />
    </div>
  );
}

/* ================================================================ top bar */

function TopBar({ books, setBooks }: { books: Project[]; setBooks: (b: Project[]) => void }) {
  const project = useStudio((st) => st.project);
  const view = useStudio((st) => st.view);
  const presentMode = useStudio((st) => st.presentMode);
  const canUndo = useStudio((st) => st.past.length > 0);
  const canRedo = useStudio((st) => st.future.length > 0);
  const st = useStudio.getState();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const openBook = (b: Project) => {
    st.load(b);
    local.setMeta(LAST, b.id);
    setOpen(false);
  };
  const create = () => {
    const p = newProject();
    setBooks([p, ...books]);
    openBook(p);
  };
  const duplicate = () => {
    const p: Project = { ...structuredClone(project), id: uid('p_'), name: `${project.name} copy`, createdAt: Date.now(), updatedAt: Date.now() };
    setBooks([p, ...books]);
    openBook(p);
    toast.success('Duplicated. You’re in the copy.');
  };
  const home = !!project.home;
  /** Over to the home page's book (made the first time, from this book's plates and pieces), or back to the story */
  const toggleHome = () => {
    if (home) {
      const back = books.find((b) => b.id === storyBook && !b.home) ?? books.find((b) => b.id === STORY) ?? books.find((b) => !b.home);
      if (back) openBook(back);
      return;
    }
    storyBook = project.id;
    const have = books.find((b) => b.home);
    if (have) return openBook(have);
    const p = newHomeBook(project);
    setBooks([p, ...books]);
    openBook(p);
    toast.success('Made the home page', { description: 'A book of its own, with this book’s plates and pieces to build it from.' });
  };
  const rename = () => {
    const name = window.prompt('Name this book', project.name)?.trim();
    if (name) st.edit((p) => ({ ...p, name }));
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${project.name}”? This removes it from this browser${disk.writable ? ' and from designs/diorama' : ''}.`)) return;
    await Promise.all([local.remove(project.id), disk.remove(project.id)]);
    const rest = books.filter((b) => b.id !== project.id);
    if (!rest.length) rest.push(newProject());
    setBooks(rest);
    openBook(rest[0]);
  };

  return (
    <header className={s.topbar}>
      <div className={s.brand}>
        <BookOpen size={15} />
        <span>Diorama</span>
      </div>
      <button className={s.btn} data-on={home} onClick={toggleHome} title={home ? 'Back to the story' : 'The home page: a scene of its own, with the import slot where the page’s buttons go'}>
        {home ? <ArrowLeft size={13} /> : <House size={13} />} {home ? 'Story' : 'Home page'}
      </button>
      <div className={s.bookPicker} ref={menu}>
        <button className={s.bookBtn} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className={s.bookName}>{project.name}</span>
          <ChevronDown size={13} />
        </button>
        {open && (
          <div className={s.menu} role="menu">
            <div className={s.menuList}>
              {books.map((b) => (
                <button key={b.id} className={s.menuItem} data-on={b.id === project.id} onClick={() => openBook(b.id === project.id ? project : b)}>
                  <span>{b.id === project.id ? project.name : b.name}</span>
                  <span className={s.faint}>{(b.id === project.id ? project : b).screens.length} screens</span>
                </button>
              ))}
            </div>
            <div className={s.menuSep} />
            <button className={s.menuItem} onClick={create}>
              <FilePlus2 size={13} /> New book
            </button>
            <button className={s.menuItem} onClick={duplicate}>
              <Copy size={13} /> Duplicate this book
            </button>
            <button className={s.menuItem} onClick={rename}>
              <Pencil size={13} /> Rename
            </button>
            <button
              className={s.menuItem}
              onClick={() => {
                addPlaceholderScreens();
                setOpen(false);
              }}
              title="A rough screen for each beat of the story this book doesn't have yet, bound to the reader's data"
            >
              <LayoutList size={13} /> Add placeholder screens
              <span className={s.faint}>{missingBeats(project).length || 'none'} to make</span>
            </button>
            <button className={s.menuItem} data-danger onClick={remove}>
              <Trash2 size={13} /> Delete
            </button>
          </div>
        )}
      </div>
      <SaveStatus />
      <div className={s.spacer} />
      <InsertBar />
      <div className={s.spacer} />
{!home && (
        <>
      <button className={s.btn} onClick={() => st.set('windows', 'genres')} title="Genre windows: a scene for each kind of genre, for the Top genres page">
        <AppWindow size={13} /> Windows
      </button>
      <button className={s.btn} onClick={() => st.set('windows', 'archetypes')} title="Archetype scenes: a full-screen diorama for each archetype, for the “you are the ___” screen">
        <Sparkles size={13} /> Archetypes
      </button>
      <button className={s.btn} onClick={() => st.set('windows', 'ends')} title="End cards: the summaries a reader picks from and saves at the end">
        <PanelsTopLeft size={13} /> End cards
      </button>
        </>
      )}
      <div className={s.iconRow}>
        <button className={s.iconBtn} disabled={!canUndo} onClick={() => st.undo()} title="Undo (⌘Z)">
          <Undo2 size={14} />
        </button>
        <button className={s.iconBtn} disabled={!canRedo} onClick={() => st.redo()} title="Redo (⇧⌘Z)">
          <Redo2 size={14} />
        </button>
        <ShortcutsButton />
      </div>
      <div className={s.seg}>
        {(
          [
            ['screen', 'Screen', '1'],
            ['split', 'Split', '2'],
            ['3d', '3D', '3'],
          ] as [View, string, string][]
        ).map(([v, label, key]) => (
          <button key={v} className={s.segItem} data-on={view === v} onClick={() => st.setView(v)} title={`${label} view (${key})`}>
            {label}
          </button>
        ))}
      </div>
      <div className={s.seg}>
        {(
          [
            ['play', 'Play', 'Present plays every screen straight through, like the timeline. ← → jump between screens, Space pauses'],
            ['tap', 'Tap', 'Present rests on each screen (idle loops keep moving) until you tap or press → to go on'],
          ] as const
        ).map(([m, label, title]) => (
          <button key={m} className={s.segItem} data-on={presentMode === m} onClick={() => setPresentMode(m)} title={title}>
            {label}
          </button>
        ))}
      </div>
      <button className={`${s.btn} ${s.btnPrimary}`} onClick={() => startPresent()} title="Present (P)">
        <Play size={13} /> Present
      </button>
    </header>
  );
}

function SaveStatus() {
  const updatedAt = useStudio((st) => st.project.updatedAt);
  const [saved, setSaved] = useState(updatedAt);
  useEffect(() => {
    const on = (e: Event) => setSaved((e as CustomEvent<number>).detail);
    window.addEventListener('diorama:saved', on);
    return () => window.removeEventListener('diorama:saved', on);
  }, []);
  const pending = saved < updatedAt;
  return (
    <span className={s.saveStatus} data-pending={pending} title={disk.writable ? 'Saved in this browser and to designs/diorama' : 'Saved in this browser'}>
      <span className={s.saveDot} />
      {pending ? 'Saving' : 'Saved'}
    </span>
  );
}

/* =============================================================== present */

const PRESENT_MODE = 'diorama:present-mode';

function setPresentMode(m: 'play' | 'tap') {
  useStudio.setState({ presentMode: m });
  try {
    localStorage.setItem(PRESENT_MODE, m);
  } catch {}
}

/** The studio as it was before presenting, put back afterwards so presenting never rearranges your setup */
let before: Pick<ReturnType<typeof useStudio.getState>, 'loop' | 'view' | 'board' | 'time' | 'selection'> | null = null;

function startPresent() {
  const { loop, view, board, time, selection } = useStudio.getState();
  before = { loop, view, board, time, selection };
  // Play mode runs the whole book once, then rests on the last screen; tap mode waits on the first
  const playing = useStudio.getState().presentMode === 'play';
  useStudio.setState({ present: true, fly: null, selection: { kind: 'none' }, time: 0, playing, loop: false, view: 'screen', board: { zoom: 0, x: 0, y: 0 } });
  if (!playing && useStudio.getState().project.screens.length) playRest(0, 0);
  document.documentElement.requestFullscreen?.().catch(() => {});
}

function stopPresent() {
  reopened.clear();
  useStudio.setState({ present: false, playing: false, ...before });
  before = null;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

/** The screen being rested on, when it moves on by press-and-hold */
function holdScreen() {
  const st = useStudio.getState();
  const where = locate(st.project.screens, st.time);
  return 'rest' in where && where.rest?.advance === 'hold' && where.index < st.project.screens.length - 1 ? where.rest : null;
}

/** A press-and-hold in progress: the travel plays while it's held, and runs back if let go early */
let holding: { from: number; to: number; unsub: () => void } | null = null;
let rewind = 0;
let pressedOnHold = false;

function holdStart() {
  const st = useStudio.getState();
  const sc = holdScreen();
  if (!sc || holding) return;
  cancelAnimationFrame(rewind);
  resting?.();
  const next = st.project.screens[st.project.screens.indexOf(sc) + 1];
  const from = sc.t + sc.hold;
  useStudio.setState({ time: Math.max(st.time, from), playing: true, loop: false });
  const unsub = useStudio.subscribe((s2) => {
    if (s2.time < next.t) return;
    unsub();
    holding = null;
    // Arrived: play out its rest (and on through screens that move on by themselves)
    playRest(next.t, st.project.screens.indexOf(next));
  });
  holding = { from, to: next.t, unsub };
}

function holdEnd() {
  const h = holding;
  if (!h) return;
  holding = null;
  h.unsub();
  // Let go early: the doors swing back shut, quickly
  const st = useStudio.getState();
  useStudio.setState({ playing: false });
  const t0 = st.time, start = performance.now();
  const back = (now: number) => {
    const u = Math.min(1, (now - start) / 260);
    const e = 1 - Math.pow(1 - u, 4);
    useStudio.setState({ time: t0 + (h.from - t0) * e });
    if (u < 1) rewind = requestAnimationFrame(back);
  };
  rewind = requestAnimationFrame(back);
}

/**
 * A tap on a scroll lying rolled up at the foot of the frame (see cue.rest)
 * unrolls it again instead of moving on. True when it did.
 */
function reopenRestingScroll(x: number, y: number) {
  // With reduced motion scrolls never roll away (see World.pose), so every tap moves on
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const st = useStudio.getState();
  const frame = document.querySelector(`.${s.frameMask}`)?.getBoundingClientRect();
  if (!frame) return false;
  const resting = st.project.layers.filter((l) => !l.hidden && l.cue?.rest === 'roll' && atRest(st.project, l, stage.restT()));
  if (!resting.length) return false;
  // The roll lies across the middle, SCROLL_CUE.foot frame px above the bottom edge; a generous band round it
  const k = frame.height / st.project.frame.h;
  const near = Math.abs(x - (frame.left + frame.width / 2)) < frame.width * 0.38 && Math.abs(y - (frame.bottom - SCROLL_CUE.foot * k)) < Math.max(26, 46 * k);
  if (!near) return false;
  const now = performance.now();
  for (const l of resting) reopened.set(l.id, now);
  return true;
}

/** Tap-through: click, → or Space travel to the next screen; ← goes back; A plays it all; Esc leaves. Hold screens take a press-and-hold. A rolled-away scroll takes a tap to unroll. */
function PresentChrome() {
  const playThrough = useStudio((st) => st.presentMode === 'play');
  useEffect(() => {
    const onFs = () => !document.fullscreenElement && useStudio.getState().present && stopPresent();
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  return (
    <div
      className={s.presentLayer}
      onPointerDown={() => {
        if (playMode()) return;
        pressedOnHold = !!holdScreen();
        holdStart();
      }}
      onPointerUp={(e) => {
        if (playMode()) return skip(1);
        if (!holding && !pressedOnHold && reopenRestingScroll(e.clientX, e.clientY)) return;
        // A press that started a hold never also taps on, even once the hold has arrived
        if (holding) holdEnd();
        else if (!pressedOnHold) step(1);
        pressedOnHold = false;
      }}
      onPointerCancel={() => holdEnd()}
    >
      {!playThrough && <HoldRing />}
      <button
        className={s.presentClose}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          stopPresent();
        }}
        aria-label="Stop presenting"
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** On a hold screen: a ring that fills as the press is held */
function HoldRing() {
  const time = useStudio((st) => st.time);
  const sc = holdScreen();
  const next = sc ? useStudio.getState().project.screens[useStudio.getState().project.screens.indexOf(sc) + 1] : null;
  const travelling = holding && time > holding.from;
  if (!sc && !travelling) return null;
  const h = holding ?? (sc && next ? { from: sc.t + sc.hold, to: next.t } : null);
  const u = h ? Math.min(1, Math.max(0, (time - h.from) / Math.max(0.01, h.to - h.from))) : 0;
  const C = 2 * Math.PI * 19;
  return (
    <div className={s.holdRing} aria-hidden>
      <svg width="44" height="44" viewBox="0 0 44 44">
        <circle cx="22" cy="22" r="19" className={s.holdTrack} />
        <circle cx="22" cy="22" r="19" className={s.holdFill} strokeDasharray={C} strokeDashoffset={C * (1 - u)} />
      </svg>
      <span>Hold</span>
    </div>
  );
}

/** Travel to the next (or previous) screen, playing the flight between. */
/** Play mode: jump to the next or previous screen and keep playing from there */
function skip(dir: 1 | -1) {
  const st = useStudio.getState();
  const screens = st.project.screens;
  if (!screens.length) return;
  const cur = Math.max(0, screens.findLastIndex((x) => x.t <= st.time + 1e-3));
  const target = screens[Math.max(0, Math.min(screens.length - 1, cur + dir))];
  if (dir > 0 && target === screens[cur]) return;
  reopened.clear();
  useStudio.setState({ time: target.t, playing: true, loop: false });
}

/** Play mode: pause and go on; from the end, start over */
function playPause() {
  const st = useStudio.getState();
  const last = st.project.screens.at(-1);
  const end = last ? last.t + last.hold : 0;
  if (!st.playing && st.time >= end - 1e-3) useStudio.setState({ time: 0, playing: true, loop: false });
  else useStudio.setState({ playing: !st.playing, loop: false });
}

const playMode = () => useStudio.getState().presentMode === 'play';

/** The playback started by a tap, stopped when the next starts so quick taps don't cut each other short */
let resting: (() => void) | null = null;

/**
 * Tap mode: play from `from` through screen `index`'s rest, then stop and wait there (idle loops still moving).
 * Screens that move on by themselves are played straight through.
 */
function playRest(from: number, index: number) {
  resting?.();
  reopened.clear();
  const screens = useStudio.getState().project.screens;
  let last = index;
  while (screens[last]?.advance === 'auto' && last < screens.length - 1) last++;
  const stopAt = screens[last].t + screens[last].hold;
  useStudio.setState({ time: from, playing: true, loop: false });
  const unsub = useStudio.subscribe((s2) => {
    if (s2.time >= stopAt || !s2.playing) {
      unsub();
      if (resting === unsub) resting = null;
      if (s2.playing) useStudio.setState({ playing: false, time: stopAt });
    }
  });
  resting = unsub;
}

/** Tap mode: on to the next screen straight away, cutting short whatever is left of this one's rest; back to the one before */
function step(dir: 1 | -1) {
  const st = useStudio.getState();
  const screens = st.project.screens;
  const where = locate(screens, st.time);
  const idx = 'rest' in where ? where.index : screens.findIndex((x) => x.t > st.time) - (dir > 0 ? 1 : 0);
  const target = screens[Math.max(0, Math.min(screens.length - 1, idx + dir))];
  if (!target) return;
  if (dir < 0) return playRest(target.t, screens.indexOf(target));
  if (target === screens[idx]) return;
  // Resting: the travel starts now
  const from = 'rest' in where && where.rest ? Math.max(st.time, where.rest.t + where.rest.hold) : st.time;
  playRest(from, screens.indexOf(target));
}

/* ============================================================== autosave */

/**
 * An image that couldn't be uploaded when it was added is kept inside the
 * book as a data URL, which can grow the book past 100MB. In dev, this moves
 * any such image out to public/diorama/uploads and points the book (and its
 * undo history, so undo can't bring the data back) at the file instead.
 */
function useMoveEmbeddedImages() {
  useEffect(() => {
    if (!disk.writable) return;
    const moving = new Set<string>();
    const failed = new Set<string>();
    const move = async (src: string) => {
      moving.add(src);
      try {
        const blob = await (await fetch(src)).blob();
        const ext = blob.type.split('/')[1] ?? 'png';
        const url = await disk.upload(new File([blob], `embedded.${ext}`, { type: blob.type }));
        if (!url) throw new Error('upload refused');
        const swap = (p: Project): Project =>
          p.assets.some((a) => a.src === src) ? { ...p, assets: p.assets.map((a) => (a.src === src ? { ...a, src: url } : a)) } : p;
        const st = useStudio.getState();
        useStudio.setState({
          project: { ...swap(st.project), updatedAt: Date.now() },
          past: st.past.map((h) => ({ ...h, project: swap(h.project) })),
          future: st.future.map((h) => ({ ...h, project: swap(h.project) })),
        });
      } catch {
        failed.add(src);
        toast.error('Couldn’t move an image out of the book', { description: 'It stays inside designs/diorama, which makes the file much bigger.' });
      } finally {
        moving.delete(src);
      }
    };
    const check = (p: Project) => {
      for (const a of p.assets) if (a.src.startsWith('data:') && !moving.has(a.src) && !failed.has(a.src)) move(a.src);
    };
    const unsub = useStudio.subscribe((st, prev) => {
      if (st.hydrated && st.project.assets !== prev.project.assets) check(st.project);
    });
    if (useStudio.getState().hydrated) check(useStudio.getState().project);
    return unsub;
  }, []);
}

function useAutosave(setBooks: (fn: (b: Project[]) => Project[]) => void) {
  useEffect(() => {
    let idbTimer = 0, diskTimer = 0;
    let lastDisk = 0;
    let warnedConflict = false;
    const unsub = useStudio.subscribe((st, prev) => {
      if (!st.hydrated || st.project === prev.project) return;
      const p = st.project;
      window.clearTimeout(idbTimer);
      idbTimer = window.setTimeout(async () => {
        await local.put(p).catch(() => {});
        local.setMeta(LAST, p.id);
        setBooks((bs) => (bs.some((b) => b.id === p.id) ? bs.map((b) => (b.id === p.id ? p : b)) : [p, ...bs]));
        if (!disk.writable) window.dispatchEvent(new CustomEvent('diorama:saved', { detail: p.updatedAt }));
      }, 400);
      if (disk.writable) {
        window.clearTimeout(diskTimer);
        diskTimer = window.setTimeout(async () => {
          const cur = useStudio.getState().project;
          if (cur.updatedAt === lastDisk) return;
          const ok = await disk.put(cur).catch((e) => String(e));
          if (ok === true) {
            lastDisk = cur.updatedAt;
            warnedConflict = false;
            window.dispatchEvent(new CustomEvent('diorama:saved', { detail: cur.updatedAt }));
          } else if (ok === 'conflict') {
            if (warnedConflict) return;
            warnedConflict = true;
            // Someone else wrote the file (another tab, a script, a checkout): saving
            // this tab's copy would quietly undo that, so ask which one to keep
            toast.error('This book changed on disk', {
              description: 'designs/diorama has a newer copy than this tab. Load it, or overwrite it with this tab’s copy.',
              duration: Infinity,
              action: {
                label: 'Load disk copy',
                onClick: async () => {
                  const fresh = (await disk.list()).find((b) => b.id === cur.id);
                  if (fresh) useStudio.getState().load(fresh);
                  warnedConflict = false;
                },
              },
              cancel: {
                label: 'Overwrite',
                onClick: async () => {
                  const now = useStudio.getState().project;
                  if ((await disk.put(now, true)) === true) lastDisk = now.updatedAt;
                  warnedConflict = false;
                },
              },
            });
          } else if (!warnedConflict) {
            // Once per run of failures, so a broken save can't go unnoticed for hours
            warnedConflict = true;
            toast.error('Couldn’t write to designs/diorama', { description: `${ok}. It’s still saved in this browser.` });
          }
        }, 1500);
      }
    });
    const flush = () => {
      const p = useStudio.getState().project;
      if (useStudio.getState().hydrated) local.put(p).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    return () => {
      unsub();
      window.removeEventListener('pagehide', flush);
      window.clearTimeout(idbTimer);
      window.clearTimeout(diskTimer);
    };
  }, [setBooks]);
}

/* ============================================================= shortcuts */

/** Inputs that take no text, such as the sliders, which keep focus after a drag */
const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file']);

const typing = (e: Event) => {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  if (t instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(t.type);
  return t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
};

/** Focus is on a slider or other non-text control: it owns plain keys (arrows), but ⌘ shortcuts still reach the studio */
const onControl = (e: Event) => {
  const t = e.target as HTMLElement | null;
  return t instanceof HTMLInputElement && NON_TEXT_INPUTS.has(t.type);
};

function useShortcuts() {
  useEffect(() => {
    const held = new Set<string>();
    let raf = 0;
    /** Space is held: a tap plays, a hold with a drag pans */
    let space: { panned: boolean } | null = null;
    // WASD / QE flying while Explore is on
    const fly = () => {
      raf = 0;
      const st = useStudio.getState();
      if (!st.fly || !held.size) return;
      const F = st.project.focal;
      const v = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);
      const h = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
      const u = (held.has('KeyE') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0);
      const k = held.has('ShiftLeft') || held.has('ShiftRight') ? 3 : 1;
      useStudio.setState({ fly: { ...st.fly, z: st.fly.z - v * F * 0.012 * k, x: st.fly.x + h * 6 * k, y: st.fly.y + u * 6 * k } });
      raf = requestAnimationFrame(fly);
    };

    /**
     * `]` / `[` move the selection one place up / down its screen's stack (the Layers panel order);
     * with ⌘ / Ctrl, all the way to the front / back. The stack is depth, so a layer slots in
     * halfway between its new neighbours and keeps its size on screen.
     */
    const restack = (dir: 1 | -1, all: boolean) => {
      const st = useStudio.getState();
      const t = st.time;
      const eye = eyeOf();
      const zOf = (l: Layer) => poseAt(l, st.project.screens, t, false).z;
      // Step the leading layer first so a run moves together; send the trailing one first so a run keeps its order
      const lead = all ? -dir : dir;
      const layers = selectedLayerIds(st.selection)
        .map((id) => st.project.layers.find((l) => l.id === id))
        .filter((l): l is Layer => !!l && !l.locked)
        .sort((a, b) => lead * (zOf(b) - zOf(a)));
      for (const { id } of layers) {
        const p = useStudio.getState().project;
        const l = p.layers.find((x) => x.id === id)!;
        const others = stackAround(l, p, t);
        const z = poseAt(l, p.screens, t, false).z;
        const at = others.filter((o) => poseAt(o, p.screens, t, false).z > z).length;
        const to = all ? (dir > 0 ? 0 : others.length) : Math.max(0, Math.min(others.length, at - dir));
        if (to === at) continue;
        st.setLayerProps(id, atDistance(l, p, eye, t, slotDistance(others, to, p, eye, t), true), `stack-${id}`);
      }
    };

    const down = (e: KeyboardEvent) => {
      const st = useStudio.getState();
      const mod = e.metaKey || e.ctrlKey;
      if (st.cut || st.windows || typing(e) || (onControl(e) && !mod)) return;
      const ids = selectedLayerIds(st.selection);

      if (st.present) {
        if (e.key === 'Escape') stopPresent();
        else if (st.presentMode === 'play') {
          if (e.key === 'ArrowRight') skip(1);
          else if (e.key === 'ArrowLeft') skip(-1);
          else if (e.key === ' ' || e.key === 'Enter') playPause();
          else if (e.key === 'a' || e.key === 'A') useStudio.setState({ playing: !st.playing, loop: true });
          else return;
        } else if ((e.key === ' ' || e.key === 'Enter') && (holdScreen() || holding)) {
          if (!e.repeat) holdStart();
        } else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') step(1);
        else if (e.key === 'ArrowLeft') step(-1);
        else if (e.key === 'a' || e.key === 'A') {
          resting?.();
          useStudio.setState({ playing: !st.playing, loop: true });
        }
        else return;
        e.preventDefault();
        return;
      }

      if (st.fly && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'].includes(e.code) && !mod) {
        held.add(e.code);
        if (!raf) raf = requestAnimationFrame(fly);
        e.preventDefault();
        return;
      }
      if (e.key === 'Shift') held.add(e.code);

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (ids.length) st.duplicateLayers(ids);
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const r = st.restingScreen();
        st.select({ kind: 'layers', ids: st.project.layers.filter((l) => !l.hidden && !l.locked && (!r || l.screen === r.id)).map((l) => l.id) });
        return;
      }
      if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        restack(e.key === ']' ? 1 : -1, mod);
        return;
      }
      if (mod) return;

      const screens = st.project.screens;
      const where = locate(screens, st.time);
      const restIdx = 'rest' in where ? where.index : -1;
      const nudge = (dx: number, dy: number) => {
        for (const id of ids) {
          const l = st.project.layers.find((x) => x.id === id);
          if (l && !l.locked) st.setLayerProps(id, { x: l.x + dx, y: l.y + dy }, `nudge-${id}`);
        }
      };

      switch (e.key) {
        case ' ':
          // Play on release, so holding Space to drag-pan the board doesn't set the camera moving
          if (!e.repeat) space = { panned: false };
          break;
        case 'ArrowRight':
        case 'ArrowLeft': {
          const dir = e.key === 'ArrowRight' ? 1 : -1;
          if (ids.length && !e.altKey) nudge(dir * (e.shiftKey ? 10 : 1), 0);
          else {
            // ⌥← / ⌥→, or nothing selected: hop between screens
            const after = screens.findIndex((x) => x.t > st.time);
            const i = restIdx >= 0 ? restIdx + dir : dir > 0 ? after : (after < 0 ? screens.length : after) - 1;
            const sc = screens[Math.max(0, Math.min(screens.length - 1, i))];
            if (sc) st.goToScreen(sc.id);
          }
          break;
        }
        case 'ArrowUp':
        case 'ArrowDown':
          if (!ids.length) return;
          nudge(0, (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
          break;
        case ',':
        case '.':
          st.setTime(st.time + (e.key === '.' ? 1 : -1) / 30);
          break;
        case 'f':
        case 'F':
          useStudio.setState({ fly: st.fly ? null : eyeOf(), playing: false });
          break;
        case 'm':
        case 'M':
          markHere();
          break;
        case 'n':
        case 'N':
          st.addScreenAfter(st.restingScreen()?.id ?? null, ids[0] ?? null);
          break;
        case 'k':
        case 'K':
          // Key every transform property of the selection at this moment
          for (const id of ids) {
            const l = st.project.layers.find((x) => x.id === id);
            if (!l) continue;
            for (const prop of ['x', 'y', 'z', 'scale', 'rotation'] as const) if (!l.tracks[prop]?.length) st.toggleKey(id, prop);
          }
          if (ids.length) toast('Keyed position, depth, scale and rotation');
          break;
        case 'r':
        case 'R':
          st.set('record', !st.record);
          break;
        case 'p':
        case 'P':
          startPresent();
          break;
        case 't':
        case 'T':
          insertText();
          break;
        case 'o':
        case 'O':
          insertShape();
          break;
        case 'b':
        case 'B':
          insertCover();
          break;
        case '?':
          st.set('help', !st.help);
          break;
        case '1':
          st.setView('screen');
          break;
        case '2':
          st.setView('split');
          break;
        case '3':
          st.setView('3d');
          break;
        case 'h':
        case 'H':
          for (const id of ids) {
            const l = st.project.layers.find((x) => x.id === id);
            if (l) st.updateLayer(id, { hidden: !l.hidden });
          }
          break;
        case 'Backspace':
        case 'Delete':
          // Keys first: a selected key also names its layer, and Delete should take the key, not the layer
          if (selectedKeyRefs(st.selection).length) st.removeKeys(selectedKeyRefs(st.selection));
          else if (ids.length) st.removeLayers(ids);
          else if (st.selection.kind === 'screen' && screens.length > 1) st.removeScreen(st.selection.id);
          else return;
          break;
        case 'c':
        case 'C':
          // Opens (or closes) the Colour folder of whatever the inspector shows: the selection, or the book
          st.set('colour', { ...st.colour, open: !st.colour.open });
          break;
        case '\\':
          setCompare(true);
          break;
        case 'Escape':
          if (st.help) st.set('help', false);
          else if (st.fly) useStudio.setState({ fly: null });
          else if (st.reframe) st.set('reframe', null);
          else st.select({ kind: 'none' });
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      held.delete(e.code);
      if (e.key === '\\') setCompare(false);
      if ((e.key === ' ' || e.key === 'Enter') && holding) holdEnd();
      if (e.key === ' ' && space) {
        const st = useStudio.getState();
        if (!space.panned && !st.present && !st.cut && !st.windows) st.setPlaying(!st.playing);
        space = null;
      }
    };
    const pointer = () => {
      if (space) space.panned = true;
    };
    const blur = () => {
      held.clear();
      setCompare(false);
      space = null;
    };
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      window.removeEventListener('pointerdown', pointer, true);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
}

/* ================================================================= paste */

/** Copied layers travel through the system clipboard as text with this mark, so they paste into another tab's book too */
const CLIP_MARK = 'diorama-layers:';
type Clip = LayerClip & { eye: CameraPose };
/** Pastes so far of the clip on the clipboard from the same view, so each lands a step further off */
let pastes = { text: '', n: 0 };

function copyLayers(e: ClipboardEvent, cut: boolean) {
  const st = useStudio.getState();
  if (st.cut || st.windows || st.present || typing(e) || !e.clipboardData) return;
  if (window.getSelection()?.toString()) return; // copying page text
  const ids = selectedLayerIds(st.selection);
  const { project } = st;
  const layers = project.layers.filter((l) => ids.includes(l.id));
  if (!layers.length) return;
  const cutIds = new Set(layers.flatMap((l) => (l.source.kind === 'cutout' ? [l.source.id] : [])));
  const cutouts = project.cutouts.filter((c) => cutIds.has(c.id));
  const assetIds = new Set([...cutouts.map((c) => c.assetId), ...layers.flatMap((l) => (l.source.kind === 'asset' ? [l.source.id] : []))]);
  const clip: Clip = { project: project.id, layers, cutouts, assets: project.assets.filter((a) => assetIds.has(a.id)), eye: st.camera() };
  e.preventDefault();
  e.clipboardData.setData('text/plain', CLIP_MARK + JSON.stringify(clip));
  // A cut pasted back on the same view lands where it was; a copy lands a step off
  pastes = { text: '', n: cut ? -1 : 0 };
  if (cut) st.removeLayers(layers.filter((l) => !l.locked).map((l) => l.id));
}

/** ⌘V of copied layers: they keep their place in the frame, so they land on whatever screen you're on now. */
function pasteLayers(text: string) {
  let clip: Clip;
  try {
    clip = JSON.parse(text.slice(CLIP_MARK.length));
  } catch {
    return false;
  }
  if (!Array.isArray(clip?.layers)) return false;
  const st = useStudio.getState();
  const eye = st.camera();
  const shift = { x: eye.x - clip.eye.x, y: eye.y - clip.eye.y, z: eye.z - clip.eye.z };
  const moved = Math.hypot(shift.x, shift.y, shift.z) > 1e-3;
  // Right on top of the originals is invisible: step each paste down and to the right
  if (pastes.text !== text) pastes = { text, n: pastes.text ? 0 : pastes.n };
  pastes.n++;
  const d = moved ? 0 : 24 * pastes.n;
  const resting = st.restingScreen();
  st.pasteLayers(clip, { x: shift.x + d, y: shift.y - d, z: shift.z }, moved || clip.project !== st.project.id ? (resting?.id ?? null) : undefined);
  return true;
}

/**
 * ⌘C / ⌘X / ⌘V copy, cut and paste the selected layers. ⌘V also puts an
 * image on the screen: copied images, screenshots, image files, or a
 * copied image link. It lands under the pointer when that's over the
 * screen, otherwise in the middle.
 */
function usePaste() {
  useEffect(() => {
    const pointer = { x: -1, y: -1 };
    const move = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    const paste = async (e: ClipboardEvent) => {
      const st = useStudio.getState();
      if (st.cut || st.windows || st.present || typing(e) || !e.clipboardData) return;
      const data = e.clipboardData;
      const plain = data.getData('text/plain');
      if (plain.startsWith(CLIP_MARK)) {
        e.preventDefault();
        if (!pasteLayers(plain)) toast.error('Couldn’t paste those layers');
        return;
      }
      const images = pastedImages(data);
      if (!images) return;
      e.preventDefault();
      const rect = stage.screenRect();
      const over = rect && pointer.x >= rect.left && pointer.x <= rect.right && pointer.y >= rect.top && pointer.y <= rect.bottom;
      const at = over && rect ? framePoint(pointer.x, pointer.y, rect, boardFor(st, { w: rect.width, h: rect.height })) : undefined;
      for (const f of await images) await addUpload(f, at);
    };
    window.addEventListener('pointermove', move, { passive: true });
    const copy = (e: ClipboardEvent) => copyLayers(e, false);
    const cut = (e: ClipboardEvent) => copyLayers(e, true);
    window.addEventListener('paste', paste);
    window.addEventListener('copy', copy);
    window.addEventListener('cut', cut);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('paste', paste);
      window.removeEventListener('copy', copy);
      window.removeEventListener('cut', cut);
    };
  }, []);
}
