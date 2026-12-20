'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { BookMarked, ChevronDown, Keyboard, Shapes, Type } from 'lucide-react';
import { COVER_SLOTS } from './data';
import { newPage, sortScreens, type ShapeId, type TextSource } from './model';
import { placeArchetypeLabels, placeArchetypeScene, placeBarLabels, placeBars, placeCover, placeDoorWall, placeScrollCaption, placeShape, placeText, placeWindowLabels, placeWindows, SHAPES, TEXT_DEFAULT } from './place';
import { isBars } from './bars';
import { eyeOf } from './Stage';
import { useStudio } from './store';
import { ShapeGlyph } from './MakeFields';
import s from './diorama.module.css';

/* ------------------------------------------------------------- inserting -- */

const here = () => {
  const st = useStudio.getState();
  return { st, eye: eyeOf(), screen: st.restingScreen()?.id ?? null };
};

/** Starting points for type: the caption most screens have, a scroll caption that rolls away, a big number, and a heading */
const TEXT_STYLES: { id: string; label: string; text: string; style: Partial<TextSource> }[] = [
  { id: 'caption', label: 'Caption', text: 'This year you finished {books} books.', style: {} },
  { id: 'scroll', label: 'Scroll caption', text: 'your top genre was\n{genre1}\n{genreAside}', style: {} },
  { id: 'number', label: 'Big number', text: '{books}', style: { font: 'display', size: 140, weight: 900, width: 0, leading: 1 } },
  { id: 'heading', label: 'Heading', text: 'Your 2026, wrapped', style: { font: 'cook', size: 54, weight: 700, width: 320, leading: 1.05 } },
  { id: 'author', label: 'Illuminated name', text: '{topAuthor}', style: { font: 'display', size: 34, weight: 600, width: 0, initial: 'illuminated', align: 'left' } },
];

export function insertText(styleId = 'caption') {
  const { st, eye, screen } = here();
  const def = TEXT_STYLES.find((x) => x.id === styleId) ?? TEXT_STYLES[0];
  if (def.id === 'scroll') return insertScrollCaption(def.text);
  const layer = placeText(st.project, eye, screen, def.text);
  // Ink that reads on the backdrop: dark on light paper, cream on a dark page
  const bg = st.project.background.replace('#', '');
  const lum = bg.length === 6 ? (parseInt(bg.slice(0, 2), 16) * 0.3 + parseInt(bg.slice(2, 4), 16) * 0.59 + parseInt(bg.slice(4, 6), 16) * 0.11) / 255 : 1;
  layer.source = { ...TEXT_DEFAULT, color: lum < 0.45 ? '#f4ecdc' : TEXT_DEFAULT.color, text: def.text, ...def.style };
  layer.name = def.label;
  st.addLayer(layer);
  st.set('leftTab', 'layers');
}

/** A scroll caption low on the screen you're resting on: over the archetype scene it names the archetype */
function insertScrollCaption(text: string) {
  const st = useStudio.getState();
  const screen = st.restingScreen();
  if (!screen) {
    toast('Rest on a screen to add a scroll caption to it');
    return;
  }
  const archetype = st.project.layers.some((l) => l.screen === screen.id && l.source.kind === 'windows' && l.source.scene === 'archetype');
  st.addLayer(placeScrollCaption(st.project, screen, archetype ? 'you are\n{archetype}\n{archetypeLine}' : text));
  st.set('leftTab', 'layers');
}

let lastShape: ShapeId = 'arch';
export function insertShape(shape: ShapeId = lastShape) {
  lastShape = shape;
  const { st, eye, screen } = here();
  st.addLayer(placeShape(st.project, shape, eye, screen));
  st.set('leftTab', 'layers');
}

export function insertDoorWall() {
  const { st, eye, screen } = here();
  st.addLayer(placeDoorWall(st.project, eye, screen));
  st.set('leftTab', 'layers');
}

/**
 * Makes the screen you're resting on the genre windows page: its page sheet
 * becomes the windows, or they're added in its place, on the paper of the
 * page it turns to, with each genre's name under its window.
 */
export function insertWindows() {
  const st = useStudio.getState();
  const screen = st.restingScreen();
  if (!screen) {
    toast('Rest on a screen to put the genre windows on it');
    return;
  }
  const { w, h } = st.project.frame;
  const paper = screen.travel.mode === 'page' ? (screen.travel.page ?? newPage()).paper : undefined;
  const sheet = st.project.layers.find((l) => l.screen === screen.id && ((l.source.kind === 'paper' && l.source.page) || (l.source.kind === 'windows' && !l.source.scene)));
  const labelled = st.project.layers.some((l) => l.screen === screen.id && l.source.kind === 'text' && /\{genre[123]\}/.test(l.source.text));
  const labels = labelled ? [] : placeWindowLabels(st.project, screen);
  st.edit((p) => ({
    ...p,
    layers: [
      ...(sheet ? p.layers.map((l) => (l.id === sheet.id ? { ...l, name: 'Genre windows', source: { kind: 'windows' as const, w, h, paper } } : l)) : [...p.layers, placeWindows(p, screen, paper)]),
      ...labels,
    ],
  }));
  st.set('leftTab', 'layers');
}

/**
 * Puts the reader's archetype scene on the screen you're resting on, filling
 * its frame, with the archetype's name and subtitle over it.
 */
export function insertArchetypeScene() {
  const st = useStudio.getState();
  const screen = st.restingScreen();
  if (!screen) {
    toast('Rest on a screen to put the archetype scene on it');
    return;
  }
  if (st.project.layers.some((l) => l.screen === screen.id && l.source.kind === 'windows' && l.source.scene === 'archetype')) {
    toast('This screen already shows the archetype scene', { description: 'Open Archetypes to make the scenes.' });
    return;
  }
  const labelled = st.project.layers.some((l) => l.screen === screen.id && l.source.kind === 'text' && /\{archetype\}/.test(l.source.text));
  st.edit((p) => ({ ...p, layers: [...p.layers, placeArchetypeScene(p, screen), ...(labelled ? [] : placeArchetypeLabels(p, screen))] }));
  st.set('leftTab', 'layers');
}

/**
 * Puts the genre bars on the screen you're resting on, with the line over
 * them and each genre's name. Right after the top genre (the screen a window
 * travel stepped into), it zooms out of that scene: the screen takes the top
 * genre's framing and a window travel, on the windows page's paper.
 */
export function insertBars() {
  const st = useStudio.getState();
  const screen = st.restingScreen();
  if (!screen) {
    toast('Rest on a screen to put the genre bars on it');
    return;
  }
  const p = st.project;
  if (p.layers.some((l) => l.screen === screen.id && isBars(l))) {
    toast('This screen already shows the genre bars');
    return;
  }
  const screens = sortScreens(p.screens);
  const i = screens.findIndex((x) => x.id === screen.id);
  const inside = screens[i - 1]?.travel.mode === 'window' ? screens[i - 1] : null;
  const quiz = inside ? screens[i - 2] : null;
  const windows = quiz && p.layers.find((l) => l.screen === quiz.id && l.source.kind === 'windows' && !l.source.scene);
  const bare = !p.layers.some((l) => l.screen === screen.id);
  // Zooming out needs the top genre's framing; only moved on a screen with nothing of its own to leave behind
  const out = inside && bare ? { ...screen, camera: { ...inside.camera }, travel: { ...screen.travel, mode: 'window' as const, twist: 0 } } : screen;
  const paper = windows?.source.kind === 'windows' ? windows.source.paper : screen.travel.mode === 'page' ? (screen.travel.page ?? newPage()).paper : undefined;
  const labelled = p.layers.some((l) => l.screen === screen.id && l.source.kind === 'text' && /\{genresLine\}/.test(l.source.text));
  const labels = placeBarLabels(p, out).filter((l) => !labelled || l.name !== 'Genres line');
  st.edit((q) => ({
    ...q,
    screens: q.screens.map((x) => (x.id === out.id ? out : x)),
    layers: [...q.layers, placeBars(q, out, paper), ...labels],
  }));
  if (inside && !bare) toast('Genre bars added', { description: 'Set this screen’s path to Window to zoom out of the top genre.' });
  st.set('leftTab', 'layers');
}

/** Without a slot, the next book this screen doesn't show yet, so pressing B five times lays out the top five (never the author's photo) */
export function insertCover(slot?: string) {
  const { st, eye, screen } = here();
  if (!slot) {
    const used = new Set(st.project.layers.flatMap((l) => (l.screen === screen && l.source.kind === 'cover' ? [l.source.slot] : [])));
    slot = COVER_SLOTS.find((c) => !used.has(c.id) && c.id !== 'topAuthor')?.id ?? 'top1';
  }
  const layer = placeCover(st.project, slot, eye, screen);
  layer.name = `Cover · ${COVER_SLOTS.find((x) => x.id === slot)?.label ?? slot}`;
  st.addLayer(layer);
  st.set('leftTab', 'layers');
}

/* --------------------------------------------------------------- popover -- */

/** A menu that opens from its button: scales in from the top of the trigger, closes on Esc or a click outside */
function Pop({ label, icon, hotkey, children }: { label: string; icon: React.ReactNode; hotkey?: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  return (
    <div className={s.pop} ref={root}>
      <button className={s.insertBtn} data-on={open} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} title={hotkey ? `${label} (${hotkey})` : label}>
        {icon}
        <span>{label}</span>
        <ChevronDown size={11} className={s.insertCaret} />
      </button>
      {open && (
        <div className={s.popBody} role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function InsertBar() {
  return (
    <div className={s.insertBar} role="group" aria-label="Add">
      <Pop label="Text" icon={<Type size={13} />} hotkey="T">
        {(close) =>
          TEXT_STYLES.map((t) => (
            <button
              key={t.id}
              className={s.menuItem}
              role="menuitem"
              onClick={() => {
                insertText(t.id);
                close();
              }}
            >
              <span>{t.label}</span>
              <span className={s.faint}>{t.text}</span>
            </button>
          ))
        }
      </Pop>
      <Pop label="Shape" icon={<Shapes size={13} />} hotkey="O">
        {(close) => (
          <>
            <div className={s.shapeMenu}>
              {SHAPES.map((x) => (
                <button
                  key={x.id}
                  className={s.shapeMenuItem}
                  role="menuitem"
                  onClick={() => {
                    insertShape(x.id);
                    close();
                  }}
                >
                  <ShapeGlyph shape={x.id} size={22} />
                  <span>{x.label}</span>
                </button>
              ))}
            </div>
            <div className={s.menuSep} />
            <button
              className={s.menuItem}
              role="menuitem"
              onClick={() => {
                insertDoorWall();
                close();
              }}
            >
              <span>Wall of doors</span>
              <span className={s.faint}>A card with arches cut through</span>
            </button>
            <button
              className={s.menuItem}
              role="menuitem"
              onClick={() => {
                insertWindows();
                close();
              }}
            >
              <span>Genre windows</span>
              <span className={s.faint}>This screen becomes the page with a window per top genre</span>
            </button>
            <button
              className={s.menuItem}
              role="menuitem"
              onClick={() => {
                insertArchetypeScene();
                close();
              }}
            >
              <span>Archetype scene</span>
              <span className={s.faint}>The reader&rsquo;s archetype scene fills this screen</span>
            </button>
            <button
              className={s.menuItem}
              role="menuitem"
              onClick={() => {
                insertBars();
                close();
              }}
            >
              <span>Genre bars</span>
              <span className={s.faint}>The top five genres as bars, zooming out of the top genre</span>
            </button>
          </>
        )}
      </Pop>
      <Pop label="Cover" icon={<BookMarked size={13} />} hotkey="B">
        {(close) =>
          COVER_SLOTS.map((c) => (
            <button
              key={c.id}
              className={s.menuItem}
              role="menuitem"
              onClick={() => {
                insertCover(c.id);
                close();
              }}
            >
              {c.label}
            </button>
          ))
        }
      </Pop>
    </div>
  );
}

/* ------------------------------------------------------------- shortcuts -- */

const KEYS: [string, string][] = [
  ['Space', 'Play / pause'],
  ['⌥ ← →', 'Previous / next screen'],
  [', .', 'Step a frame'],
  ['T  O  B', 'Add text, a shape, a cover'],
  ['N', 'Next screen, through the selection'],
  ['M', 'Make this view a screen'],
  ['F', 'Explore: fly anywhere'],
  ['K', 'Key the selection'],
  ['R', 'Record keys as you edit'],
  ['[  ]', 'Send back / bring forward'],
  ['⌥ scroll', 'Push deeper, same size'],
  ['⇧ scroll', 'Scrub time'],
  ['C', 'Colour folder'],
  ['\\', 'Hold to compare'],
  ['1  2  3', 'Screen · Split · 3D'],
  ['P', 'Present'],
  ['?', 'These shortcuts'],
];

export function ShortcutsButton() {
  const open = useStudio((st) => st.help);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && useStudio.getState().set('help', false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div className={s.pop} ref={root} data-align="end">
      <button className={s.iconBtn} data-on={open} aria-expanded={open} onClick={() => useStudio.getState().set('help', !open)} title="Shortcuts (?)" aria-label="Keyboard shortcuts">
        <Keyboard size={14} />
      </button>
      {open && (
        <div className={s.popBody} role="dialog" aria-label="Keyboard shortcuts">
          <dl className={s.keys}>
            {KEYS.map(([k, v]) => (
              <div key={k} className={s.keyRow}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
