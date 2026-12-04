'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { FileJson, FolderOpen, Maximize, Redo2, Scissors, Shapes, Square, Type, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  cloneMark,
  cloneSheet,
  makeScreen,
  makeShapeMark,
  makeSheet,
  makeStyledText,
  isDoc,
  normalizeDoc,
  sampleDoc,
  ARTBOARDS,
  SWATCHES,
  uid,
  type ArtboardId,
  type CustomShape,
  type Doc,
  type Mark,
  type Screen,
  type Selection,
  type Sheet,
  type TextStyleId,
} from './model';
import { findShape, loadLibrary, parseSvgShape } from './shapes';
import { ShapeLibrary } from './ShapeLibrary';
import { frostMask, frostRadius, hitTest, markSize, markWorldFrame, rotate, setFontRoot, toLocal, toParent, type Frame, type Pt } from './geometry';
import { SheetView } from './SheetView';
import { adaptScreen } from './adapt';
import { LayersPanel } from './LayersPanel';
import { Inspector } from './Inspector';
import { Segmented, TextStyleList } from './Controls';
import { FONTS, fontVariables } from './fonts';
import styles from './cutout.module.css';

const STORAGE_KEY = 'cutout-studio:v1';
const SHAPE_AS_KEY = 'cutout-studio:shape-as';
const HANDLES: [number, number][] = [
  [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0],
];
const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
const PAPER_CYCLE = SWATCHES.flatMap((g) => g.colors.map((c) => c.hex));

type Gesture =
  | { kind: 'pan'; id: number; client: Pt; pan: Pt }
  | { kind: 'move'; id: number; key: string; start: Pt; sel: NonNullable<Selection>; orig: Sheet | Mark; moved: boolean }
  | { kind: 'resize'; id: number; key: string; sel: NonNullable<Selection>; orig: Sheet | Mark; hx: number; hy: number }
  | { kind: 'rotate'; id: number; key: string; sel: NonNullable<Selection>; orig: Sheet | Mark; center: Pt; angle0: number };

type Item = { frame: Frame; w: number; h: number; sheet: Sheet; mark?: Mark; parent: Frame };

const ORIGIN: Frame = { x: 0, y: 0, rotation: 0 };

function itemOf(screen: Screen | undefined, sel: Selection): Item | null {
  if (!screen || !sel) return null;
  const sheet = screen.sheets.find((s) => s.id === sel.sheet);
  if (!sheet) return null;
  if (!sel.mark) return { frame: sheet, w: sheet.w, h: sheet.h, sheet, parent: ORIGIN };
  const mark = sheet.marks.find((m) => m.id === sel.mark);
  if (!mark) return null;
  return { frame: markWorldFrame(sheet, mark), ...markSize(mark), sheet, mark, parent: sheet };
}

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * html-to-image only embeds fonts it sees on HTML text, which misses SVG
 * <text>. Inline every same-origin @font-face (each file as a data URL).
 */
let fontCss: Promise<string> | null = null;
function embeddedFonts() {
  fontCss ??= (async () => {
    const rules: { css: string; base: string }[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let list: CSSRuleList;
      try {
        list = sheet.cssRules;
      } catch {
        continue;
      }
      for (const r of Array.from(list)) {
        // Latin subsets cover everything typed here; skip Cyrillic, Vietnamese, etc.
        const range = r instanceof CSSFontFaceRule ? r.style.getPropertyValue('unicode-range') : '';
        if (r instanceof CSSFontFaceRule && (!range || /U\+0+-0*FF\b/i.test(range))) rules.push({ css: r.cssText, base: sheet.href ?? location.href });
      }
    }
    const inlined = await Promise.all(
      rules.map(async ({ css, base }) => {
        const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]);
        for (const u of urls) {
          try {
            const blob = await (await fetch(new URL(u, base))).blob();
            const data = await new Promise<string>((res) => {
              const fr = new FileReader();
              fr.onload = () => res(fr.result as string);
              fr.readAsDataURL(blob);
            });
            css = css.replace(u, data);
          } catch {}
        }
        return css;
      }),
    );
    return inlined.join('\n');
  })();
  return fontCss;
}

/** What gets compared to decide whether the file is already up to date. */
const bodyOf = (d: Doc, active: string) => JSON.stringify({ ...d, active, savedAt: 0 });

function download(name: string, href: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}

export default function CutoutStudio() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const artboardRef = useRef<HTMLDivElement>(null);

  /* ------------------------------------------------------------ document -- */

  const [doc, setDoc] = useState<Doc | null>(null);
  const ready = doc !== null;
  const [active, setActiveState] = useState('');
  const docRef = useRef<Doc | null>(null);
  const activeRef = useRef('');
  const setActive = useCallback((id: string) => {
    activeRef.current = id;
    setActiveState(id);
  }, []);
  const hist = useRef({ past: [] as Doc[], future: [] as Doc[], key: '' as string | undefined, time: 0 });
  const [canStep, setCanStep] = useState({ undo: false, redo: false });
  const syncHistory = () => setCanStep({ undo: hist.current.past.length > 0, redo: hist.current.future.length > 0 });

  /* -------------------------------------------------------------- saving -- */

  // Edits land in the browser almost immediately, and in designs/cutout-studio.json
  // (via /api/cutout) whenever the dev server is running, so they can be committed.
  const [disk, setDisk] = useState<{ writable: boolean; saved: Doc | null; error: boolean }>({ writable: false, saved: null, error: false });
  const diskRef = useRef({ writable: false, body: '' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let local: unknown = null;
      try {
        local = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      } catch {}
      let file: unknown = null;
      let writable = false;
      const library = loadLibrary();
      try {
        const res = await fetch('/api/cutout', { cache: 'no-store' });
        writable = res.headers.get('x-writable') === 'true';
        if (res.ok) file = await res.json();
      } catch {}
      await library;
      if (cancelled) return;
      const newest = [file, local].filter(isDoc).sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
      const d = normalizeDoc(newest ?? sampleDoc());
      const fromFile = isDoc(file) && newest === file;
      docRef.current = d;
      diskRef.current = { writable, body: fromFile ? bodyOf(d, d.active) : '' };
      setDoc(d);
      setActive(d.screens.some((s) => s.id === d.active) ? d.active : d.screens[0].id);
      setDisk({ writable, saved: fromFile ? d : null, error: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [setActive]);

  const saveToDisk = useCallback(async () => {
    const d = docRef.current;
    const ref = diskRef.current;
    if (!d || !ref.writable) return;
    const body = bodyOf(d, activeRef.current);
    if (body !== ref.body) {
      try {
        const res = await fetch('/api/cutout', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...d, active: activeRef.current, savedAt: Date.now() }),
        });
        if (!res.ok) throw new Error(String(res.status));
        ref.body = body;
      } catch {
        setDisk((s) => ({ ...s, error: true }));
        return;
      }
    }
    setDisk((s) => ({ ...s, saved: d, error: false }));
  }, []);

  useEffect(() => {
    if (!doc) return;
    const local = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...doc, active, savedAt: Date.now() }));
      } catch {}
    }, 300);
    const file = setTimeout(saveToDisk, 700);
    return () => {
      clearTimeout(local);
      clearTimeout(file);
    };
  }, [doc, active, saveToDisk]);

  // Closing the tab mid-debounce: hand the last edit to the server on the way out
  useEffect(() => {
    const flush = () => {
      const d = docRef.current;
      const ref = diskRef.current;
      if (!d || !ref.writable || bodyOf(d, activeRef.current) === ref.body) return;
      const payload = JSON.stringify({ ...d, active: activeRef.current, savedAt: Date.now() });
      navigator.sendBeacon('/api/cutout', new Blob([payload], { type: 'application/json' }));
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  /**
   * Every edit goes through here. Edits sharing a key (one drag, one slider
   * scrub, one text field) collapse into a single undo step.
   */
  const commit = useCallback((fn: (d: Doc) => Doc, key?: string) => {
    const prev = docRef.current;
    if (!prev) return;
    const next = fn(prev);
    if (next === prev) return;
    const h = hist.current;
    const now = performance.now();
    const sameStroke = key && key === h.key && (key.startsWith('g:') || now - h.time < 1200);
    if (!sameStroke) {
      h.past.push(prev);
      if (h.past.length > 200) h.past.shift();
    }
    h.future = [];
    h.key = key;
    h.time = now;
    docRef.current = next;
    setDoc(next);
    syncHistory();
  }, []);

  const undo = useCallback(() => {
    const h = hist.current;
    const prev = h.past.pop();
    if (!prev || !docRef.current) return;
    h.future.push(docRef.current);
    h.key = undefined;
    // Stars are a preference, not an edit: carry the current ones through
    docRef.current = { ...prev, starred: docRef.current.starred };
    setDoc(docRef.current);
    syncHistory();
  }, []);

  const redo = useCallback(() => {
    const h = hist.current;
    const next = h.future.pop();
    if (!next || !docRef.current) return;
    h.past.push(docRef.current);
    h.key = undefined;
    docRef.current = { ...next, starred: docRef.current.starred };
    setDoc(docRef.current);
    syncHistory();
  }, []);

  const toggleStar = useCallback((id: string) => {
    const d = docRef.current;
    if (!d) return;
    const next = { ...d, starred: d.starred.includes(id) ? d.starred.filter((x) => x !== id) : [...d.starred, id] };
    docRef.current = next;
    setDoc(next);
  }, []);

  const mapScreen = useCallback(
    (fn: (s: Screen) => Screen, key?: string) =>
      commit((d) => ({ ...d, screens: d.screens.map((s) => (s.id === activeRef.current ? fn(s) : s)) }), key),
    [commit],
  );
  const mapSheet = useCallback(
    (id: string, fn: (s: Sheet) => Sheet, key?: string) => mapScreen((sc) => ({ ...sc, sheets: sc.sheets.map((s) => (s.id === id ? fn(s) : s)) }), key),
    [mapScreen],
  );
  const mapMark = useCallback(
    (sheet: string, id: string, fn: (m: Mark) => Mark, key?: string) =>
      mapSheet(sheet, (s) => ({ ...s, marks: s.marks.map((m) => (m.id === id ? fn(m) : m)) }), key),
    [mapSheet],
  );

  const screen = doc?.screens.find((s) => s.id === active);

  // Which device the canvas shows; null is the screen's own design size. A view setting, never saved.
  const [preview, setPreview] = useState<ArtboardId | null>(null);
  const shown = useMemo(() => {
    const a = preview && ARTBOARDS[preview];
    return screen && a ? adaptScreen(screen, a.width, a.height) : screen;
  }, [screen, preview]);
  // Laid out for another device, the canvas is a read-only preview
  const previewing = shown !== screen;
  const customShapes = doc?.customShapes;
  const custom = useMemo(() => customShapes ?? [], [customShapes]);

  /* ----------------------------------------------------------- selection -- */

  const [rawSelection, setSelectionState] = useState<Selection>(null);
  const [hover, setHover] = useState<Selection>(null);
  const selectionRef = useRef<Selection>(null);
  // Written through, so commands chained in one handler see the new selection
  const setSelection = useCallback((sel: Selection) => {
    // Picking something to edit goes back to the design size, where edits land
    if (sel) setPreview(null);
    selectionRef.current = sel;
    setSelectionState(sel);
  }, []);

  // Undo or a screen switch can remove what was selected; treat that as no selection
  const selection = rawSelection && itemOf(screen, rawSelection) ? rawSelection : null;

  /* ---------------------------------------------------------------- view -- */

  const [view, setView] = useState({ zoom: 0.4, x: 0, y: 0 });
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    viewRef.current = view;
  }, [view]);
  const autoFit = useRef(true);
  const [clip, setClip] = useState(true);

  const frameSize = useRef({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (shown) frameSize.current = { width: shown.width, height: shown.height };
  }, [shown]);

  const fit = useCallback(() => {
    const el = canvasRef.current;
    const sc = frameSize.current;
    if (!el || !sc.width) return;
    const r = el.getBoundingClientRect();
    const zoom = Math.min((r.width - 96) / sc.width, (r.height - 110) / sc.height);
    setView({ zoom, x: (r.width - sc.width * zoom) / 2, y: (r.height - sc.height * zoom) / 2 + 8 });
    autoFit.current = true;
  }, []);

  // Refit only when the frame itself changes, never on ordinary edits
  const hasScreen = !!screen;
  useLayoutEffect(() => {
    if (hasScreen) fit();
  }, [active, shown?.width, shown?.height, fit, hasScreen]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => autoFit.current && fit());
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, ready]);

  const zoomAt = useCallback((factor: number, at?: Pt) => {
    const el = canvasRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const p = at ?? { x: r.width / 2, y: r.height / 2 };
    autoFit.current = false;
    setView((v) => {
      const zoom = Math.min(4, Math.max(0.08, v.zoom * factor));
      const k = zoom / v.zoom;
      return { zoom, x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k };
    });
  }, []);

  // Wheel pans; pinch (or ⌘/ctrl + wheel) zooms around the pointer. Needs a non-passive listener.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * 0.01), { x: e.clientX - r.left, y: e.clientY - r.top });
      } else {
        autoFit.current = false;
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, ready]);

  const toArtboard = useCallback((clientX: number, clientY: number): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.zoom, y: (clientY - r.top - v.y) / v.zoom };
  }, []);

  /* --------------------------------------------------------------- fonts -- */

  const [, setFontEpoch] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const remeasure = () => {
      setFontRoot(rootRef.current);
      setFontEpoch((n) => n + 1);
    };
    remeasure();
    document.fonts.ready.then(remeasure);
    document.fonts.addEventListener('loadingdone', remeasure);
    return () => document.fonts.removeEventListener('loadingdone', remeasure);
  }, [ready]);

  /* ------------------------------------------------------------ creating -- */

  const targetSheet = useCallback((): Sheet | undefined => {
    const sc = docRef.current?.screens.find((s) => s.id === activeRef.current);
    if (!sc) return;
    const sel = selectionRef.current;
    return sc.sheets.find((s) => s.id === sel?.sheet) ?? [...sc.sheets].reverse().find((s) => !s.locked && !s.hidden);
  }, []);

  /** A fresh sheet above the selected one; pass a shape id to cut the sheet itself to that shape. */
  const addSheet = useCallback((shape?: string) => {
    const sc = docRef.current?.screens.find((s) => s.id === activeRef.current);
    if (!sc) return;
    const color = PAPER_CYCLE[sc.sheets.length % PAPER_CYCLE.length];
    let size = { w: Math.round(sc.width * 0.62), h: Math.round(sc.height * 0.42) };
    let name = `Sheet ${sc.sheets.length + 1}`;
    if (shape) {
      // Same footprint as a plain sheet, but at the shape's own proportions
      const def = findShape(shape, docRef.current?.customShapes ?? []);
      const k = Math.min((sc.width * 0.62) / def.vw, (sc.height * 0.5) / def.vh);
      size = { w: Math.round(def.vw * k), h: Math.round(def.vh * k) };
      name = def.label;
    }
    const sheet = makeSheet({
      name,
      x: sc.width / 2 + (Math.random() - 0.5) * 60,
      y: sc.height / 2 + (Math.random() - 0.5) * 60,
      ...size,
      rotation: Math.round((Math.random() - 0.5) * 6 * 2) / 2,
      color,
      outline: shape ?? null,
    });
    const above = sc.sheets.findIndex((s) => s.id === selectionRef.current?.sheet);
    mapScreen((s) => {
      const sheets = [...s.sheets];
      sheets.splice(above >= 0 ? above + 1 : sheets.length, 0, sheet);
      return { ...s, sheets };
    });
    setSelection({ sheet: sheet.id });
  }, [setSelection, mapScreen]);

  const addMark = useCallback(
    (mark: Mark, sheetId?: string) => {
      let sheet = sheetId ? docRef.current?.screens.find((s) => s.id === activeRef.current)?.sheets.find((s) => s.id === sheetId) : targetSheet();
      if (!sheet) {
        addSheet();
        sheet = targetSheet();
      }
      if (!sheet) return;
      const id = sheet.id;
      mapSheet(id, (s) => ({ ...s, marks: [...s.marks, mark] }));
      setSelection({ sheet: id, mark: mark.id });
    },
    [addSheet, mapSheet, setSelection, targetSheet],
  );

  const addShape = useCallback(
    (shape = 'circle', sheetId?: string) => {
      const def = findShape(shape, docRef.current?.customShapes ?? []);
      const sheet = sheetId ? docRef.current?.screens.find((s) => s.id === activeRef.current)?.sheets.find((s) => s.id === sheetId) : targetSheet();
      const size = { w: 0, h: 0 };
      if (def.cat === 'frames' && sheet) {
        // Frames are meant to surround things. Ones that stretch take the sheet's shape with an even margin;
        // the rest fit inside it at their own proportions.
        const inset = Math.min(sheet.w, sheet.h) * 0.1;
        const k = Math.min((sheet.w * 0.8) / def.vw, (sheet.h * 0.8) / def.vh);
        Object.assign(size, def.stretch ? { w: sheet.w - inset * 2, h: sheet.h - inset * 2 } : { w: def.vw * k, h: def.vh * k });
      } else {
        const k = 240 / Math.max(def.vw, def.vh);
        Object.assign(size, { w: def.vw * k, h: def.vh * k });
      }
      addMark(makeShapeMark(shape, { name: def.label, w: Math.round(size.w), h: Math.round(size.h) }), sheetId);
    },
    [addMark, targetSheet],
  );

  const focusText = () => requestAnimationFrame(() => (document.getElementById('mark-text') as HTMLTextAreaElement | null)?.select());

  const addText = useCallback(
    (sheetId?: string, style: TextStyleId = 'number') => {
      addMark(makeStyledText(style), sheetId);
      focusText();
    },
    [addMark],
  );

  /* ------------------------------------------------------- edit commands -- */

  const removeSelection = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    if (sel.mark) mapSheet(sel.sheet, (s) => ({ ...s, marks: s.marks.filter((m) => m.id !== sel.mark) }));
    else mapScreen((sc) => ({ ...sc, sheets: sc.sheets.filter((s) => s.id !== sel.sheet) }));
    setSelection(sel.mark ? { sheet: sel.sheet } : null);
  }, [setSelection, mapScreen, mapSheet]);

  const duplicateSelection = useCallback((): Selection => {
    const sel = selectionRef.current;
    const item = itemOf(docRef.current?.screens.find((s) => s.id === activeRef.current), sel);
    if (!sel || !item) return null;
    if (item.mark) {
      const copy = cloneMark(item.mark);
      mapSheet(sel.sheet, (s) => {
        const marks = [...s.marks];
        marks.splice(marks.findIndex((m) => m.id === sel.mark) + 1, 0, copy);
        return { ...s, marks };
      });
      const next = { sheet: sel.sheet, mark: copy.id };
      setSelection(next);
      return next;
    }
    const copy = cloneSheet(item.sheet);
    mapScreen((sc) => {
      const sheets = [...sc.sheets];
      sheets.splice(sheets.findIndex((s) => s.id === sel.sheet) + 1, 0, copy);
      return { ...sc, sheets };
    });
    const next = { sheet: copy.id };
    setSelection(next);
    return next;
  }, [setSelection, mapScreen, mapSheet]);

  // What ⌘C last took. Lives outside the doc so it survives switching screens, and undo leaves it alone.
  const clipboard = useRef<{ item: { sheet: Sheet } | { mark: Mark }; from: string; pastes: number } | null>(null);

  const copySelection = useCallback(() => {
    const sel = selectionRef.current;
    const item = itemOf(docRef.current?.screens.find((s) => s.id === activeRef.current), sel);
    if (!sel || !item) return false;
    // `from` is where the original lives: its screen for a sheet, its sheet for a mark
    clipboard.current = item.mark
      ? { item: { mark: structuredClone(item.mark) }, from: sel.sheet, pastes: 0 }
      : { item: { sheet: structuredClone(item.sheet) }, from: activeRef.current, pastes: 0 };
    return true;
  }, []);

  /** Pastes into the active screen. Elsewhere it lands where the original sat; on top of the original it steps down and right. */
  const paste = useCallback(() => {
    const clip = clipboard.current;
    const sc = docRef.current?.screens.find((s) => s.id === activeRef.current);
    if (!clip || !sc) return;
    if ('mark' in clip.item) {
      const sheet = targetSheet();
      const n = sheet?.id === clip.from ? ++clip.pastes : 0;
      const { mark } = clip.item;
      addMark({ ...mark, id: uid('m'), x: mark.x + 16 * n, y: mark.y + 16 * n }, sheet?.id);
      return;
    }
    const n = sc.id === clip.from ? ++clip.pastes : 0;
    const src = clip.item.sheet;
    const copy: Sheet = { ...cloneSheet(src), name: src.name, x: src.x + 24 * n, y: src.y + 24 * n };
    const above = sc.sheets.findIndex((s) => s.id === selectionRef.current?.sheet);
    mapScreen((s) => {
      const sheets = [...s.sheets];
      sheets.splice(above >= 0 ? above + 1 : sheets.length, 0, copy);
      return { ...s, sheets };
    });
    setSelection({ sheet: copy.id });
  }, [addMark, mapScreen, setSelection, targetSheet]);

  /** Moves the selection through its stack. dir: ±1 one step, ±Infinity to the end. */
  const restack = useCallback(
    (dir: number) => {
      const sel = selectionRef.current;
      if (!sel) return;
      const move = <T extends { id: string }>(list: T[], id: string) => {
        const i = list.findIndex((x) => x.id === id);
        if (i < 0) return list;
        const j = Math.max(0, Math.min(list.length - 1, Number.isFinite(dir) ? i + dir : dir > 0 ? list.length - 1 : 0));
        if (i === j) return list;
        const next = [...list];
        next.splice(j, 0, ...next.splice(i, 1));
        return next;
      };
      if (sel.mark) mapSheet(sel.sheet, (s) => ({ ...s, marks: move(s.marks, sel.mark!) }));
      else mapScreen((sc) => ({ ...sc, sheets: move(sc.sheets, sel.sheet) }));
    },
    [mapScreen, mapSheet],
  );

  const patchItem = useCallback(
    (sel: NonNullable<Selection>, patch: Partial<Sheet & Mark>, key?: string) => {
      if (sel.mark) mapMark(sel.sheet, sel.mark, (m) => ({ ...m, ...(patch as Partial<Mark>) }), key);
      else mapSheet(sel.sheet, (s) => ({ ...s, ...(patch as Partial<Sheet>) }), key);
    },
    [mapMark, mapSheet],
  );

  /* ------------------------------------------------------------ gestures -- */

  const gesture = useRef<Gesture | null>(null);
  const [panning, setPanning] = useState(false);
  const [space, setSpace] = useState(false);
  const spaceRef = useRef(false);
  const [guides, setGuides] = useState<[Pt, Pt][]>([]);
  const [readout, setReadout] = useState<{ x: number; y: number; text: string } | null>(null);

  const beginPan = (e: React.PointerEvent) => {
    gesture.current = { kind: 'pan', id: e.pointerId, client: { x: e.clientX, y: e.clientY }, pan: { x: viewRef.current.x, y: viewRef.current.y } };
    setPanning(true);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (gesture.current || !screen) return; // ignore a second finger mid-gesture
    canvasRef.current!.focus({ preventScroll: true });
    canvasRef.current!.setPointerCapture(e.pointerId);
    if (e.button === 1 || spaceRef.current || previewing) return beginPan(e);
    if (e.button !== 0) return;

    const p = toArtboard(e.clientX, e.clientY);
    let hit = hitTest(screen, p, selectionRef.current, custom);
    if (!hit) {
      setSelection(null);
      return beginPan(e);
    }
    setSelection(hit);
    if (e.altKey) hit = duplicateSelection() ?? hit;
    const item = itemOf(docRef.current!.screens.find((s) => s.id === activeRef.current), hit);
    if (!item) return;
    gesture.current = { kind: 'move', id: e.pointerId, key: 'g:' + uid(), start: p, sel: hit, orig: item.mark ?? item.sheet, moved: false };
  };

  const startHandle = (e: React.PointerEvent, kind: 'resize' | 'rotate', hx = 0, hy = 0) => {
    e.stopPropagation();
    const sel = selectionRef.current;
    const item = itemOf(screen, sel);
    if (!sel || !item || gesture.current) return;
    canvasRef.current!.setPointerCapture(e.pointerId);
    const key = 'g:' + uid();
    const orig = item.mark ?? item.sheet;
    if (kind === 'resize') {
      gesture.current = { kind, id: e.pointerId, key, sel, orig, hx, hy };
    } else {
      const p = toArtboard(e.clientX, e.clientY);
      const center = { x: item.frame.x, y: item.frame.y };
      gesture.current = { kind, id: e.pointerId, key, sel, orig, center, angle0: (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) {
      if (screen && !previewing && e.pointerType === 'mouse' && !spaceRef.current) {
        const h = hitTest(screen, toArtboard(e.clientX, e.clientY), selectionRef.current, custom);
        if (h?.sheet !== hover?.sheet || h?.mark !== hover?.mark) setHover(h);
      }
      return;
    }
    if (e.pointerId !== g.id) return;

    if (g.kind === 'pan') {
      autoFit.current = false;
      setView((v) => ({ ...v, x: g.pan.x + e.clientX - g.client.x, y: g.pan.y + e.clientY - g.client.y }));
      return;
    }

    const p = toArtboard(e.clientX, e.clientY);
    const sheet = screen?.sheets.find((s) => s.id === g.sel.sheet);
    if (!sheet || !screen) return;
    const parent: Frame = g.sel.mark ? sheet : ORIGIN;
    const zoom = viewRef.current.zoom;
    const r = canvasRef.current!.getBoundingClientRect();
    const tag = (text: string) => setReadout({ x: e.clientX - r.left, y: e.clientY - r.top + 22, text });

    if (g.kind === 'move') {
      let d = { x: p.x - g.start.x, y: p.y - g.start.y };
      if (!g.moved && Math.hypot(d.x, d.y) * zoom < 2) return;
      g.moved = true;
      if (e.shiftKey) d = Math.abs(d.x) > Math.abs(d.y) ? { x: d.x, y: 0 } : { x: 0, y: d.y };
      // Express the drag in the parent's frame: a mark slides along its turned sheet
      const ld = g.sel.mark ? rotate(d, -sheet.rotation) : d;
      let x = g.orig.x + ld.x;
      let y = g.orig.y + ld.y;
      // Snap centers to the frame's (or sheet's) center lines
      const tol = 6 / zoom;
      const cx = g.sel.mark ? 0 : screen.width / 2;
      const cy = g.sel.mark ? 0 : screen.height / 2;
      const lines: [Pt, Pt][] = [];
      const spanX = g.sel.mark ? sheet.h / 2 : screen.height;
      const spanY = g.sel.mark ? sheet.w / 2 : screen.width;
      if (Math.abs(x - cx) < tol) {
        x = cx;
        lines.push(g.sel.mark ? [toParent({ x: 0, y: -spanX }, parent), toParent({ x: 0, y: spanX }, parent)] : [{ x: cx, y: 0 }, { x: cx, y: spanX }]);
      }
      if (Math.abs(y - cy) < tol) {
        y = cy;
        lines.push(g.sel.mark ? [toParent({ x: -spanY, y: 0 }, parent), toParent({ x: spanY, y: 0 }, parent)] : [{ x: 0, y: cy }, { x: spanY, y: cy }]);
      }
      setGuides(lines);
      patchItem(g.sel, { x: Math.round(x), y: Math.round(y) }, g.key);
      return;
    }

    if (g.kind === 'rotate') {
      const a = (Math.atan2(p.y - g.center.y, p.x - g.center.x) * 180) / Math.PI;
      let rot = g.orig.rotation + a - g.angle0;
      rot = ((((rot + 180) % 360) + 360) % 360) - 180;
      if (e.shiftKey) rot = Math.round(rot / 15) * 15;
      rot = Math.round(rot * 10) / 10;
      patchItem(g.sel, { rotation: rot }, g.key);
      tag(`${rot.toFixed(1)}°`);
      return;
    }

    // Resize: hold the opposite edge still, in the item's own turned frame
    const orig = g.orig;
    const isText = 'text' in orig && orig.type === 'text';
    const { w: w0, h: h0 } = isText ? markSize(orig as Mark) : { w: (orig as Sheet).w, h: (orig as Sheet).h };
    const frame: Frame = { x: orig.x, y: orig.y, rotation: orig.rotation };
    const lp = toLocal(toLocal(p, parent), frame);
    const fromCenter = e.altKey;
    const anchor = { x: fromCenter ? 0 : (-g.hx * w0) / 2, y: fromCenter ? 0 : (-g.hy * h0) / 2 };
    const span = fromCenter ? 2 : 1;
    let w = g.hx ? Math.max(4, (lp.x - anchor.x) * g.hx * span) : w0;
    let h = g.hy ? Math.max(4, (lp.y - anchor.y) * g.hy * span) : h0;
    if (isText || e.shiftKey) {
      const k = g.hx && g.hy ? Math.max(w / w0, h / h0) : g.hx ? w / w0 : h / h0;
      w = w0 * k;
      h = h0 * k;
    }
    const c = fromCenter ? { x: 0, y: 0 } : { x: g.hx ? anchor.x + (g.hx * w) / 2 : 0, y: g.hy ? anchor.y + (g.hy * h) / 2 : 0 };
    const raw = toParent(c, frame);
    const center = { x: Math.round(raw.x * 10) / 10, y: Math.round(raw.y * 10) / 10 };
    if (isText) {
      const size = Math.max(4, Math.round((orig as Mark).size * (h / h0) * 10) / 10);
      patchItem(g.sel, { x: center.x, y: center.y, size }, g.key);
      tag(`${Math.round(size)} pt`);
    } else {
      w = Math.round(w);
      h = Math.round(h);
      patchItem(g.sel, { x: center.x, y: center.y, w, h }, g.key);
      tag(`${w} × ${h}`);
    }
  };

  const endGesture = (e: React.PointerEvent) => {
    if (gesture.current?.id !== e.pointerId) return;
    gesture.current = null;
    setPanning(false);
    setGuides([]);
    setReadout(null);
  };

  /* ------------------------------------------------------------ keyboard -- */

  const [menu, setMenu] = useState<'shape' | 'text' | null>(null);
  // Whether the Shape menu cuts into the target sheet or lays down a sheet in that shape; remembered between visits
  const [shapeAs, setShapeAsState] = useState<'cut' | 'sheet'>(() => {
    try {
      return localStorage.getItem(SHAPE_AS_KEY) === 'sheet' ? 'sheet' : 'cut';
    } catch {
      return 'cut';
    }
  });
  const setShapeAs = (v: 'cut' | 'sheet') => {
    setShapeAsState(v);
    try {
      localStorage.setItem(SHAPE_AS_KEY, v);
    } catch {}
  };
  const svgInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      const sel = selectionRef.current;
      const k = e.key.toLowerCase();

      if (k === ' ') {
        e.preventDefault();
        spaceRef.current = true;
        setSpace(true);
        return;
      }
      if (mod && k === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && k === 'y') {
        e.preventDefault();
        return redo();
      }
      if (mod && k === 's') {
        e.preventDefault();
        return void saveToDisk();
      }
      if (mod && k === 'd') {
        e.preventDefault();
        return void duplicateSelection();
      }
      // Only claim ⌘C/⌘X when something is selected, so copying page text still works
      if (mod && (k === 'c' || k === 'x') && sel) {
        e.preventDefault();
        if (copySelection() && k === 'x') {
          // Nothing is left to sit on top of, so the first paste goes back exactly where it was cut from
          clipboard.current!.pastes = -1;
          removeSelection();
        }
        return;
      }
      if (mod && k === 'v' && clipboard.current) {
        e.preventDefault();
        return paste();
      }
      if (mod && (k === '0' || k === '1')) {
        e.preventDefault();
        return fit();
      }
      if (mod && (k === '=' || k === '+')) {
        e.preventDefault();
        return zoomAt(1.25);
      }
      if (mod && k === '-') {
        e.preventDefault();
        return zoomAt(0.8);
      }
      if (k === '[' || k === ']') {
        e.preventDefault();
        return restack((k === ']' ? 1 : -1) * (mod ? Infinity : 1));
      }
      if (mod) return;

      if (k === 'backspace' || k === 'delete') {
        e.preventDefault();
        return removeSelection();
      }
      if (k === 'escape') {
        setMenu(null);
        return setSelection(sel?.mark ? { sheet: sel.sheet } : null);
      }
      if (k === 'enter' && sel) {
        e.preventDefault();
        if (e.shiftKey) return setSelection({ sheet: sel.sheet });
        const sheet = docRef.current?.screens.find((s) => s.id === activeRef.current)?.sheets.find((s) => s.id === sel.sheet);
        const mark = sel.mark ? sheet?.marks.find((m) => m.id === sel.mark) : sheet?.marks.at(-1);
        if (sel.mark && mark?.type === 'text') return focusText();
        if (mark) return setSelection({ sheet: sel.sheet, mark: mark.id });
        return;
      }
      if (k.startsWith('arrow') && sel) {
        e.preventDefault();
        const item = itemOf(docRef.current?.screens.find((s) => s.id === activeRef.current), sel);
        if (!item) return;
        const n = e.shiftKey ? 10 : 1;
        let d = { x: k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, y: k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0 };
        // Arrows move along the screen, so a mark on a turned sheet still goes straight up
        if (item.mark) d = rotate(d, -item.sheet.rotation);
        const o = item.mark ?? item.sheet;
        return patchItem(sel, { x: o.x + d.x, y: o.y + d.y }, 'nudge');
      }
      if (k === 's') return addSheet();
      if (k === 't') return addText();
      if (k === 'c') return addShape('circle');
      if (k === 'h' && sel) {
        const item = itemOf(docRef.current?.screens.find((s) => s.id === activeRef.current), sel);
        if (item) patchItem(sel, { hidden: !(item.mark ?? item.sheet).hidden });
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        spaceRef.current = false;
        setSpace(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [setSelection, addShape, addSheet, addText, copySelection, duplicateSelection, fit, paste, patchItem, redo, removeSelection, restack, saveToDisk, undo, zoomAt]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => !(e.target as Element).closest?.('[data-menu]') && setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  /* ------------------------------------------------------ import / export -- */

  const importSvgs = useCallback(
    async (files: Iterable<File>) => {
      const added: CustomShape[] = [];
      for (const f of files) {
        if (!/\.svg$/i.test(f.name) && f.type !== 'image/svg+xml') continue;
        const shape = parseSvgShape(await f.text(), f.name.replace(/\.svg$/i, ''));
        if (shape) added.push(shape);
      }
      if (!added.length) return;
      commit((d) => ({ ...d, customShapes: [...d.customShapes, ...added] }));
      // Updating docRef synchronously above means the new shape resolves immediately
      addShape(added[0].id);
    },
    [addShape, commit],
  );

  const [dropping, setDropping] = useState(false);

  const exportPng = async () => {
    const node = artboardRef.current;
    const screen = shown;
    if (!node || !screen) return;
    setSelection(null);
    await document.fonts.ready;
    // The clone loses its ancestors, so pin the font variables on the artboard itself while exporting
    const computed = getComputedStyle(rootRef.current!);
    const vars = FONTS.map((f) => /var\((--[\w-]+)\)/.exec(f.css)![1]);
    vars.forEach((v) => node.style.setProperty(v, computed.getPropertyValue(v)));
    const options = { width: screen.width, height: screen.height, pixelRatio: 1, cacheBust: true, fontEmbedCSS: await embeddedFonts() };
    const patches: HTMLElement[] = [];
    let url: string;
    try {
      // html-to-image can't render backdrop-filter, so bake each frost in, bottom to top:
      // render what's beneath the sheet, blur it on a canvas, mask it to the paper, slot it under the sheet
      for (const [i, s] of screen.sheets.entries()) {
        if (s.hidden || s.opacity >= 1 || s.blur <= 0) continue;
        const below = await toPng(node, {
          ...options,
          filter: (n) => !(n instanceof HTMLElement && ('frost' in n.dataset || Number(n.dataset.layer ?? -1) >= i)),
        });
        const img = new Image();
        img.src = below;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = screen.width;
        canvas.height = screen.height;
        const ctx = canvas.getContext('2d')!;
        ctx.filter = `blur(${frostRadius(s)}px)`;
        ctx.drawImage(img, 0, 0);
        // Keep only the blur that lies under the paper
        const paper = new Image();
        paper.src = frostMask(s, custom, screen);
        await paper.decode();
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(paper, 0, 0);
        const patch = document.createElement('div');
        patch.dataset.layer = String(i);
        Object.assign(patch.style, {
          position: 'absolute',
          inset: '0',
          backgroundImage: `url(${canvas.toDataURL()})`,
          pointerEvents: 'none',
        });
        node.insertBefore(patch, node.querySelector(`[data-layer="${i}"]`));
        patches.push(patch);
      }
      url = await toPng(node, { ...options, filter: (n) => !(n instanceof HTMLElement && 'frost' in n.dataset) });
    } finally {
      vars.forEach((v) => node.style.removeProperty(v));
      patches.forEach((p) => p.remove());
    }
    download(`${screen.name || 'screen'}.png`, url);
  };

  const exportJson = () => {
    if (!doc) return;
    const blob = new Blob([JSON.stringify({ ...doc, active }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    download('cutout-studio.json', url);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importJson = async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isDoc(parsed)) return;
      const d = normalizeDoc(parsed);
      commit(() => d);
      setActive(d.screens.some((s) => s.id === d.active) ? d.active : d.screens[0].id);
      setSelection(null);
    } catch {}
  };

  /* ------------------------------------------------------------- screens -- */

  const screenOps = {
    onScreen: (id: string) => {
      setActive(id);
      setSelection(null);
    },
    onAddScreen: () => {
      const n = (docRef.current?.screens.length ?? 0) + 1;
      const base = makeScreen({ name: `Screen ${n}` });
      base.sheets[0].color = PAPER_CYCLE[(n * 3) % 4];
      commit((d) => ({ ...d, screens: [...d.screens, base] }));
      setActive(base.id);
      setSelection(null);
    },
    onDuplicateScreen: (id: string) => {
      const src = docRef.current?.screens.find((s) => s.id === id);
      if (!src) return;
      const copy: Screen = { ...src, id: uid('p'), name: src.name + ' copy', sheets: src.sheets.map((s) => ({ ...cloneSheet(s), name: s.name, x: s.x, y: s.y, locked: s.locked })) };
      commit((d) => {
        const screens = [...d.screens];
        screens.splice(screens.findIndex((s) => s.id === id) + 1, 0, copy);
        return { ...d, screens };
      });
      setActive(copy.id);
      setSelection(null);
    },
    onDeleteScreen: (id: string) => {
      const d0 = docRef.current;
      if (!d0 || d0.screens.length < 2) return;
      const i = d0.screens.findIndex((s) => s.id === id);
      commit((d) => ({ ...d, screens: d.screens.filter((s) => s.id !== id) }));
      if (id === activeRef.current) setActive(d0.screens[i === 0 ? 1 : i - 1].id);
    },
    onReorderScreens: (ids: string[]) =>
      commit((d) => ({ ...d, screens: ids.map((id) => d.screens.find((s) => s.id === id)!) }), 'reorder-screens'),
  };

  /* -------------------------------------------------------------- render -- */

  if (!doc || !screen) return <div className={`${styles.root} ${fontVariables}`} ref={rootRef} />;

  const sel = itemOf(screen, selection);
  const hov = hover && (hover.sheet !== selection?.sheet || hover.mark !== selection?.mark) ? itemOf(screen, hover) : null;
  const toScreen = (p: Pt) => ({ x: view.x + p.x * view.zoom, y: view.y + p.y * view.zoom });
  const corners = (it: Item) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sy]) => toScreen(toParent({ x: (sx * it.w) / 2, y: (sy * it.h) / 2 }, it.frame)));
  const poly = (pts: Pt[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');
  const target = screen.sheets.find((s) => s.id === selection?.sheet) ?? [...screen.sheets].reverse().find((s) => !s.locked && !s.hidden);
  // With nothing to cut into, a shape can only become a sheet
  const asSheet = shapeAs === 'sheet' || !target;

  return (
    <div className={`${styles.root} ${fontVariables}`} ref={rootRef}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <strong>Cutout</strong>
          <span>studio</span>
        </div>
        <SaveStatus
          state={!disk.writable ? 'browser' : disk.error ? 'error' : disk.saved === doc ? 'saved' : 'saving'}
          onSave={saveToDisk}
        />
        <button type="button" className={styles.tool} onClick={() => addSheet()} title="New sheet (S)">
          <Square /> Sheet
        </button>
        <div className={styles.popoverWrap} data-menu>
          <button type="button" className={styles.tool} data-active={menu === 'shape'} onClick={() => setMenu((m) => (m === 'shape' ? null : 'shape'))} title="Cut a shape (C for circle)">
            <Shapes /> Shape
          </button>
          {menu === 'shape' && (
            <div className={styles.popover} data-panel>
              <div className={styles.shapeAs}>
                <Segmented<'cut' | 'sheet'>
                  value={asSheet ? 'sheet' : 'cut'}
                  onChange={setShapeAs}
                  options={[
                    { value: 'cut', label: <><Scissors size={12} style={{ verticalAlign: -2 }} /> Cut into sheet</>, title: 'Cut the shape out of the selected sheet' },
                    { value: 'sheet', label: <><Square size={12} style={{ verticalAlign: -2 }} /> New sheet</>, title: 'Lay down a new sheet in this shape' },
                  ]}
                />
                <span>{asSheet ? 'A new sheet in the shape you pick' : `Cut into ${target?.name ?? 'a new sheet'}`}</span>
              </div>
              <ShapeLibrary
                starred={doc.starred}
                custom={custom}
                onToggleStar={toggleStar}
                onImport={() => svgInput.current?.click()}
                onPick={(id) => {
                  if (asSheet) addSheet(id);
                  else addShape(id);
                  setMenu(null);
                }}
              />
            </div>
          )}
        </div>
        <div className={styles.popoverWrap} data-menu>
          <button type="button" className={styles.tool} data-active={menu === 'text'} onClick={() => setMenu((m) => (m === 'text' ? null : 'text'))} title="Add text (T for a number)">
            <Type /> Text
          </button>
          {menu === 'text' && (
            <div className={styles.popover}>
              <div className={styles.sectionHead}>
                <span>Add to {target?.name ?? 'a new sheet'}</span>
              </div>
              <TextStyleList
                onPick={(id) => {
                  addText(undefined, id);
                  setMenu(null);
                }}
              />
            </div>
          )}
        </div>
        <div className={styles.divider} />
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={undo} disabled={!canStep.undo} title="Undo (⌘Z)" aria-label="Undo">
          <Undo2 />
        </button>
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={redo} disabled={!canStep.redo} title="Redo (⇧⌘Z)" aria-label="Redo">
          <Redo2 />
        </button>
        <div className={styles.spacer} />
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={() => zoomAt(0.8)} aria-label="Zoom out">
          <ZoomOut />
        </button>
        <span className={`${styles.zoom} ${styles.mono}`}>{Math.round(view.zoom * 100)}%</span>
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={() => zoomAt(1.25)} aria-label="Zoom in">
          <ZoomIn />
        </button>
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={fit} title="Fit (⌘0)" aria-label="Fit to screen">
          <Maximize />
        </button>
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} data-active={!clip} onClick={() => setClip((c) => !c)} title="Show paper past the frame" aria-label="Toggle clipping">
          <Scissors />
        </button>
        <div className={styles.divider} />
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={() => jsonInput.current?.click()} title="Open .json" aria-label="Open JSON">
          <FolderOpen />
        </button>
        <button type="button" className={`${styles.tool} ${styles.iconOnly}`} onClick={exportJson} title="Save .json" aria-label="Save JSON">
          <FileJson />
        </button>
        <button type="button" className={styles.tool} data-variant="primary" onClick={exportPng}>
          Export PNG
        </button>
        <input ref={svgInput} type="file" accept=".svg,image/svg+xml" multiple hidden onChange={(e) => e.target.files && importSvgs(e.target.files)} />
        <input ref={jsonInput} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
      </header>

      <LayersPanel
        screens={doc.screens}
        active={active}
        selection={selection}
        customShapes={custom}
        {...screenOps}
        onSelect={setSelection}
        onReorderSheets={(ids) =>
          mapScreen((sc) => ({ ...sc, sheets: [...ids].reverse().map((id) => sc.sheets.find((s) => s.id === id)!) }), 'reorder')
        }
        onReorderMarks={(sheetId, ids) =>
          mapSheet(sheetId, (s) => ({ ...s, marks: [...ids].reverse().map((id) => s.marks.find((m) => m.id === id)!) }), 'reorder')
        }
        onSheet={(id, patch) => mapSheet(id, (s) => ({ ...s, ...patch }))}
        onMark={(sheetId, id, patch) => mapMark(sheetId, id, (m) => ({ ...m, ...patch }))}
      />

      <main
        ref={canvasRef}
        className={styles.canvas}
        tabIndex={-1}
        data-panning={panning}
        data-space={space && !panning}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => {
          const hit = hitTest(screen, toArtboard(e.clientX, e.clientY), selectionRef.current, custom);
          if (hit && !hit.mark) {
            // Double-click a sheet to reach the cutout under the pointer
            const deeper = hitTest(screen, toArtboard(e.clientX, e.clientY), hit, custom);
            if (deeper?.mark) setSelection(deeper);
          } else if (hit?.mark) {
            const m = screen.sheets.find((s) => s.id === hit.sheet)?.marks.find((x) => x.id === hit.mark);
            if (m?.type === 'text') focusText();
          }
        }}
        onDragOver={(e) => {
          if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropping(false);
          importSvgs(e.dataTransfer.files);
        }}
      >
        <div className={styles.world} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          <div ref={artboardRef} className={styles.artboard} data-clip={clip} style={{ width: shown!.width, height: shown!.height, background: shown!.background }}>
            {shown!.sheets.map((s, i) => (
              <SheetView key={s.id} sheet={s} custom={custom} layer={i} />
            ))}
          </div>
        </div>

        <div className={`${styles.frameLabel} ${styles.mono}`} style={{ left: view.x, top: view.y, bottom: 'auto', transform: 'translateY(-100%)' }}>
          {screen.name} · {shown!.width}×{shown!.height}
          {previewing && ` · ${ARTBOARDS[preview!].label} preview`}
        </div>

        <svg className={styles.overlay}>
          {hov && <polygon points={poly(corners(hov))} fill="none" stroke="var(--ui-select)" strokeWidth={1} opacity={0.55} />}
          {sel?.mark && <polygon points={poly(corners({ ...sel, frame: sel.sheet, w: sel.sheet.w, h: sel.sheet.h }))} fill="none" stroke="var(--ui-select)" strokeWidth={1} strokeDasharray="3 4" opacity={0.5} />}
          {guides.map(([a, b], i) => {
            const A = toScreen(a);
            const B = toScreen(b);
            return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke="#ff5aa0" strokeWidth={1} />;
          })}
          {sel && (() => {
            const pts = corners(sel);
            const isText = sel.mark?.type === 'text';
            const locked = !sel.mark && sel.sheet.locked;
            const rot = sel.frame.rotation;
            const up = rotate({ x: 0, y: -1 }, rot);
            const topMid = toScreen(toParent({ x: 0, y: -sel.h / 2 }, sel.frame));
            const knob = { x: topMid.x + up.x * 26, y: topMid.y + up.y * 26 };
            return (
              <g>
                <polygon points={poly(pts)} fill="none" stroke="var(--ui-select)" strokeWidth={1.25} />
                {!locked && (
                  <>
                    <line x1={topMid.x} y1={topMid.y} x2={knob.x} y2={knob.y} stroke="var(--ui-select)" strokeWidth={1.25} />
                    <g onPointerDown={(e) => startHandle(e, 'rotate')} style={{ cursor: 'grab' }}>
                      <circle className={styles.hitPad} cx={knob.x} cy={knob.y} r={14} />
                      <circle className={styles.rotateHandle} cx={knob.x} cy={knob.y} r={5} />
                    </g>
                    {HANDLES.filter(([hx, hy]) => !isText || (hx && hy)).map(([hx, hy]) => {
                      const c = toScreen(toParent({ x: (hx * sel.w) / 2, y: (hy * sel.h) / 2 }, sel.frame));
                      // Pick the resize cursor nearest the handle's on-screen direction
                      const a = (Math.atan2(hy, hx) * 180) / Math.PI + rot;
                      const cursor = CURSORS[((Math.round(a / 45) % 4) + 4) % 4];
                      return (
                        <g key={`${hx}${hy}`} onPointerDown={(e) => startHandle(e, 'resize', hx, hy)} style={{ cursor }}>
                          <rect className={styles.hitPad} x={c.x - 11} y={c.y - 11} width={22} height={22} />
                          <rect className={styles.handle} x={c.x - 4} y={c.y - 4} width={8} height={8} rx={1.5} />
                        </g>
                      );
                    })}
                  </>
                )}
              </g>
            );
          })()}
        </svg>

        {readout && (
          <div className={`${styles.readout} ${styles.mono}`} style={{ left: readout.x, top: readout.y }}>
            {readout.text}
          </div>
        )}

        <div className={`${styles.hints} ${styles.mono}`}>
          <span>
            <span className={styles.kbd}>S</span> sheet
          </span>
          <span>
            <span className={styles.kbd}>C</span>/<span className={styles.kbd}>T</span> cut circle / text
          </span>
          <span>
            <span className={styles.kbd}>↵</span> into sheet
          </span>
          <span>
            <span className={styles.kbd}>⌥</span> drag to copy
          </span>
          <span>
            <span className={styles.kbd}>[</span>
            <span className={styles.kbd}>]</span> restack
          </span>
          <span>
            <span className={styles.kbd}>space</span> pan
          </span>
        </div>

        {dropping && <div className={styles.dropHint}>Drop SVGs to add them as cutouts</div>}
      </main>

      <aside className={styles.right} data-panel>
        <Inspector
          screen={screen}
          preview={preview}
          onPreview={(id) => {
            setSelection(null);
            setPreview(id);
          }}
          selection={selection}
          customShapes={custom}
          updateScreen={(patch, key) => mapScreen((s) => ({ ...s, ...patch }), key)}
          updateSheet={(id, patch, key) => mapSheet(id, (s) => ({ ...s, ...patch }), key)}
          updateMark={(sheetId, id, patch, key) => mapMark(sheetId, id, (m) => ({ ...m, ...patch }), key)}
          addShape={(sheetId) => addShape('circle', sheetId)}
          addText={(sheetId) => addText(sheetId)}
          starred={doc.starred}
          onToggleStar={toggleStar}
          onImportSvg={() => svgInput.current?.click()}
        />
      </aside>
    </div>
  );
}

const SAVE_LABEL = {
  saved: 'Saved to designs/cutout-studio.json',
  saving: 'Saving…',
  error: 'Couldn’t save · retry',
  browser: 'Saved in this browser',
} as const;

function SaveStatus({ state, onSave }: { state: keyof typeof SAVE_LABEL; onSave: () => void }) {
  return (
    <button
      type="button"
      className={`${styles.saveStatus} ${styles.mono}`}
      data-state={state}
      onClick={onSave}
      title={state === 'browser' ? 'Run the dev server to save into the repo' : 'Save now (⌘S)'}
    >
      <span className={styles.saveDot} />
      {SAVE_LABEL[state]}
    </button>
  );
}
