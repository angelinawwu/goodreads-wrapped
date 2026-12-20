'use client';

import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { fontCss } from '../cutout/fonts';
import type { HomeSlot, SlotState } from './model';
import h from './home.module.css';

/**
 * The home page's import slot, drawn the same in the studio and on the page:
 * a box in frame px, scaled to the frame on screen. On the page its buttons
 * do the work (open Goodreads' export page, choose the file); in the studio
 * they step through the states, so each can be seen and designed.
 */

export type SlotActions = {
  onGo?: () => void;
  onQuiet?: () => void;
  onChoose?: () => void;
  onReopen?: () => void;
};

type Props = SlotActions & {
  slot: HomeSlot;
  state: SlotState;
  /** The frame's size in frame px, and screen px per frame px */
  frame: { w: number; h: number };
  zoom: number;
  /** A line under the heading instead of `sub`, e.g. an error or how many books so far */
  note?: ReactNode;
  /** In the studio: picked, and what a press on its edge or body does */
  selected?: boolean;
  editing?: boolean;
  onBoxDown?: (e: ReactPointerEvent<HTMLElement>, part: 'move' | 'resize' | 'rotate') => void;
};

export default function ImportSlot({ slot, state, frame, zoom, note, selected, editing, onBoxDown, onGo, onQuiet, onChoose, onReopen }: Props) {
  const w = slot.w * frame.w;
  const hgt = slot.h * frame.h;
  const box = {
    left: slot.x * frame.w * zoom,
    top: slot.y * frame.h * zoom,
    width: w,
    height: hgt,
    transform: `translate(-50%, -50%) scale(${zoom}) rotate(${slot.rotation}deg)`,
    background: slot.paper || 'transparent',
    borderRadius: slot.radius,
    padding: slot.pad,
    color: slot.ink,
    textAlign: slot.align,
    alignItems: slot.align === 'center' ? 'center' : 'flex-start',
    boxShadow: slot.paper && slot.shadow ? `0 ${2 * slot.shadow}px 0 rgba(0,0,0,${0.22 * slot.shadow}), 0 ${10 * slot.shadow}px ${22 * slot.shadow}px rgba(0,0,0,${0.32 * slot.shadow})` : 'none',
    '--slot-body': fontCss(slot.bodyFont),
    '--slot-body-size': `${slot.bodySize}px`,
    '--slot-button': slot.button,
    '--slot-button-ink': slot.buttonInk,
    '--slot-ink': slot.ink,
    '--inv': 1 / (zoom || 1),
  } as CSSProperties;
  const title: CSSProperties = { fontFamily: fontCss(slot.font), fontSize: slot.size, fontWeight: slot.weight, fontStyle: slot.italic ? 'italic' : 'normal' };
  const c = slot.copy;
  const steps = c.steps.split('\n').map((x) => x.trim()).filter(Boolean);
  const actions = slot.align === 'center' ? h.actions : `${h.actions} ${h.actionsLeft}`;

  return (
    <div
      className={h.slot}
      style={box}
      data-editing={editing || undefined}
      data-selected={selected || undefined}
      onPointerDown={editing ? (e) => onBoxDown?.(e, 'move') : undefined}
    >
      <div key={state} className={h.state}>
        {state === 'drop' ? (
          <p className={h.big} style={title}>
            {c.drop}
          </p>
        ) : state === 'reading' ? (
          <div aria-live="polite">
            <p className={h.big} style={title}>
              {c.reading}
            </p>
            <p className={h.small}>{note ?? c.readingSub}</p>
          </div>
        ) : state === 'exporting' ? (
          <div>
            {note ? (
              <p role="alert" className={h.small}>
                {note}
              </p>
            ) : (
              <ol className={h.steps}>
                {steps.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ol>
            )}
            <div className={actions}>
              <button type="button" className={h.go} onClick={onChoose} tabIndex={editing ? -1 : undefined}>
                {c.choose}
              </button>
              {c.reopen && (
                <button type="button" className={h.quiet} onClick={onReopen} tabIndex={editing ? -1 : undefined}>
                  {c.reopen}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div>
            <p className={h.big} style={title}>
              {c.title}
            </p>
            {(note || c.sub) && <p className={h.small}>{note ?? c.sub}</p>}
            <div className={actions}>
              <button type="button" className={h.go} onClick={onGo} tabIndex={editing ? -1 : undefined}>
                {c.go}
              </button>
              {c.quiet && (
                <button type="button" className={h.quiet} onClick={onQuiet} tabIndex={editing ? -1 : undefined}>
                  {c.quiet}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {editing && <span className={h.tag}>Import slot</span>}
      {editing && selected && (
        <>
          <span className={h.handle} data-corner="nw" onPointerDown={(e) => (e.stopPropagation(), onBoxDown?.(e, 'resize'))} />
          <span className={h.handle} data-corner="ne" onPointerDown={(e) => (e.stopPropagation(), onBoxDown?.(e, 'resize'))} />
          <span className={h.handle} data-corner="sw" onPointerDown={(e) => (e.stopPropagation(), onBoxDown?.(e, 'resize'))} />
          <span className={h.handle} data-corner="se" onPointerDown={(e) => (e.stopPropagation(), onBoxDown?.(e, 'resize'))} />
          <span className={h.knob} onPointerDown={(e) => (e.stopPropagation(), onBoxDown?.(e, 'rotate'))} />
        </>
      )}
    </div>
  );
}
