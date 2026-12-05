'use client';

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, ClipboardPaste, Columns3, CopyPlus, LayoutGrid, PenLine, Scissors, X } from 'lucide-react';
import { SheetView } from './SheetView';
import { findShape } from './shapes';
import { FONTS } from './fonts';
import type { CustomShape, Screen, Sheet } from './model';
import { PAGES } from '@/components/commonplace/screens';
import { MINE, beatOrder, boundsOf, buildSystems, takeFromDoc, takeFromOutside, type Clipping, type System, type Take } from './systems';
import styles from './library.module.css';

type View = { mode: 'compare'; beat: string } | { mode: 'system'; system: string } | { mode: 'inspect'; key: string; back: 'compare' | 'system' };

const PREFS_KEY = 'cutout-studio:library';
const NEW_SCREEN = '__new';

const readPrefs = (): { hidden: string[]; view?: View } => {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') ?? { hidden: [] };
  } catch {
    return { hidden: [] };
  }
};

const SOURCE_NOTE = {
  doc: 'In this document',
  code: 'Drawn in code',
  archive: 'Retired draft',
} as const;

/* ---------------------------------------------------------------- boards -- */

/** A screen drawn small. Lazy: nothing is painted until it scrolls near the view, then it stays. */
const Board = memo(function Board({
  screen,
  custom,
  scale,
  lazy = true,
  children,
}: {
  screen: Screen;
  custom: CustomShape[];
  scale: number;
  lazy?: boolean;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(!lazy);
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '400px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return (
    <div
      ref={ref}
      className={styles.board}
      style={{
        width: screen.width * scale,
        height: screen.height * scale,
        background: screen.background,
      }}
    >
      {seen && (
        <div
          className={styles.boardInner}
          style={{
            width: screen.width,
            height: screen.height,
            transform: `scale(${scale})`,
          }}
        >
          {screen.sheets.map((s, i) => (
            <SheetView key={s.id} sheet={s} custom={custom} layer={i} />
          ))}
          {children}
        </div>
      )}
    </div>
  );
});

/** Clipped pieces, framed to fill a box of the given size. */
const Pieces = memo(function Pieces({ sheets, custom, box, background }: { sheets: Sheet[]; custom: CustomShape[]; box: number; background?: string }) {
  const b = boundsOf(sheets);
  const k = Math.min(box / b.w, box / b.h) * 0.86;
  return (
    <div className={styles.pieces} style={{ width: box, height: box, background }}>
      <div
        className={styles.boardInner}
        style={{
          width: b.w,
          height: b.h,
          transform: `translate(${(box - b.w * k) / 2}px, ${(box - b.h * k) / 2}px) scale(${k})`,
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `translate(${-b.x}px, ${-b.y}px)`,
          }}
        >
          {sheets.map((s, i) => (
            <SheetView key={s.id} sheet={s} custom={custom} layer={i} />
          ))}
        </div>
      </div>
    </div>
  );
});

/** Fits a row of screens into the space a ref'd element has. */
function useFit(widths: number[], height: number, captionH: number, gap: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // One row, or wrapped onto two or three if that lets every take be drawn larger
  const n = Math.max(1, widths.length);
  const widest = Math.max(1, ...widths);
  let best = { scale: 0, cols: n };
  for (let rows = 1; rows <= Math.min(3, n); rows++) {
    const cols = Math.ceil(n / rows);
    const byWidth = (size.w - gap * (cols - 1)) / (cols * widest);
    const byHeight = (size.h - rows * captionH - gap * (rows - 1)) / (rows * (height || 1));
    const scale = Math.min(byWidth, byHeight);
    if (scale > best.scale * 1.08) best = { scale, cols };
  }
  // Never so small a take can't be read: past this, the row scrolls instead
  const scale = Math.max(0.11, Math.min(best.scale, 0.5));
  return {
    ref,
    scale,
    cols: best.cols,
    maxWidth: best.cols * widest * scale + gap * (best.cols - 1),
  };
}

/* --------------------------------------------------------------- library -- */

export function Library({
  screens,
  custom,
  clippings,
  activeId,
  onClip,
  onUnclip,
  onPaste,
  onAdopt,
  onOpen,
  onClose,
}: {
  screens: Screen[];
  custom: CustomShape[];
  clippings: Clipping[];
  activeId: string;
  onClip: (c: Clipping) => void;
  onUnclip: (id: string) => void;
  /** Pastes into a screen of the document, or a new one when target is null. Returns the screen it landed on. */
  onPaste: (c: Clipping, target: string | null) => string | undefined;
  /** Copies a whole take into the document as one of the user's own screens. */
  onAdopt: (t: Take) => void;
  onOpen: (screenId: string) => void;
  onClose: () => void;
}) {
  /* ------------------------------------------------------------ sources -- */

  const [archive, setArchive] = useState<Screen[]>([]);
  useEffect(() => {
    let live = true;
    fetch('/api/cutout/archive', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => live && Array.isArray(d?.screens) && setArchive(d.screens))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const takes = useMemo(
    () => [
      ...screens.filter((s) => !s.between).map(takeFromDoc),
      ...PAGES.map((p) => takeFromOutside(p.screen, 'Commonplace', 'code', 'cp')),
      ...archive.map((s) => takeFromOutside(s, 'Archive', 'archive', 'ar')),
    ],
    [screens, archive],
  );
  const systems = useMemo(() => buildSystems(takes), [takes]);
  const beats = useMemo(() => beatOrder(takes), [takes]);
  const takeByKey = useMemo(() => new Map(takes.map((t) => [t.key, t])), [takes]);
  const systemOf = useCallback((name: string) => systems.find((s) => s.name === name), [systems]);

  /* -------------------------------------------------------------- prefs -- */

  const [hidden, setHidden] = useState<string[]>(() => readPrefs().hidden ?? []);
  const [view, setView] = useState<View>(() => {
    const v = readPrefs().view;
    return v && v.mode !== 'inspect' ? v : { mode: 'compare', beat: '' };
  });
  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          hidden,
          view: view.mode === 'inspect' ? undefined : view,
        }),
      );
    } catch {}
  }, [hidden, view]);

  const beat = view.mode === 'compare' ? (beats.includes(view.beat) ? view.beat : beats[0]) : '';
  const shownSystems = systems.filter((s) => !hidden.includes(s.name));

  /* ---------------------------------------------------------- inspecting -- */

  const inspecting = view.mode === 'inspect' ? takeByKey.get(view.key) : undefined;
  const [picked, setPicked] = useState<string[]>([]);
  const [hoverPiece, setHoverPiece] = useState<string | null>(null);
  const inspectKey = view.mode === 'inspect' ? view.key : '';
  // A fresh take starts with nothing picked
  const [pickedFor, setPickedFor] = useState(inspectKey);
  if (pickedFor !== inspectKey) {
    setPickedFor(inspectKey);
    setPicked([]);
    setHoverPiece(null);
  }

  const inspect = (t: Take) =>
    setView({
      mode: 'inspect',
      key: t.key,
      back: view.mode === 'system' ? 'system' : 'compare',
    });
  const back = useCallback(() => {
    if (view.mode !== 'inspect') return onClose();
    const t = takeByKey.get(view.key);
    setView(view.back === 'system' && t ? { mode: 'system', system: t.system } : { mode: 'compare', beat: t?.beat ?? beats[0] });
  }, [view, takeByKey, beats, onClose]);

  /** The takes to step through from the one being inspected: its beat in compare, its system otherwise. */
  const siblings = useMemo(() => {
    if (!inspecting || view.mode !== 'inspect') return [];
    if (view.back === 'system') return takes.filter((t) => t.system === inspecting.system);
    return shownSystems.flatMap((s) => s.takes.filter((t) => t.beat === inspecting.beat));
  }, [inspecting, view, takes, shownSystems]);

  const step = useCallback(
    (dir: number) => {
      if (view.mode === 'compare') {
        const i = beats.indexOf(beat);
        const next = beats[(i + dir + beats.length) % beats.length];
        if (next) setView({ mode: 'compare', beat: next });
      } else if (view.mode === 'inspect' && siblings.length) {
        const i = siblings.findIndex((t) => t.key === view.key);
        const next = siblings[(i + dir + siblings.length) % siblings.length];
        setView({ ...view, key: next.key });
      } else if (view.mode === 'system') {
        const i = systems.findIndex((s) => s.name === view.system);
        const next = systems[(i + dir + systems.length) % systems.length];
        setView({ mode: 'system', system: next.name });
      }
    },
    [view, beats, beat, siblings, systems],
  );

  /* ------------------------------------------------------------ clipping -- */

  const [target, setTarget] = useState(activeId);
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [flash]);

  const clip = (t: Take, sheets: Sheet[]) => {
    if (!sheets.length) return;
    const c: Clipping = {
      id: Math.random().toString(36).slice(2, 9),
      name: sheets.length <= 3 ? sheets.map((x) => x.name).join(' + ') : `${sheets[0].name} + ${sheets.length - 1} more`,
      sheets: structuredClone(sheets),
      from: {
        system: t.system,
        screen: t.screen.name,
        title: t.title || t.beat,
      },
      width: t.screen.width,
      height: t.screen.height,
      background: t.screen.background,
    };
    onClip(c);
    setPicked([]);
    setFlash({ id: c.id, text: 'Clipped' });
  };

  const paste = (c: Clipping) => {
    const landed = onPaste(c, target === NEW_SCREEN ? null : target);
    if (landed) {
      setTarget(landed);
      setFlash({ id: c.id, text: 'Pasted' });
    }
  };

  /* ------------------------------------------------------------ keyboard -- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
      } else if (e.key === 'Enter' && view.mode === 'inspect' && inspecting && picked.length) {
        e.preventDefault();
        clip(
          inspecting,
          inspecting.screen.sheets.filter((s) => picked.includes(s.id)),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* -------------------------------------------------------------- render -- */

  const mineScreens = screens.filter((s) => !s.between && takeFromDoc(s).system === MINE);
  const otherScreens = screens.filter((s) => !s.between && takeFromDoc(s).system !== MINE);

  return (
    <div className={styles.library} role="dialog" aria-label="Design system library">
      {/* Rail: what to look at */}
      <nav className={styles.rail}>
        <div className={styles.railHead}>
          <button
            type="button"
            className={styles.modeButton}
            data-active={view.mode === 'compare' || (view.mode === 'inspect' && view.back === 'compare')}
            onClick={() =>
              setView({
                mode: 'compare',
                beat: inspecting?.beat ?? beat ?? beats[0],
              })
            }
          >
            <Columns3 size={14} /> Compare
          </button>
          <button
            type="button"
            className={styles.modeButton}
            data-active={view.mode === 'system' || (view.mode === 'inspect' && view.back === 'system')}
            onClick={() =>
              setView({
                mode: 'system',
                system: inspecting?.system ?? shownSystems[0]?.name ?? systems[0].name,
              })
            }
          >
            <LayoutGrid size={14} /> Systems
          </button>
        </div>

        <h3 className={styles.railTitle}>Systems</h3>
        <ul className={styles.systemList}>
          {systems.map((s) => {
            const off = hidden.includes(s.name);
            const current = (view.mode === 'system' && view.system === s.name) || inspecting?.system === s.name;
            return (
              <li key={s.name} className={styles.systemRow} data-off={off || undefined} data-current={current || undefined}>
                <button
                  type="button"
                  className={styles.eye}
                  role="switch"
                  aria-checked={!off}
                  aria-label={`Show ${s.name} when comparing`}
                  title={off ? 'Hidden from Compare' : 'Shown in Compare'}
                  onClick={() => setHidden((h) => (off ? h.filter((x) => x !== s.name) : [...h, s.name]))}
                >
                  <span className={styles.chip} style={{ background: s.swatch }} />
                </button>
                <button type="button" className={styles.systemName} onClick={() => setView({ mode: 'system', system: s.name })}>
                  <span>{s.name}</span>
                  <span className={styles.count}>{s.takes.length}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <h3 className={styles.railTitle}>Beats</h3>
        <ol className={styles.beatList}>
          {beats.map((b) => {
            const n = shownSystems.reduce((a, s) => a + s.takes.filter((t) => t.beat === b).length, 0);
            const current = (view.mode === 'compare' && beat === b) || (view.mode === 'inspect' && view.back === 'compare' && inspecting?.beat === b);
            return (
              <li key={b}>
                <button type="button" className={styles.beatRow} data-current={current || undefined} onClick={() => setView({ mode: 'compare', beat: b })}>
                  <span>{b}</span>
                  <span className={styles.count}>{n}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Stage: the work */}
      <main className={styles.stage}>
        {view.mode === 'compare' && beat && (
          <Compare beat={beat} index={beats.indexOf(beat)} total={beats.length} systems={shownSystems} custom={custom} onStep={step} onInspect={inspect} />
        )}
        {view.mode === 'system' && systemOf(view.system) && (
          <SystemView
            system={systemOf(view.system)!}
            position={`${systems.findIndex((s) => s.name === view.system) + 1} of ${systems.length}`}
            beats={beats}
            custom={custom}
            onStep={step}
            onInspect={inspect}
          />
        )}
        {view.mode === 'inspect' && inspecting && (
          <Inspect
            take={inspecting}
            swatch={systemOf(inspecting.system)?.swatch}
            custom={custom}
            position={[siblings.findIndex((t) => t.key === inspecting.key) + 1, siblings.length]}
            picked={picked}
            hover={hoverPiece}
            onHover={setHoverPiece}
            onTogglePick={(id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
            onSetPicked={setPicked}
            onClip={(sheets) => clip(inspecting, sheets)}
            onAdopt={() => {
              onAdopt(inspecting);
              setFlash({ id: inspecting.key, text: 'Copied to Mine' });
            }}
            onOpen={inspecting.source === 'doc' ? () => onOpen(inspecting.screen.id) : undefined}
            onBack={back}
            onStep={step}
            flash={flash?.id === inspecting.key ? flash.text : null}
          />
        )}
        {view.mode === 'inspect' && !inspecting && <p className={styles.empty}>That take isn’t in the library any more.</p>}
      </main>

      {/* Tray: what's been kept, and where it goes */}
      <aside className={styles.tray}>
        <div className={styles.trayHead}>
          <h3 className={styles.trayTitle}>
            Clippings <span className={styles.count}>{clippings.length}</span>
          </h3>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close the library" title="Close (Esc)">
            <X size={16} />
          </button>
        </div>

        {clippings.length === 0 ? (
          <p className={styles.trayEmpty}>Open any take and click the pieces you like. They wait here until you paste them into a screen of your own.</p>
        ) : (
          <ul className={styles.clipList}>
            {[...clippings].reverse().map((c) => (
              <li key={c.id} className={styles.clip} data-flash={flash?.id === c.id || undefined}>
                <Pieces sheets={c.sheets} custom={custom} box={64} background={c.background} />
                <div className={styles.clipText}>
                  <span className={styles.clipName}>{c.name}</span>
                  <span className={styles.clipFrom}>
                    <span className={styles.dot} style={{ background: systemOf(c.from.system)?.swatch }} />
                    {c.from.system} · {c.from.title}
                  </span>
                  {flash?.id === c.id && <span className={styles.flash}>{flash.text}</span>}
                </div>
                <div className={styles.clipActions}>
                  <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => paste(c)}
                    title="Paste into the screen below"
                    aria-label={`Paste ${c.name}`}
                  >
                    <ClipboardPaste size={14} />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => onUnclip(c.id)}
                    title="Remove this clipping"
                    aria-label={`Remove ${c.name}`}
                  >
                    <X size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className={styles.trayFoot}>
          <label className={styles.targetLabel} htmlFor="library-target">
            Paste into
          </label>
          <select
            id="library-target"
            className={styles.select}
            value={screens.some((s) => s.id === target) ? target : NEW_SCREEN}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value={NEW_SCREEN}>A new screen</option>
            {mineScreens.length > 0 && (
              <optgroup label="Mine">
                {mineScreens.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Systems">
              {otherScreens.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          </select>
          {screens.some((s) => s.id === target) && (
            <button type="button" className={styles.textButton} onClick={() => onOpen(target)}>
              <PenLine size={13} /> Edit this screen
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

/* --------------------------------------------------------------- compare -- */

function Compare({
  beat,
  index,
  total,
  systems,
  custom,
  onStep,
  onInspect,
}: {
  beat: string;
  index: number;
  total: number;
  systems: System[];
  custom: CustomShape[];
  onStep: (d: number) => void;
  onInspect: (t: Take) => void;
}) {
  const takes = systems.flatMap((s) => s.takes.filter((t) => t.beat === beat));
  const { ref, scale, maxWidth } = useFit(
    takes.map((t) => t.screen.width),
    Math.max(1920, ...takes.map((t) => t.screen.height)),
    54,
    20,
  );
  return (
    <section className={styles.compare}>
      <header className={styles.stageHead}>
        <div>
          <h2 className={styles.stageTitle}>{beat}</h2>
          <p className={styles.stageSub}>
            {takes.length} {takes.length === 1 ? 'take' : 'takes'} across {new Set(takes.map((t) => t.system)).size} systems. Open one to clip its pieces.
          </p>
        </div>
        <Stepper label={`${index + 1} of ${total}`} onStep={onStep} what="beat" />
      </header>
      <div ref={ref} className={styles.row}>
        <div className={styles.rowInner} style={{ maxWidth }}>
          {takes.length === 0 && <p className={styles.empty}>No shown system has a take of {beat}. Turn more systems on in the rail.</p>}
          {takes.map((t) => (
            <TakeCard
              key={t.key}
              take={t}
              custom={custom}
              scale={scale}
              swatch={systems.find((s) => s.name === t.system)?.swatch}
              onOpen={() => onInspect(t)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function TakeCard({
  take,
  custom,
  scale,
  swatch,
  onOpen,
  showBeat,
}: {
  take: Take;
  custom: CustomShape[];
  scale: number;
  swatch?: string;
  onOpen: () => void;
  showBeat?: boolean;
}) {
  return (
    <button type="button" className={styles.take} onClick={onOpen} title={take.screen.name}>
      <Board screen={take.screen} custom={custom} scale={scale} />
      <span className={styles.takeCaption} style={{ width: Math.max(120, take.screen.width * scale) }}>
        <span className={styles.takeSystem}>
          <span className={styles.dot} style={{ background: swatch }} />
          {showBeat ? take.beat || 'Unfiled' : take.system}
        </span>
        <span className={styles.takeTitle}>{take.title}</span>
      </span>
    </button>
  );
}

function Stepper({ label, onStep, what }: { label: string; onStep: (d: number) => void; what: string }) {
  return (
    <div className={styles.stepper}>
      <button type="button" className={styles.iconButton} onClick={() => onStep(-1)} aria-label={`Previous ${what}`} title={`Previous ${what} (←)`}>
        <ChevronLeft size={16} />
      </button>
      <span className={styles.stepLabel}>{label}</span>
      <button type="button" className={styles.iconButton} onClick={() => onStep(1)} aria-label={`Next ${what}`} title={`Next ${what} (→)`}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

/* ---------------------------------------------------------------- system -- */

function SystemView({
  system,
  position,
  beats,
  custom,
  onStep,
  onInspect,
}: {
  system: System;
  position: string;
  beats: string[];
  custom: CustomShape[];
  onStep: (d: number) => void;
  onInspect: (t: Take) => void;
}) {
  const { kit } = system;
  const ordered = [...system.takes].sort((a, b) => {
    const ia = beats.indexOf(a.beat);
    const ib = beats.indexOf(b.beat);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
  });
  const fontOf = (id: string) => FONTS.find((f) => f.id === id);
  return (
    <section className={styles.system}>
      <header className={styles.stageHead}>
        <div>
          <h2 className={styles.stageTitle}>{system.name}</h2>
          <p className={styles.stageSub}>
            {system.blurb} <span className={styles.sourceNote}>{SOURCE_NOTE[system.source]}.</span>
          </p>
        </div>
        <Stepper label={position} onStep={onStep} what="system" />
      </header>

      {/* The kit: what this system is made of, read off its screens */}
      <div className={styles.kit}>
        <div className={styles.kitBlock} data-wide>
          <h4 className={styles.kitTitle}>Papers, by how much they cover</h4>
          <div className={styles.paperStrip}>
            {kit.papers.map((p) => (
              <CopyChip key={p.hex} hex={p.hex} className={styles.paper} style={{ flexGrow: Math.max(p.share, 0.03), background: p.hex }} />
            ))}
          </div>
        </div>
        <div className={styles.kitBlock}>
          <h4 className={styles.kitTitle}>Inks</h4>
          <div className={styles.inkRow}>
            {kit.inks.length ? (
              kit.inks.map((hex) => <CopyChip key={hex} hex={hex} className={styles.ink} style={{ background: hex }} />)
            ) : (
              <span className={styles.none}>Cut only</span>
            )}
          </div>
        </div>
        <div className={styles.kitBlock}>
          <h4 className={styles.kitTitle}>Type</h4>
          <div className={styles.fontRow}>
            {kit.fonts.map((id) => (
              <span key={id} className={styles.font} title={fontOf(id)?.label ?? id}>
                <span style={{ fontFamily: fontOf(id)?.css }}>Ag</span>
                <span className={styles.fontName}>{fontOf(id)?.label ?? id}</span>
              </span>
            ))}
          </div>
        </div>
        <div className={styles.kitBlock}>
          <h4 className={styles.kitTitle}>Stock</h4>
          <p className={styles.kitText}>
            {kit.textures.join(', ')}
            <br />
            {kit.edges.map((e) => `${e} edges`).join(', ')}
          </p>
        </div>
        <div className={styles.kitBlock} data-wide>
          <h4 className={styles.kitTitle}>Shapes it cuts</h4>
          <div className={styles.shapeRow}>
            {kit.shapes.map((id) => {
              const s = findShape(id, custom);
              return (
                <svg key={id} className={styles.shape} viewBox={`${s.ox ?? 0} ${s.oy ?? 0} ${s.vw} ${s.vh}`} aria-label={s.label}>
                  <title>{s.label}</title>
                  <path d={s.d} fillRule={s.evenodd ? 'evenodd' : 'nonzero'} />
                </svg>
              );
            })}
          </div>
        </div>
      </div>

      <div className={styles.grid}>
        {ordered.map((t) => (
          <TakeCard key={t.key} take={t} custom={custom} scale={0.125} swatch={system.swatch} onOpen={() => onInspect(t)} showBeat />
        ))}
      </div>
    </section>
  );
}

/** A color that copies its hex when clicked. */
function CopyChip({ hex, className, style }: { hex: string; className: string; style: React.CSSProperties }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      style={style}
      data-copied={copied || undefined}
      title={`${hex}, click to copy`}
      onClick={() => {
        navigator.clipboard?.writeText(hex).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1000);
      }}
    >
      <span className={styles.hex}>{copied ? 'Copied' : hex}</span>
    </button>
  );
}

/* --------------------------------------------------------------- inspect -- */

/** The board everything is pasted on: the bottom sheet, covering the whole screen. */
const isGround = (s: Sheet, sc: Screen) => s === sc.sheets[0] && s.w >= sc.width * 0.95 && s.h >= sc.height * 0.95;

function Inspect({
  take,
  swatch,
  custom,
  position,
  picked,
  hover,
  onHover,
  onTogglePick,
  onSetPicked,
  onClip,
  onAdopt,
  onOpen,
  onBack,
  onStep,
  flash,
}: {
  take: Take;
  swatch?: string;
  custom: CustomShape[];
  position: [number, number];
  picked: string[];
  hover: string | null;
  onHover: (id: string | null) => void;
  onTogglePick: (id: string) => void;
  onSetPicked: (ids: string[]) => void;
  onClip: (sheets: Sheet[]) => void;
  onAdopt: () => void;
  onOpen?: () => void;
  onBack: () => void;
  onStep: (d: number) => void;
  flash: string | null;
}) {
  const sc = take.screen;
  const { ref, scale } = useFit([sc.width], sc.height, 0, 0);
  const top = [...sc.sheets].reverse().filter((s) => !s.hidden);
  const pickedSheets = sc.sheets.filter((s) => picked.includes(s.id));
  return (
    <section className={styles.inspect}>
      <header className={styles.stageHead}>
        <div className={styles.inspectHead}>
          <button type="button" className={styles.textButton} onClick={onBack}>
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h2 className={styles.stageTitle}>
              <span className={styles.dot} data-large style={{ background: swatch }} />
              {take.title || take.beat}
            </h2>
            <p className={styles.stageSub}>
              {take.beat || 'Unfiled'}, {take.system}. Click pieces to pick them, then clip them together.
            </p>
          </div>
        </div>
        <Stepper label={`${position[0]} of ${position[1]}`} onStep={onStep} what="take" />
      </header>

      <div className={styles.inspectBody}>
        <div ref={ref} className={styles.inspectCanvas}>
          <Board screen={sc} custom={custom} scale={scale} lazy={false}>
            {/* Hit targets over each piece, top piece first in the stack */}
            {sc.sheets.map((s) =>
              s.hidden ? null : (
                <div
                  key={s.id}
                  className={styles.hit}
                  data-hover={hover === s.id || undefined}
                  data-picked={picked.includes(s.id) || undefined}
                  style={{
                    width: s.w,
                    height: s.h,
                    transform: `translate(${s.x - s.w / 2}px, ${s.y - s.h / 2}px) rotate(${s.rotation}deg)`,
                    ['--k' as string]: scale,
                  }}
                  onPointerEnter={() => onHover(s.id)}
                  onPointerLeave={() => onHover(null)}
                  onClick={() => onTogglePick(s.id)}
                />
              ),
            )}
          </Board>
        </div>

        <div className={styles.pieceCol}>
          <div className={styles.pieceHead}>
            <span>
              {sc.sheets.length} pieces
              {picked.length ? `, ${picked.length} picked` : ''}
            </span>
            {picked.length > 0 ? (
              <button type="button" className={styles.linkButton} onClick={() => onSetPicked([])}>
                Clear
              </button>
            ) : (
              <button type="button" className={styles.linkButton} onClick={() => onSetPicked(top.filter((s) => !isGround(s, sc)).map((s) => s.id))}>
                Pick all but the ground
              </button>
            )}
          </div>
          <ul className={styles.pieceList}>
            {top.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={styles.piece}
                  data-hover={hover === s.id || undefined}
                  data-picked={picked.includes(s.id) || undefined}
                  aria-pressed={picked.includes(s.id)}
                  onPointerEnter={() => onHover(s.id)}
                  onPointerLeave={() => onHover(null)}
                  onClick={() => onTogglePick(s.id)}
                >
                  <Pieces sheets={[s]} custom={custom} box={40} />
                  <span className={styles.pieceName}>{s.name}</span>
                  <span className={styles.pieceMeta}>{s.marks.length ? `${s.marks.length} marks` : s.texture}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className={styles.pieceActions}>
            <button type="button" className={styles.primary} disabled={!picked.length} onClick={() => onClip(pickedSheets)}>
              <Scissors size={14} />
              {picked.length > 1 ? `Clip ${picked.length} pieces together` : 'Clip piece'}
            </button>
            <div className={styles.secondaryRow}>
              <button type="button" className={styles.textButton} onClick={onAdopt} title="Copy this whole take into your own screens">
                <CopyPlus size={13} /> Copy to Mine
              </button>
              {onOpen && (
                <button type="button" className={styles.textButton} onClick={onOpen}>
                  <PenLine size={13} /> Edit
                </button>
              )}
            </div>
            {flash && <span className={styles.flash}>{flash}</span>}
          </div>
        </div>
      </div>
    </section>
  );
}
