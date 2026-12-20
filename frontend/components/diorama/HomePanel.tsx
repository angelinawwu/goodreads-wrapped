'use client';

import { FONTS } from '../cutout/fonts';
import { SLOT_STATES, slotOf } from './home';
import { showSlotState, useSlotView } from './HomeStage';
import { INK_SWATCHES, type HomeSlot } from './model';
import { Choice } from './MakeFields';
import { NumberField, Section, Swatches } from './Inspector';
import { Slider, Toggle } from './cut/CutTable';
import { useStudio } from './store';
import s from './diorama.module.css';
import h from './home.module.css';

/**
 * The import slot's inspector: which state the stage shows, where it sits,
 * how it looks, and every word it says in each state.
 */

const edit = (fn: (x: HomeSlot) => HomeSlot, tag?: string) =>
  useStudio.getState().edit((p) => (p.home ? { ...p, home: { ...p.home, slot: fn(slotOf(p)) } } : p), tag);
const set = (patch: Partial<HomeSlot>, tag?: string) => edit((x) => ({ ...x, ...patch }), tag);
const setCopy = (k: keyof HomeSlot['copy'], v: string) => edit((x) => ({ ...x, copy: { ...x.copy, [k]: v } }), `slot-copy-${k}`);

const COPY: Record<string, { k: keyof HomeSlot['copy']; label: string; area?: boolean }[]> = {
  start: [
    { k: 'title', label: 'Heading' },
    { k: 'sub', label: 'Under it' },
    { k: 'go', label: 'Button: off to Goodreads' },
    { k: 'quiet', label: 'Second button: already has the file' },
  ],
  exporting: [
    { k: 'steps', label: 'Steps, one a line', area: true },
    { k: 'choose', label: 'Button: choose the file' },
    { k: 'reopen', label: 'Second button: Goodreads again' },
  ],
  drop: [{ k: 'drop', label: 'While a file is over the page' }],
  reading: [
    { k: 'reading', label: 'Heading' },
    { k: 'readingSub', label: 'Under it' },
  ],
};

function FontSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className={s.fieldRow}>
      <span>{label}</span>
      <select className={s.select} value={value} onChange={(e) => onChange(e.target.value)}>
        {FONTS.map((f) => (
          <option key={f.id} value={f.id}>
            {f.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SlotPanel() {
  const project = useStudio((x) => x.project);
  const state = useSlotView((x) => x.state);
  const slot = slotOf(project);
  const font = FONTS.find((f) => f.id === slot.font) ?? FONTS[0];
  const fromIndex = slot.from ? project.screens.findIndex((x) => x.id === slot.from) : -1;

  return (
    <>
      <Section title="Import slot">
        <p className={s.hint}>
          Where the home page puts the real buttons: off to Goodreads&rsquo; export page, then choosing or dropping the file. Drag it on the stage; its corners
          resize it and its knob turns it.
        </p>
        <Choice label="Showing" value={state} options={SLOT_STATES.map((x) => [x.id, x.label])} onChange={showSlotState} />
        <p className={s.hint}>{SLOT_STATES.find((x) => x.id === state)?.hint}. In Present its buttons step through these.</p>
        <label className={s.fieldRow}>
          <span>Shows from</span>
          <select className={s.select} value={fromIndex >= 0 ? slot.from : ''} onChange={(e) => set({ from: e.target.value || undefined })}>
            <option value="">The last screen</option>
            {project.screens.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Words">
        {COPY[state].map(({ k, label, area }) => (
          <label key={k} className={h.copyField}>
            <span className={s.label}>{label}</span>
            {area ? (
              <textarea className={s.textArea} rows={4} value={slot.copy[k]} onChange={(e) => setCopy(k, e.target.value)} />
            ) : (
              <input className={`${s.fieldInput} ${h.copyInput}`} value={slot.copy[k]} onChange={(e) => setCopy(k, e.target.value)} placeholder={k === 'quiet' || k === 'reopen' || k === 'sub' ? 'Leave empty for none' : undefined} />
            )}
          </label>
        ))}
      </Section>

      <Section title="Place">
        <NumberField label="X" value={Math.round(slot.x * 100)} suffix="%" onChange={(v, tag) => set({ x: v / 100 }, tag ?? 'slot-x')} />
        <NumberField label="Y" value={Math.round(slot.y * 100)} suffix="%" onChange={(v, tag) => set({ y: v / 100 }, tag ?? 'slot-y')} />
        <NumberField label="Width" value={Math.round(slot.w * project.frame.w)} min={60} suffix="px" onChange={(v, tag) => set({ w: v / project.frame.w }, tag ?? 'slot-w')} />
        <NumberField label="Height" value={Math.round(slot.h * project.frame.h)} min={40} suffix="px" onChange={(v, tag) => set({ h: v / project.frame.h }, tag ?? 'slot-h')} />
        <NumberField label="Turn" value={slot.rotation} step={0.5} digits={1} suffix="°" onChange={(v, tag) => set({ rotation: v }, tag ?? 'slot-rot')} />
        <button className={s.btn} onClick={() => set({ x: 0.5 })} title="Centre it across the frame">
          Centre across
        </button>
      </Section>

      <Section title="Card">
        <Toggle label="A card behind the words" value={!!slot.paper} onChange={(on) => set({ paper: on ? '#f4ecdc' : '' })} />
        {slot.paper && (
          <>
            <Swatches value={slot.paper} onChange={(c) => set({ paper: c }, 'slot-paper')} />
            <Slider label="Corners" value={slot.radius} min={0} max={40} unit="px" onChange={(v) => set({ radius: v }, 'slot-radius')} />
            <Slider label="Shadow" value={Math.round(slot.shadow * 100)} min={0} max={100} unit="%" onChange={(v) => set({ shadow: v / 100 }, 'slot-shadow')} />
          </>
        )}
        <Slider label="Inner space" value={slot.pad} min={0} max={48} unit="px" onChange={(v) => set({ pad: v }, 'slot-pad')} />
        <Choice
          label="Align"
          value={slot.align}
          options={[
            ['center', 'Centre'],
            ['left', 'Left'],
          ]}
          onChange={(v) => set({ align: v })}
        />
      </Section>

      <Section title="Type">
        <span className={s.label}>Ink</span>
        <Swatches value={slot.ink} palette={INK_SWATCHES} onChange={(c) => set({ ink: c }, 'slot-ink')} />
        <FontSelect
          label="Heading"
          value={slot.font}
          onChange={(id) => {
            const f = FONTS.find((x) => x.id === id)!;
            set({ font: f.id, weight: (f.weights as readonly number[]).includes(slot.weight) ? slot.weight : f.weights[f.weights.length > 3 ? 3 : 0] });
          }}
        />
        <label className={s.fieldRow}>
          <span>Weight</span>
          <select className={s.select} value={slot.weight} onChange={(e) => set({ weight: Number(e.target.value) })} disabled={font.weights.length < 2}>
            {font.weights.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <Slider label="Heading size" value={slot.size} min={12} max={64} unit="px" onChange={(v) => set({ size: v }, 'slot-size')} />
        <Toggle label="Italic heading" value={slot.italic} onChange={(v) => set({ italic: v })} />
        <FontSelect label="Body" value={slot.bodyFont} onChange={(id) => set({ bodyFont: id })} />
        <Slider label="Body size" value={slot.bodySize} min={10} max={28} unit="px" onChange={(v) => set({ bodySize: v }, 'slot-body-size')} />
      </Section>

      <Section title="Buttons">
        <span className={s.label}>Fill</span>
        <Swatches value={slot.button} palette={INK_SWATCHES} onChange={(c) => set({ button: c }, 'slot-button')} />
        <span className={s.label}>Words on it</span>
        <Swatches value={slot.buttonInk} onChange={(c) => set({ buttonInk: c }, 'slot-button-ink')} />
      </Section>
    </>
  );
}

/** On the home page's book, with nothing picked: a way to the slot */
export function HomeBookNote() {
  return (
    <Section title="Home page">
      <p className={s.hint}>
        This book is the home page. Design its scene as you would any screen; the import slot sits over it where the page&rsquo;s buttons go.
      </p>
      <button className={s.btn} onClick={() => useStudio.getState().select({ kind: 'slot' })}>
        Edit the import slot
      </button>
    </Section>
  );
}
