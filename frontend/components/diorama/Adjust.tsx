'use client';

import { useEffect } from 'react';
import { Eye, RotateCcw } from 'lucide-react';
import { ADJUSTMENTS, type Adjust, type AdjustId } from './model';
import { stage } from './Stage';
import { selectedLayerIds, useStudio } from './store';
import s from './diorama.module.css';

/** Starting points. Each replaces the current adjustments; tweak from there. */
const PRESETS: { id: string; label: string; values: Adjust }[] = [
  { id: 'print', label: 'Old print', values: { fade: 32, saturation: -28, warmth: 22, contrast: -8 } },
  { id: 'lamp', label: 'Lamplight', values: { warmth: 48, brightness: 6, shadows: 18, saturation: 8 } },
  { id: 'moon', label: 'Moonlit', values: { warmth: -50, brightness: -28, saturation: -35, contrast: 12, highlights: -10 } },
  { id: 'dusk', label: 'Dusk', values: { warmth: 28, tint: 30, brightness: -16, highlights: -14 } },
  { id: 'dream', label: 'Dreamy', values: { highlights: 32, fade: 24, saturation: -12, brightness: 10, contrast: -14 } },
  { id: 'vivid', label: 'Vivid', values: { saturation: 38, contrast: 18, shadows: 8 } },
  { id: 'sepia', label: 'Sepia', values: { saturation: -100, warmth: 42, fade: 14, contrast: 6 } },
  { id: 'ink', label: 'Ink', values: { saturation: -100, contrast: 26, fade: 6 } },
  { id: 'shade', label: 'In shadow', values: { brightness: -45, saturation: -15, warmth: -12, contrast: -10 } },
];

const tidy = (a: Adjust): Adjust | undefined => {
  const out: Adjust = {};
  for (const [k, v] of Object.entries(a)) if (v) out[k as AdjustId] = v;
  return Object.keys(out).length ? out : undefined;
};

/** Hold to see the picture without any adjustments. */
export function setCompare(on: boolean) {
  if (stage.world) stage.world.compare = on;
}

export default function AdjustPanel() {
  const mode = useStudio((st) => st.adjust) ?? 'layers';
  const project = useStudio((st) => st.project);
  const selection = useStudio((st) => st.selection);
  const st = useStudio.getState();
  const ids = selectedLayerIds(selection).filter((id) => project.layers.some((l) => l.id === id));
  const layers = project.layers.filter((l) => ids.includes(l.id));
  const book = mode === 'book';
  const values: Adjust = (book ? project.grade : layers[0]?.adjust) ?? {};
  const mixed = !book && layers.some((l) => JSON.stringify(l.adjust ?? {}) !== JSON.stringify(layers[0].adjust ?? {}));
  const active = book || layers.length > 0;

  useEffect(() => () => setCompare(false), []);

  const write = (fn: (a: Adjust) => Adjust, tag?: string) => {
    if (book) st.edit((p) => ({ ...p, grade: tidy(fn(p.grade ?? {})) }), tag);
    else if (ids.length) st.edit((p) => ({ ...p, layers: p.layers.map((l) => (ids.includes(l.id) ? { ...l, adjust: tidy(fn(l.adjust ?? {})) } : l)) }), tag);
  };
  const setOne = (k: AdjustId, v: number) => write((a) => ({ ...a, [k]: v }), `adjust-${mode}-${k}`);
  const touched = Object.values(values).some(Boolean);

  return (
    <>
      <div className={s.section}>
        <div className={s.adjustHead}>
          <h3 className={s.adjustTitle}>Adjust</h3>
          <button className={`${s.btn} ${s.btnPrimary}`} onClick={() => st.set('adjust', null)} title="Done (Esc)">
            Done
          </button>
        </div>
        <div className={s.seg} role="radiogroup" aria-label="What to adjust">
          <button className={s.segItem} data-on={!book} onClick={() => st.set('adjust', 'layers')}>
            {layers.length > 1 ? `${layers.length} layers` : layers.length ? 'This layer' : 'Layers'}
          </button>
          <button className={s.segItem} data-on={book} onClick={() => st.set('adjust', 'book')}>
            Whole book
          </button>
        </div>
        <p className={s.hint}>
          {book
            ? 'A grade over every screen, on top of each layer’s own adjustments.'
            : !layers.length
              ? 'Click layers on the screen to adjust them. ⇧-click to adjust several at once.'
              : mixed
                ? `These differ between the ${layers.length} layers; showing the first. A change applies to all of them.`
                : layers.length > 1
                  ? `Changes apply to all ${layers.length} layers.`
                  : layers[0].name}
        </p>
        <div className={s.row}>
          <button
            className={`${s.btn} ${s.btnWide}`}
            onPointerDown={() => setCompare(true)}
            onPointerUp={() => setCompare(false)}
            onPointerLeave={() => setCompare(false)}
            title="Hold to see it without adjustments (hold \)"
          >
            <Eye size={13} /> Hold to compare
          </button>
          <button className={s.iconBtn} disabled={!active || !touched} onClick={() => write(() => ({}))} title="Reset everything">
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      <fieldset className={s.adjustBody} disabled={!active}>
        <div className={s.section}>
          <h3 className={s.sectionTitle}>Looks</h3>
          <div className={s.presetGrid}>
            {PRESETS.map((p) => (
              <button key={p.id} className={s.btn} onClick={() => write(() => ({ ...p.values }))} data-on={JSON.stringify(tidy(values) ?? {}) === JSON.stringify(p.values)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {(['Light', 'Colour'] as const).map((group) => (
          <div key={group} className={s.section}>
            <h3 className={s.sectionTitle}>{group}</h3>
            {ADJUSTMENTS.filter((a) => a.group === group).map((a) => (
              <AdjustSlider key={a.id} label={a.label} min={a.min} max={a.max} value={values[a.id] ?? 0} unit={a.id === 'hue' ? '°' : ''} onChange={(v) => setOne(a.id, v)} />
            ))}
          </div>
        ))}
        <p className={`${s.hint} ${s.adjustFoot}`}>Double-click a slider’s name to reset it.</p>
      </fieldset>
    </>
  );
}

function AdjustSlider({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  const zero = ((0 - min) / (max - min)) * 100;
  const at = ((value - min) / (max - min)) * 100;
  return (
    <label className={s.adjustSlider} data-changed={value !== 0}>
      <span className={s.adjustLabel} onDoubleClick={(e) => {
          e.preventDefault();
          onChange(0);
        }} title="Double-click to reset">
        {label}
      </span>
      <span className={`${s.mono} ${s.adjustValue}`}>
        {value > 0 && min < 0 ? '+' : ''}
        {value}
        {unit}
      </span>
      <span className={s.adjustTrack}>
        <span className={s.adjustFill} style={{ left: `${Math.min(zero, at)}%`, width: `${Math.abs(at - zero)}%` }} />
        <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => onChange(0)} />
      </span>
    </label>
  );
}
