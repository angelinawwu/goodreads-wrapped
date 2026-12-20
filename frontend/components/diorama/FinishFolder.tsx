'use client';

import { useRef, useState } from 'react';
import { Eye, RotateCcw } from 'lucide-react';
import { setCompare } from './Adjust';
import { DialSlider, Folder } from './controls';
import { FINISH_PRESETS, FINISH_SLIDERS, plainFinish, TONES, tidyFinish, toneSwatch, type ToneId } from './finish';
import type { Finish, Tone } from './model';
import { useStudio } from './store';
import s from './diorama.module.css';

/**
 * The book's finish in the inspector's Book panel: one grade over every screen
 * at once (see finish.ts). Three wheels for the tonal ranges (drag the dot:
 * round for hue, out from the middle for how much), a lightness for each, then
 * the light and white balance sliders, and how much of it all shows.
 */
export default function FinishFolder() {
  const finish = useStudio((st) => st.project.finish);
  const st = useStudio.getState();
  const [open, setOpen] = useState(false);
  const f: Finish = finish ?? {};
  const write = (fn: (f: Finish) => Finish, tag?: string) => st.edit((q) => ({ ...q, finish: tidyFinish(fn(q.finish ?? {})) }), tag);
  // The paper texture sits beside a preset, not in it
  const colour = { ...f, paper: undefined, paperAmount: undefined };
  const preset = FINISH_PRESETS.find((p) => JSON.stringify(tidyFinish(p.finish)) === JSON.stringify(tidyFinish(colour)));
  const touched = !plainFinish(f);

  const summary = touched ? (preset?.label ?? 'On') : undefined;

  return (
    <Folder
      title="Finish · every screen"
      summary={summary}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      actions={
        <>
          <button
            className={s.iconBtn}
            onPointerDown={() => setCompare(true)}
            onPointerUp={() => setCompare(false)}
            onPointerLeave={() => setCompare(false)}
            title="Hold to see it without any colour"
            aria-label="Hold to compare"
          >
            <Eye size={14} />
          </button>
          <button className={s.iconBtn} disabled={!finish} onClick={() => write(() => ({}))} title="Reset the finish" aria-label="Reset">
            <RotateCcw size={13} />
          </button>
        </>
      }
    >
      <p className={s.hint}>Graded over the finished frame, so paper, windows, scenes and page turns all share it.</p>
      <label className={s.dialSelect}>
        <span>Preset</span>
        <select
          className={s.select}
          value={preset?.id ?? ''}
          onChange={(e) => {
            const p = FINISH_PRESETS.find((x) => x.id === e.target.value);
            write((x) => ({ ...(p?.finish ?? {}), paper: x.paper, paperAmount: x.paperAmount }));
          }}
        >
          <option value="">{touched ? 'Your own' : 'None'}</option>
          {FINISH_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>

      <div className={s.toneWheels}>
        {TONES.map((t) => (
          <ToneWheel key={t.id} id={t.id} label={t.label} tone={f[t.id]} onChange={(tone) => write((x) => ({ ...x, [t.id]: tone }), `finish-${t.id}`)} />
        ))}
      </div>
      {TONES.map((t) => (
        <DialSlider
          key={t.id}
          label={`${t.label} lightness`}
          value={f[t.id]?.lum ?? 0}
          min={-100}
          max={100}
          reset={0}
          onChange={(lum) => write((x) => ({ ...x, [t.id]: { hue: x[t.id]?.hue ?? 30, amount: x[t.id]?.amount ?? 0, lum } }), `finish-${t.id}-lum`)}
        />
      ))}
      <DialSlider
        label="Balance"
        value={f.balance ?? 0}
        min={-100}
        max={100}
        reset={0}
        title="Where shadows give way to highlights: left, more of the picture takes the highlights' colour"
        onChange={(balance) => write((x) => ({ ...x, balance }), 'finish-balance')}
      />
      {FINISH_SLIDERS.map((sl) => (
        <DialSlider key={sl.id} label={sl.label} value={f[sl.id] ?? 0} min={sl.min} max={sl.max} reset={0} onChange={(val) => write((x) => ({ ...x, [sl.id]: val }), `finish-${sl.id}`)} />
      ))}
      <DialSlider label="Strength" value={f.strength ?? 100} min={0} max={100} unit="%" reset={100} onChange={(strength) => write((x) => ({ ...x, strength }), 'finish-strength')} />
      <label className={s.dialSelect} title="The paper end cards' grain and vignette, over every screen or just the blank pages (light and dark)">
        <span>Paper texture</span>
        <select className={s.select} value={f.paper ?? ''} onChange={(e) => write((x) => ({ ...x, paper: (e.target.value || undefined) as Finish['paper'] }), 'finish-paper')}>
          <option value="">None</option>
          <option value="blank">Blank pages</option>
          <option value="all">Every screen</option>
        </select>
      </label>
      {f.paper && (
        <DialSlider label="Texture" value={f.paperAmount ?? 100} min={0} max={100} unit="%" reset={100} onChange={(paperAmount) => write((x) => ({ ...x, paperAmount }), 'finish-paper-amount')} />
      )}
    </Folder>
  );
}

/** A colour wheel for one tonal range: the dot's angle is its hue, its distance out how much */
function ToneWheel({ id, label, tone, onChange }: { id: ToneId; label: string; tone: Tone | undefined; onChange: (t: Tone) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const hue = tone?.hue ?? 30, amount = tone?.amount ?? 0, lum = tone?.lum ?? 0;
  const a = ((hue - 90) * Math.PI) / 180;
  const r = amount / 100;
  const at = (e: { clientX: number; clientY: number }) => {
    const box = ref.current!.getBoundingClientRect();
    const dx = (e.clientX - (box.left + box.width / 2)) / (box.width / 2);
    const dy = (e.clientY - (box.top + box.height / 2)) / (box.height / 2);
    const amt = Math.min(1, Math.hypot(dx, dy));
    // 0° at the top, round clockwise, as the wheel's gradient runs
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    onChange({ hue: Math.round(h), amount: Math.round(amt * 100), lum });
  };
  return (
    <div className={s.toneWheel}>
      <div
        ref={ref}
        className={s.toneDisc}
        role="slider"
        tabIndex={0}
        aria-label={`${label} colour`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={amount}
        aria-valuetext={amount ? `hue ${hue}°, ${amount}%` : 'none'}
        data-tone={id}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          at(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e);
        }}
        onDoubleClick={() => onChange({ hue, amount: 0, lum })}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 2;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') onChange({ hue: (hue + (e.key === 'ArrowRight' ? step : -step) + 360) % 360, amount, lum });
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') onChange({ hue, amount: Math.max(0, Math.min(100, amount + (e.key === 'ArrowUp' ? step : -step))), lum });
          else return;
          e.preventDefault();
        }}
      >
        <span className={s.toneDot} style={{ left: `${50 + Math.cos(a) * r * 50}%`, top: `${50 + Math.sin(a) * r * 50}%`, background: toneSwatch(tone) }} />
      </div>
      <span className={s.toneLabel}>{label}</span>
    </div>
  );
}
