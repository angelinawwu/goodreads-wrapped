'use client';

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { track } from '@vercel/analytics';
import { fontCss } from '../cutout/fonts';
import type { HomeSlot, SlotState } from './model';
import SaveGuide from './SaveGuide';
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
  /** Where Go and Reopen lead: given, they're links that open it in a new tab (the page); without it, plain buttons (the studio) */
  goHref?: string;
  /**
   * A link to copy and paste into the browser (on a phone): given, the start shows the export steps
   * with it under the first one, and the file button, in place of the button that opens Goodreads
   */
  paste?: { url: string; label: string };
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

export default function ImportSlot({ slot, state, frame, zoom, note, selected, editing, onBoxDown, onGo, onQuiet, onChoose, onReopen, goHref, paste }: Props) {
  const w = slot.w * frame.w;
  const hgt = slot.h * frame.h;
  const box = {
    left: slot.x * frame.w * zoom,
    top: slot.y * frame.h * zoom,
    width: w,
    // At least as designed, and taller rather than letting longer copy spill off the paper
    minHeight: hgt,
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
  // A phone's walk-through of saving the export to Files
  const [guide, setGuide] = useState(false);
  const howTo = paste && (
    <button
      type="button"
      className={h.howTo}
      tabIndex={editing ? -1 : undefined}
      onClick={() => {
        setGuide(true);
        track('Opened save guide');
      }}
    >
      Show me how to save it
    </button>
  );
  const steps = c.steps.split('\n').map((x) => x.trim()).filter(Boolean);
  const actions = slot.align === 'center' ? h.actions : `${h.actions} ${h.actionsLeft}`;
  // A real link, not window.open: a plain new tab on desktop, and on a phone the system can hand it to
  // the Goodreads app before any tab is made, rather than leaving a blank one behind
  const goLink = (className: string, onClick: (() => void) | undefined, label: string) =>
    goHref ? (
      <a href={goHref} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick} tabIndex={editing ? -1 : undefined}>
        {label}
      </a>
    ) : (
      <button type="button" className={className} onClick={onClick} tabIndex={editing ? -1 : undefined}>
        {label}
      </button>
    );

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
            {howTo}
            <div className={actions}>
              <button type="button" className={h.go} onClick={onChoose} tabIndex={editing ? -1 : undefined}>
                {c.choose}
              </button>
              {c.reopen && goLink(h.quiet, onReopen, c.reopen)}
            </div>
          </div>
        ) : paste ? (
          <div>
            <p className={h.big} style={title}>
              {c.title}
            </p>
            {note && (
              <p role="alert" className={h.small}>
                {note}
              </p>
            )}
            <ol className={`${h.steps} ${h.startSteps}`}>
              {steps.map((x, i) => (
                <li key={i}>
                  {x}
                  {i === 0 && <PasteLink {...paste} editing={editing} />}
                  {i === steps.length - 1 && howTo}
                </li>
              ))}
            </ol>
            <div className={actions}>
              <button type="button" className={h.go} onClick={onChoose} tabIndex={editing ? -1 : undefined}>
                {c.choose}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <p className={h.big} style={title}>
              {c.title}
            </p>
            {(note || c.sub) && <p className={h.small}>{note ?? c.sub}</p>}
            <div className={actions}>
              {goLink(h.go, onGo, c.go)}
              {c.quiet && (
                <button type="button" className={h.quiet} onClick={onQuiet} tabIndex={editing ? -1 : undefined}>
                  {c.quiet}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {paste && !editing && <SaveGuide open={guide} onClose={() => setGuide(false)} />}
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

/**
 * A link to paste into the browser's address bar, which no app can take: a tap copies it. Goodreads'
 * app claims its links, but has no export.
 */
function PasteLink({ url, label, editing }: { url: string; label: string; editing?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // No clipboard API (or it was refused): the old way, through a selected field
      const field = document.createElement('textarea');
      field.value = url;
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(field);
      field.select();
      const ok = document.execCommand('copy');
      field.remove();
      if (!ok) return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
    track('Copied Goodreads link');
  };

  return (
    <div className={h.paste}>
      <button type="button" className={h.pasteChip} onClick={copy} tabIndex={editing ? -1 : undefined} aria-label={`Copy ${label}`}>
        <span className={h.pasteUrl}>{label}</span>
        <span className={h.pasteAction} aria-live="polite">
          {copied ? 'Copied' : 'Copy'}
        </span>
      </button>
    </div>
  );
}
