'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, Star, Upload, X } from 'lucide-react';
import type { CustomShape } from './model';
import { CATEGORIES, CREDITS, SHAPES, libraryShapes, type ShapeDef } from './shapes';
import { ShapeIcon } from './Controls';
import styles from './cutout.module.css';

const CAT_KEY = 'cutout-studio:shape-category';
const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

type Props = {
  value?: string | null;
  starred: string[];
  custom: CustomShape[];
  onPick: (id: string) => void;
  onToggleStar: (id: string) => void;
  onImport?: () => void;
  /** Tiles per row */
  columns?: number;
  /** Height of the scrolling grid */
  height?: number;
};

type Hover = { shape: ShapeDef; tile: DOMRect; panel: DOMRect; instant: boolean } | null;

/**
 * Every cutout shape in one place: search, category chips, stars, and a large
 * preview on hover. Shared by the toolbar menu and the inspector.
 */
export function ShapeLibrary({ value, starred, custom, onPick, onToggleStar, onImport, columns = 6, height = 320 }: Props) {
  const all = useMemo<ShapeDef[]>(() => [...SHAPES, ...libraryShapes(), ...custom.map((c) => ({ ...c, cat: 'custom' }))], [custom]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    all.forEach((s) => (c[s.cat ?? 'basic'] = (c[s.cat ?? 'basic'] ?? 0) + 1));
    return c;
  }, [all]);

  const [cat, setCatState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CAT_KEY);
      if (saved) return saved;
    } catch {}
    return starred.length ? 'starred' : 'basic';
  });
  const setCat = (c: string) => {
    setCatState(c);
    try {
      localStorage.setItem(CAT_KEY, c);
    } catch {}
  };
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();
  const shown = q
    ? all.filter((s) => s.label.toLowerCase().includes(q) || (CAT_LABEL[s.cat ?? ''] ?? '').toLowerCase().includes(q))
    : cat === 'starred'
      ? starred.map((id) => all.find((s) => s.id === id)).filter((s): s is ShapeDef => !!s)
      : all.filter((s) => (s.cat ?? 'basic') === cat);

  // Frames arrive in numbered sheets from the source file; keep them grouped so the grid has landmarks
  const groups: { title?: string; shapes: ShapeDef[] }[] =
    !q && cat === 'frames'
      ? Object.entries(
          shown.reduce<Record<string, ShapeDef[]>>((g, s) => {
            (g[s.set ?? 0] ??= []).push(s);
            return g;
          }, {}),
        ).map(([set, shapes]) => ({ title: `Set ${set}${set === '1' ? ' · landscape' : ''}`, shapes }))
      : [{ shapes: shown }];

  /* Hover preview: a short wait the first time, then instant while gliding across tiles */
  const [hover, setHover] = useState<Hover>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  const warm = useRef(false);
  const enter = (shape: ShapeDef, el: HTMLElement, e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(closeTimer.current);
    clearTimeout(openTimer.current);
    const show = () => {
      warm.current = true;
      // The panel the library lives in (popover or inspector), so the preview never covers the grid
      const panel = (rootRef.current?.closest('[data-panel]') ?? rootRef.current)!.getBoundingClientRect();
      setHover({ shape, tile: el.getBoundingClientRect(), panel, instant: hover !== null });
    };
    if (warm.current) show();
    else openTimer.current = window.setTimeout(show, 380);
  };
  const leave = () => {
    clearTimeout(openTimer.current);
    closeTimer.current = window.setTimeout(() => {
      warm.current = false;
      setHover(null);
    }, 120);
  };
  useEffect(() => () => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  }, []);

  const chips = [{ id: 'starred', label: 'Starred' }, ...CATEGORIES.filter((c) => counts[c.id])];

  return (
    <div className={styles.lib} ref={rootRef}>
      <label className={styles.libSearch}>
        <Search size={13} aria-hidden />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${all.length} shapes`} aria-label="Search shapes" spellCheck={false} />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Clear search">
            <X size={12} />
          </button>
        )}
      </label>

      {!q && (
        <div className={styles.libChips} role="tablist">
          {chips.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={styles.libChip} data-on={cat === c.id} onClick={() => setCat(c.id)}>
              {c.id === 'starred' && <Star size={11} fill={cat === c.id ? 'currentColor' : 'none'} aria-hidden />}
              {c.label}
              <span>{c.id === 'starred' ? starred.length : counts[c.id]}</span>
            </button>
          ))}
        </div>
      )}

      <div className={styles.libScroll} style={{ maxHeight: height }} onPointerLeave={leave}>
        {shown.length === 0 && (
          <div className={styles.libEmpty}>
            {q ? (
              <>No shapes match “{query}”.</>
            ) : cat === 'starred' ? (
              <>
                Hover a shape and tap <Star size={11} style={{ verticalAlign: -1 }} /> to keep it here.
              </>
            ) : (
              <>Nothing here yet.</>
            )}
          </div>
        )}
        {groups.map((g, gi) => (
          <div key={g.title ?? gi}>
            {g.title && <div className={styles.libGroupHead}>{g.title}</div>}
            <div className={styles.libGrid} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
              {g.shapes.map((s) => {
                const isStarred = starred.includes(s.id);
                return (
                  <div key={s.id} className={styles.libTile} data-on={s.id === value}>
                    <button type="button" className={styles.libPick} aria-label={s.label} onClick={() => onPick(s.id)} onPointerEnter={(e) => enter(s, e.currentTarget, e)} onPointerLeave={leave}>
                      <ShapeIcon shape={s} />
                    </button>
                    <button
                      type="button"
                      className={styles.libStar}
                      data-on={isStarred}
                      aria-label={isStarred ? `Unstar ${s.label}` : `Star ${s.label}`}
                      aria-pressed={isStarred}
                      onClick={() => onToggleStar(s.id)}
                    >
                      <Star size={11} fill={isStarred ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className={styles.libFoot}>
        <span>{CREDITS}</span>
        {onImport && (
          <button type="button" className={styles.textButton} onClick={onImport}>
            <Upload size={11} style={{ verticalAlign: -1 }} /> Import SVG
          </button>
        )}
      </div>

      {hover && typeof document !== 'undefined' && createPortal(<Preview hover={hover} starred={starred.includes(hover.shape.id)} />, document.body)}
    </div>
  );
}

const PREVIEW = 232;

function Preview({ hover, starred }: { hover: NonNullable<Hover>; starred: boolean }) {
  const { shape, tile, panel, instant } = hover;
  // Beside the whole panel, on whichever side has room, level with the hovered tile
  const right = panel.right + 10 + PREVIEW < window.innerWidth;
  const left = right ? panel.right + 10 : panel.left - 10 - PREVIEW;
  const top = Math.max(12, Math.min(window.innerHeight - PREVIEW - 72, tile.top + tile.height / 2 - PREVIEW / 2));
  const ratio = shape.vw / shape.vh;
  return (
    <div
      className={styles.libPreview}
      data-instant={instant}
      style={{ left, top, width: PREVIEW, transformOrigin: right ? 'left center' : 'right center' }}
      aria-hidden
    >
      <div className={styles.libPreviewArt}>
        <ShapeIcon shape={shape} />
      </div>
      <div className={styles.libPreviewMeta}>
        <strong>
          {starred && <Star size={11} fill="currentColor" style={{ verticalAlign: -1, marginRight: 4 }} />}
          {shape.label}
        </strong>
        <span>
          {CAT_LABEL[shape.cat ?? 'basic']} · {shape.stretch ? 'stretches to any size' : ratio >= 1 ? `${ratio.toFixed(2)} : 1` : `1 : ${(1 / ratio).toFixed(2)}`}
        </span>
      </div>
    </div>
  );
}
