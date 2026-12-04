'use client';

import { useState } from 'react';
import { Reorder, useDragControls } from 'motion/react';
import { ChevronRight, Copy, Eye, EyeOff, GripVertical, Lock, LockOpen, Plus, Trash2, Type } from 'lucide-react';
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
  onReorderScreens: (ids: string[]) => void;
  onSelect: (sel: NonNullable<Selection>, mode: SelectMode) => void;
  onReorderSheets: (topFirst: string[]) => void;
  onReorderMarks: (sheet: string, topFirst: string[]) => void;
  onSheet: (id: string, patch: Partial<Sheet>) => void;
  onMark: (sheet: string, mark: string, patch: Partial<Mark>) => void;
};

function Name({ value, onRename }: { value: string; onRename: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <span className={styles.layerName}>
        <input
          autoFocus
          defaultValue={value}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            if (e.target.value.trim()) onRename(e.target.value.trim());
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setEditing(false);
            e.stopPropagation();
          }}
        />
      </span>
    );
  return (
    <span className={styles.layerName} onDoubleClick={() => setEditing(true)}>
      {value}
    </span>
  );
}

function ScreenRow({ screen: s, props }: { screen: Screen; props: Props }) {
  const controls = useDragControls();
  return (
    <Reorder.Item value={s.id} dragListener={false} dragControls={controls} className={styles.layerItem} transition={ROW_SPRING}>
      <div className={styles.screenRow} data-active={s.id === props.active} onClick={() => props.onScreen(s.id)}>
        <span className={styles.grip} onPointerDown={(e) => controls.start(e)} onClick={(e) => e.stopPropagation()}>
          <GripVertical />
        </span>
        <span className={styles.screenSwatch} style={{ background: s.sheets.at(-1)?.color ?? s.background }} />
        <span className={styles.layerName}>{s.name}</span>
        <button
          type="button"
          className={styles.rowAction}
          aria-label="Duplicate screen"
          onClick={(e) => {
            e.stopPropagation();
            props.onDuplicateScreen(s.id);
          }}
        >
          <Copy />
        </button>
        {props.screens.length > 1 && (
          <button
            type="button"
            className={styles.rowAction}
            aria-label="Delete screen"
            onClick={(e) => {
              e.stopPropagation();
              props.onDeleteScreen(s.id);
            }}
          >
            <Trash2 />
          </button>
        )}
      </div>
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
