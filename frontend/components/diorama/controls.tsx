'use client';

import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import s from './diorama.module.css';

/**
 * A slider the whole row of: drag anywhere on it, the fill grows from its
 * origin (the middle, for −/+ sliders), and the label and value sit inside.
 * A native range input lies on top, so arrows, Home/End and screen readers
 * work as usual. Double-click puts it back to `reset`.
 *
 * The fill and handle only ever move by transform, and never animate: they
 * follow the pointer exactly.
 *
 * `curve` bends the track: the value is `min + (max − min) · t^curve` for a
 * position `t` along it, so a curve above 1 gives the small values more room
 * without losing the big ones.
 */
export function DialSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  origin = min,
  reset,
  signed = min < 0,
  curve = 1,
  onChange,
  title,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** Where the fill grows from */
  origin?: number;
  /** Double-click goes back to this; leave out to turn that off */
  reset?: number;
  /** Show a + on positive values */
  signed?: boolean;
  /** Above 1, small values get more of the track (see above) */
  curve?: number;
  onChange: (v: number) => void;
  title?: string;
}) {
  const id = useId();
  const pct = (v: number) => ((Math.min(max, Math.max(min, v)) - min) / (max - min || 1)) ** (1 / curve);
  const fromPct = (t: number) => {
    const v = min + (max - min) * t ** curve;
    return Math.min(max, Math.max(min, Math.round(v / step) * step));
  };
  const curved = curve !== 1;
  const o = pct(origin);
  const at = pct(value);
  const lo = Math.min(o, at);
  const digits = step < 1 ? Math.max(0, Math.ceil(-Math.log10(step))) : 0;
  const shown = Number(value.toFixed(digits));
  return (
    <div className={s.dial} data-changed={reset != null ? value !== reset : value !== origin} title={title}>
      <span className={s.dialFill} style={{ transform: `translateX(${lo * 100}%) scaleX(${Math.abs(at - o)})` }} aria-hidden />
      {o > 0 && o < 1 && <span className={s.dialOrigin} style={{ transform: `translateX(${o * 100}%)` }} aria-hidden />}
      <span className={s.dialHandleTrack} aria-hidden>
        {/* Stays out of the way of the label and value it would otherwise cut through */}
        <span className={s.dialHandle} data-under-text={at < 0.06 || at > 0.8} style={{ transform: `translateX(${at * 100}%)` }} />
      </span>
      <label className={s.dialLabel} htmlFor={id}>
        {label}
      </label>
      <span className={s.dialValue} aria-hidden>
        {signed && shown > 0 ? '+' : ''}
        {shown}
        {unit}
      </span>
      <input
        id={id}
        className={s.dialInput}
        type="range"
        min={curved ? 0 : min}
        max={curved ? 1 : max}
        step={curved ? 0.0001 : step}
        value={curved ? at : value}
        aria-valuetext={`${shown}${unit}`}
        onChange={(e) => {
          const x = Number(e.target.value);
          onChange(curved ? Number(fromPct(x).toFixed(digits)) : x);
        }}
        onDoubleClick={reset != null ? () => onChange(reset) : undefined}
      />
    </div>
  );
}

/**
 * A collapsible group, like DialKit's folders. Closed, it still says what's
 * inside (`summary`), so a closed folder never hides that something is set.
 */
export function Folder({
  title,
  summary,
  open,
  onToggle,
  actions,
  children,
  folderRef,
}: {
  title: string;
  summary?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Buttons in the header, shown while it's open */
  actions?: React.ReactNode;
  children: React.ReactNode;
  folderRef?: React.Ref<HTMLElement>;
}) {
  const body = useId();
  return (
    <section className={s.folder} data-open={open} ref={folderRef}>
      <div className={s.folderHead}>
        <button className={s.folderToggle} onClick={onToggle} aria-expanded={open} aria-controls={body}>
          <ChevronRight size={13} className={s.folderCaret} aria-hidden />
          <span className={s.folderTitle}>{title}</span>
          {!open && summary && <span className={s.folderSummary}>{summary}</span>}
        </button>
        {open && actions}
      </div>
      {open && (
        <div id={body} className={s.folderBody}>
          {children}
        </div>
      )}
    </section>
  );
}
