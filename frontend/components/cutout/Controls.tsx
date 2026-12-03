'use client';

import { useRef, useState, type ReactNode } from 'react';
import { SWATCHES, TEXT_STYLES, type TextStyleId } from './model';
import { fontCss } from './fonts';
import { TEXTURES, textureUrl, type TextureId } from './textures';
import type { ShapeDef } from './shapes';
import styles from './cutout.module.css';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snap = (v: number, step: number) => Math.round(v / step) * step;
const decimals = (step: number) => (step >= 1 ? 0 : Math.ceil(-Math.log10(step)));

/** A scrub bar: press anywhere to set, drag to track 1:1, arrows to nudge. */
export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const t = (clamp(value, min, max) - min) / (max - min);

  const fromPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onChange(snap(clamp(min + ((e.clientX - r.left) / r.width) * (max - min), min, max), step));
  };

  return (
    <div
      className={styles.slider}
      data-dragging={dragging}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        fromPointer(e);
      }}
      onPointerMove={(e) => dragging && fromPointer(e)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onKeyDown={(e) => {
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(clamp(snap(value + dir * step * (e.shiftKey ? 10 : 1), step), min, max));
      }}
    >
      <div className={styles.sliderFill} style={{ transform: `scaleX(${t})` }} />
      <span>{label}</span>
      <span className={`${styles.sliderValue} ${styles.mono}`}>{format ? format(value) : value.toFixed(decimals(step))}</span>
    </div>
  );
}

/** A compact numeric input whose label can be dragged to scrub the value. */
export function NumberField({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useRef<{ x: number; v: number } | null>(null);
  const shown = draft ?? String(Math.round(value * 100) / 100);

  const commit = () => {
    if (draft === null) return;
    const n = parseFloat(draft);
    if (Number.isFinite(n)) onChange(n);
    setDraft(null);
  };

  return (
    <label className={styles.numField}>
      <span
        style={{ pointerEvents: 'all' }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          scrub.current = { x: e.clientX, v: value };
        }}
        onPointerMove={(e) => {
          if (!scrub.current) return;
          const dx = e.clientX - scrub.current.x;
          onChange(snap(scrub.current.v + dx * step * (e.shiftKey ? 10 : 1), step));
        }}
        onPointerUp={() => (scrub.current = null)}
      >
        {label}
      </span>
      <input
        className={`${styles.input} ${styles.mono}`}
        value={shown}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            setDraft(null);
            onChange(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
          }
        }}
      />
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={styles.segmented} role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} data-on={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function HexInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className={`${styles.input} ${styles.mono}`}
      value={draft ?? value}
      spellCheck={false}
      onChange={(e) => {
        setDraft(e.target.value);
        const hex = e.target.value.trim().replace(/^#?/, '#');
        if (/^#[0-9a-f]{6}$/i.test(hex)) onChange(hex.toLowerCase());
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

export function ColorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className={styles.colorField}>
      <div className={styles.colorWell} style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Custom color" />
      </div>
      <HexInput value={value} onChange={onChange} />
    </div>
  );
}

/** The mood-board bank, grouped, plus a free picker underneath. */
export function PaperColor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className={styles.stack}>
      <div>
        {SWATCHES.map((group) => (
          <div key={group.label} className={styles.swatchGroup}>
            <span>{group.label}</span>
            <div className={styles.swatches}>
              {group.colors.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={styles.swatch}
                  style={{ background: c.hex }}
                  title={c.name}
                  aria-label={c.name}
                  data-on={c.hex === value.toLowerCase()}
                  onClick={() => onChange(c.hex)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <ColorField value={value} onChange={onChange} />
    </div>
  );
}

export function InkColor({ value, inks, onChange }: { value: string; inks: string[]; onChange: (v: string) => void }) {
  return (
    <div className={styles.stack}>
      <div className={styles.swatches}>
        {inks.map((hex) => (
          <button key={hex} type="button" className={styles.swatch} style={{ background: hex }} aria-label={hex} data-on={hex === value.toLowerCase()} onClick={() => onChange(hex)} />
        ))}
      </div>
      <ColorField value={value} onChange={onChange} />
    </div>
  );
}

export function TexturePicker({ value, color, onChange }: { value: TextureId; color: string; onChange: (v: TextureId) => void }) {
  // Textures are drawn on a canvas; the studio only renders client-side, but stay safe on the server
  const ready = typeof document !== 'undefined';
  return (
    <div className={styles.textureGrid}>
      {TEXTURES.map((t) => (
        <button key={t.id} type="button" className={styles.texture} data-on={t.id === value} title={t.hint} onClick={() => onChange(t.id)}>
          <div
            className={styles.textureChip}
            style={{ backgroundColor: color, backgroundImage: ready && t.id !== 'smooth' ? `url(${textureUrl(t.id)})` : undefined }}
          />
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function ShapeIcon({ shape }: { shape: ShapeDef }) {
  return (
    <svg viewBox={`${shape.ox ?? 0} ${shape.oy ?? 0} ${shape.vw} ${shape.vh}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      {shape.tones?.map((t, i) => <path key={i} d={t.d} fill="currentColor" fillOpacity={t.opacity} fillRule={shape.evenodd ? 'evenodd' : undefined} />)}
      <path d={shape.d} fill="currentColor" fillRule={shape.evenodd ? 'evenodd' : undefined} />
    </svg>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <span>{title}</span>
        {action}
      </div>
      {children}
    </section>
  );
}

const MODE_NAME = { cut: 'cut', deboss: 'press', print: 'ink' } as const;

/** The house text styles, each previewed in its own face. */
export function TextStyleList({ value, onPick }: { value?: TextStyleId | null; onPick: (id: TextStyleId) => void }) {
  return (
    <div className={styles.styleList}>
      {(Object.keys(TEXT_STYLES) as TextStyleId[]).map((id) => {
        const { label, sample, style } = TEXT_STYLES[id];
        return (
          <button key={id} type="button" className={styles.styleRow} data-on={id === value} onClick={() => onPick(id)}>
            <span
              className={styles.stylePreview}
              style={{
                fontFamily: fontCss(style.font),
                fontWeight: style.weight,
                fontStyle: style.italic ? 'italic' : 'normal',
                letterSpacing: `${style.tracking}em`,
                fontSize: id === 'number' ? 30 : style.size > 44 ? 17 : 12,
              }}
            >
              {sample.split('\n')[0]}
            </span>
            <span className={styles.styleMeta}>
              {label} · {Math.round(style.size)} · {MODE_NAME[style.mode]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
