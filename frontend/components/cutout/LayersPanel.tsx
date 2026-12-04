'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Reorder, useDragControls } from 'motion/react';
import { ArrowDown, ArrowUp, ChevronRight, Copy, Ellipsis, Eye, EyeOff, GripVertical, Lock, LockOpen, Pencil, Plus, Trash2, Type } from 'lucide-react';
import type { CustomShape, Mark, Screen, Selection, Sheet } from './model';
import { findShape } from './shapes';
import { ShapeIcon } from './Controls';
import styles from './cutout.module.css';

/** ⇧ picks every row between the last one clicked and this one; ⌘ adds or removes just this row. */
const modeOf = (e: React.PointerEvent): SelectMode => (e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'replace');

export type SelectMode = 'replace' | 'toggle' | 'range';

const MODE_TAG = { cut: 'cut', deboss: 'press', print: 'ink' } as const;

/** A spring that settles quickly with no overshoot: rows are tools, not toys. */
const ROW_SPRING = { type: 'spring', duration: 0.28, bounce: 0 } as const;

type Props = {
  screens: Screen[];
  active: string;
  /** Everything selected; the last is the one being edited. */
  picks: NonNullable<Selection>[];
  customShapes: CustomShape[];
  onScreen: (id: string) => void;
  onAddScreen: () => void;
  onDuplicateScreen: (id: string) => void;
  onDeleteScreen: (id: string) => void;
  onRenameScreen: (id: string, name: string) => void;
  onReorderScreens: (ids: string[]) => void;
  onSelect: (sel: NonNullable<Selection>, mode: SelectMode) => void;
  onReorderSheets: (topFirst: string[]) => void;
  onReorderMarks: (sheet: string, topFirst: string[]) => void;
  onSheet: (id: string, patch: Partial<Sheet>) => void;
  onMark: (sheet: string, mark: string, patch: Partial<Mark>) => void;
};

function Name({
  value,
  onRename,
  editing: controlled,
  onEditing,
}: {
  value: string;
  onRename: (v: string) => void;
  /** Pass both to start editing from outside, as the screen menu's Rename does. */
  editing?: boolean;
  onEditing?: (v: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const editing = controlled ?? own;
  const setEditing = onEditing ?? setOwn;
  if (editing)
    return (
      <span className={styles.layerName}>
        <input
          autoFocus
          defaultValue={value}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== value) onRename(v);
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = value;
              e.currentTarget.blur();
            }
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        />
      </span>
    );
  return (
    <span className={styles.layerName} onDoubleClick={() => setEditing(true)}>
      {value}
    </span>
  );
}

type MenuAt = { x: number; y: number; origin: string };

/** What can be done to one screen: opened from the row's ⋯ button or by right-clicking the row. */
function ScreenMenu({
  at,
  screen,
  props,
  trigger,
  onRename,
  onClose,
}: {
  at: MenuAt;
  screen: Screen;
  props: Props;
  /** The ⋯ button, which toggles the menu itself, so pressing it isn't a click away. */
  trigger: React.RefObject<HTMLButtonElement | null>;
  onRename: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const i = props.screens.findIndex((s) => s.id === screen.id);
  const ids = props.screens.map((s) => s.id);
  const move = (to: number) => {
    const next = ids.filter((id) => id !== screen.id);
    next.splice(to, 0, screen.id);
    props.onReorderScreens(next);
  };

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !trigger.current?.contains(t)) onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose, trigger]);

  const items: { label: string; icon: React.ReactNode; run: () => void; disabled?: boolean; danger?: boolean; gap?: boolean }[] = [
    { label: 'Rename', icon: <Pencil />, run: onRename },
    { label: 'Duplicate', icon: <Copy />, run: () => props.onDuplicateScreen(screen.id) },
    { label: 'Move up', icon: <ArrowUp />, run: () => move(i - 1), disabled: i === 0, gap: true },
    { label: 'Move down', icon: <ArrowDown />, run: () => move(i + 1), disabled: i === ids.length - 1 },
    { label: 'Delete', icon: <Trash2 />, run: () => props.onDeleteScreen(screen.id), disabled: ids.length < 2, danger: true, gap: true },
  ];

  // Inside the studio root so it picks up the chrome's colors; fixed so the panel's scroll can't clip it
  const host = typeof document !== 'undefined' ? document.querySelector(`.${styles.root}`) : null;
  if (!host) return null;
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={`${screen.name} actions`}
      className={styles.menu}
      style={{ left: at.x, top: at.y, transformOrigin: at.origin }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          onClose();
          return trigger.current?.focus();
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const all = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
          const at = all.indexOf(document.activeElement as HTMLButtonElement);
          all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
        }
      }}
    >
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          className={styles.menuItem}
          data-danger={it.danger}
          data-gap={it.gap}
          disabled={it.disabled}
          onClick={() => {
            onClose();
            it.run();
          }}
        >
          {it.icon}
          {it.label}
        </button>
      ))}
    </div>,
    host,
  );
}

function ScreenRow({ screen: s, props }: { screen: Screen; props: Props }) {
  const controls = useDragControls();
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [renaming, setRenaming] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setMenu(null), []);

  const openFromButton = () => {
    const r = more.current!.getBoundingClientRect();
    setMenu({ x: r.right - 168, y: r.bottom + 4, origin: 'top right' });
  };

  return (
    <Reorder.Item value={s.id} dragListener={false} dragControls={controls} className={styles.layerItem} transition={ROW_SPRING}>
      <div
        className={styles.screenRow}
        data-active={s.id === props.active}
        data-menu-open={!!menu}
        onClick={() => props.onScreen(s.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          props.onScreen(s.id);
          // Opens down and right from the pointer, flipped up if it would run off the bottom
          const up = e.clientY + 190 > window.innerHeight;
          setMenu({ x: e.clientX, y: up ? e.clientY - 186 : e.clientY, origin: up ? 'bottom left' : 'top left' });
        }}
      >
        <span className={styles.grip} onPointerDown={(e) => controls.start(e)} onClick={(e) => e.stopPropagation()}>
          <GripVertical />
        </span>
        <span className={styles.screenSwatch} style={{ background: s.sheets.at(-1)?.color ?? s.background }} />
        <Name value={s.name} onRename={(name) => props.onRenameScreen(s.id, name)} editing={renaming} onEditing={setRenaming} />
        <button
          ref={more}
          type="button"
          className={styles.rowAction}
          aria-label="Screen actions"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => {
            e.stopPropagation();
            if (menu) setMenu(null);
            else openFromButton();
          }}
        >
          <Ellipsis />
        </button>
      </div>
      {menu && (
        <ScreenMenu
          at={menu}
          screen={s}
          props={props}
          trigger={more}
          onClose={close}
          onRename={() => setRenaming(true)}
        />
      )}
    </Reorder.Item>
  );
}

function MarkRow({ sheet, mark, props }: { sheet: Sheet; mark: Mark; props: Props }) {
  const controls = useDragControls();
  const selected = props.picks.some((p) => p.sheet === sheet.id && p.mark === mark.id);
  return (
    <Reorder.Item value={mark.id} dragListener={false} dragControls={controls} className={styles.layerItem} transition={ROW_SPRING}>
      <div
        className={`${styles.layerRow} ${styles.markRow}`}
        data-selected={selected}
        data-dim={mark.hidden}
        onPointerDown={(e) => props.onSelect({ sheet: sheet.id, mark: mark.id }, modeOf(e))}
      >
        <span className={styles.grip} onPointerDown={(e) => controls.start(e)}>
          <GripVertical />
        </span>
        <span className={styles.markIcon}>{mark.type === 'text' ? <Type /> : <ShapeIcon shape={findShape(mark.shape, props.customShapes)} />}</span>
        <Name value={mark.name} onRename={(name) => props.onMark(sheet.id, mark.id, { name })} />
        <span className={styles.modeTag}>{MODE_TAG[mark.mode]}</span>
        <button
          type="button"
          className={styles.rowAction}
          data-on={mark.hidden}
          aria-label={mark.hidden ? 'Show' : 'Hide'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => props.onMark(sheet.id, mark.id, { hidden: !mark.hidden })}
        >
          {mark.hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </Reorder.Item>
  );
}

function SheetRow({ sheet, open, onToggle, props }: { sheet: Sheet; open: boolean; onToggle: () => void; props: Props }) {
  const controls = useDragControls();
  const selected = props.picks.some((p) => p.sheet === sheet.id && !p.mark);
  const marksTopFirst = [...sheet.marks].reverse();
  return (
    <Reorder.Item value={sheet.id} dragListener={false} dragControls={controls} className={styles.layerItem} transition={ROW_SPRING}>
      <div className={styles.layerRow} data-selected={selected} data-dim={sheet.hidden} onPointerDown={(e) => props.onSelect({ sheet: sheet.id }, modeOf(e))}>
        <span className={styles.grip} onPointerDown={(e) => controls.start(e)}>
          <GripVertical />
        </span>
        <button
          type="button"
          className={styles.twisty}
          data-open={open}
          aria-label={open ? 'Collapse' : 'Expand'}
          style={{ visibility: sheet.marks.length ? 'visible' : 'hidden' }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onToggle}
        >
          <ChevronRight />
        </button>
        <span className={styles.chip} style={{ background: sheet.color, opacity: 0.35 + sheet.opacity * 0.65 }} />
        <Name value={sheet.name} onRename={(name) => props.onSheet(sheet.id, { name })} />
        <button
          type="button"
          className={styles.rowAction}
          data-on={sheet.locked}
          aria-label={sheet.locked ? 'Unlock' : 'Lock'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => props.onSheet(sheet.id, { locked: !sheet.locked })}
        >
          {sheet.locked ? <Lock /> : <LockOpen />}
        </button>
        <button
          type="button"
          className={styles.rowAction}
          data-on={sheet.hidden}
          aria-label={sheet.hidden ? 'Show' : 'Hide'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => props.onSheet(sheet.id, { hidden: !sheet.hidden })}
        >
          {sheet.hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {open && sheet.marks.length > 0 && (
        <Reorder.Group axis="y" values={marksTopFirst.map((m) => m.id)} onReorder={(ids) => props.onReorderMarks(sheet.id, ids)} className={styles.layerList}>
          {marksTopFirst.map((m) => (
            <MarkRow key={m.id} sheet={sheet} mark={m} props={props} />
          ))}
        </Reorder.Group>
      )}
    </Reorder.Item>
  );
}

export function LayersPanel(props: Props) {
  const screen = props.screens.find((s) => s.id === props.active)!;
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const sheetsTopFirst = [...screen.sheets].reverse();
  // A selected cutout always shows, even inside a collapsed sheet
  const isOpen = (id: string) => !closed.has(id) || props.picks.some((p) => p.sheet === id);

  return (
    <aside className={styles.left}>
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <span>Screens</span>
          <button type="button" className={`${styles.tool} ${styles.iconOnly}`} style={{ height: 22, width: 22 }} onClick={props.onAddScreen} aria-label="New screen">
            <Plus />
          </button>
        </div>
        <Reorder.Group axis="y" values={props.screens.map((s) => s.id)} onReorder={props.onReorderScreens} className={`${styles.layerList} ${styles.screens}`}>
          {props.screens.map((s) => (
            <ScreenRow key={s.id} screen={s} props={props} />
          ))}
        </Reorder.Group>
      </section>

      <div className={styles.sectionHead} style={{ padding: '12px 12px 0', marginBottom: 0 }}>
        <span>Layers</span>
        <span className={styles.mono} style={{ color: 'var(--ui-faint)' }}>
          front ↓ back
        </span>
      </div>
      <div className={styles.layers}>
        <Reorder.Group axis="y" values={sheetsTopFirst.map((s) => s.id)} onReorder={props.onReorderSheets} className={styles.layerList}>
          {sheetsTopFirst.map((s) => (
            <SheetRow
              key={s.id}
              sheet={s}
              open={isOpen(s.id)}
              props={props}
              onToggle={() =>
                setClosed((c) => {
                  const next = new Set(c);
                  if (isOpen(s.id)) next.add(s.id);
                  else next.delete(s.id);
                  return next;
                })
              }
            />
          ))}
        </Reorder.Group>
      </div>
    </aside>
  );
}
