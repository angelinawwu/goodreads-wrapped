'use client';

import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Eye, RotateCcw, Trash2 } from 'lucide-react';
import { keyAt, keyEase, keyedLook, keyTime, lookNeighbours } from './anim';
import { ADJUSTMENTS, tidyAdjust, type Adjust, type AdjustId, type LookKey } from './model';
import { stage } from './Stage';
import { alwaysOf, looksOf, useStudio, type LookOwner } from './store';
import { DialSlider, Folder } from './controls';
import { EaseEditor, NumberField } from './Inspector';
import s from './diorama.module.css';

/** Starting points. Each replaces the look you're editing; tweak from there. */
export const PRESETS: { id: string; label: string; values: Adjust }[] = [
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

const same = (a: Adjust | undefined, b: Adjust | undefined) => JSON.stringify(tidyAdjust(a ?? {}) ?? {}) === JSON.stringify(tidyAdjust(b ?? {}) ?? {});
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Hold to see the picture without any adjustments. */
export function setCompare(on: boolean) {
  if (stage.world) stage.world.compare = on;
}

/**
 * The inspector's Colour folder, for one or more layers (or the book's grade,
 * owner null). It lives inside the inspector rather than taking it over, so
 * there's no mode to forget you're in.
 *
 * Two layers of colour, added together: **Keyframes** are whole looks at
 * moments on the timeline, eased between like any other key; **Always** is
 * applied on top of whatever the keys give, everywhere.
 */
export default function ColourFolder({ owners, title = 'Colour' }: { owners: LookOwner[]; title?: string }) {
  const project = useStudio((st) => st.project);
  const time = useStudio((st) => st.time);
  const { open, tab } = useStudio((st) => st.colour);
  const st = useStudio.getState();
  const ref = useRef<HTMLElement>(null);
  const first = owners[0] ?? null;
  const screens = project.screens;
  const keys = looksOf(project, first) ?? [];
  const always = alwaysOf(project, first);
  const hit = keyAt(keys, screens, time);
  const keyed = tab === 'keys';
  const values: Adjust = keyed ? (hit?.v ?? keyedLook(keys, screens, time)) : (always ?? {});
  const mixed =
    owners.length > 1 &&
    owners.some((o) => (keyed ? !same(keyedLook(looksOf(project, o), screens, time), keyedLook(keys, screens, time)) : !same(alwaysOf(project, o), always)));
  const anyKeys = owners.some((o) => looksOf(project, o)?.length);
  const anyAlways = owners.some((o) => !!alwaysOf(project, o));

  // Opening it (C, or a click) brings it into view
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  useEffect(() => () => setCompare(false), []);

  const write = (fn: (a: Adjust) => Adjust, tag?: string) => (keyed ? st.setLook(owners, fn, tag) : st.setAlways(owners, fn, tag));
  const setOne = (k: AdjustId, v: number) => write((a) => ({ ...a, [k]: v }), `colour-${tab}-${owners.join()}-${k}`);
  const preset = PRESETS.find((p) => same(values, p.values));
  const touched = Object.values(values).some(Boolean);

  const summary = [keys.length ? plural(keys.length, 'key') : null, always ? 'always on' : null].filter(Boolean).join(', ');

  return (
    <Folder
      folderRef={ref}
      title={title}
      summary={summary || undefined}
      open={open}
      onToggle={() => st.set('colour', { open: !open, tab })}
      actions={
        <>
          <button
            className={s.iconBtn}
            onPointerDown={() => setCompare(true)}
            onPointerUp={() => setCompare(false)}
            onPointerLeave={() => setCompare(false)}
            title="Hold to see it without any colour (or hold \)"
            aria-label="Hold to compare"
          >
            <Eye size={14} />
          </button>
          <button className={s.iconBtn} disabled={!touched} onClick={() => write(() => ({}))} title={keyed ? 'Reset this key' : 'Reset what always applies'} aria-label="Reset">
            <RotateCcw size={13} />
          </button>
        </>
      }
    >
      <div className={s.seg} role="radiogroup" aria-label="Which colour to edit">
        <button className={s.segItem} role="radio" aria-checked={keyed} data-on={keyed} onClick={() => st.set('colour', { open, tab: 'keys' })} title="Looks at moments on the timeline">
          Keyframes
          {anyKeys && <span className={s.segDiamond} aria-label="has keys" />}
        </button>
        <button className={s.segItem} role="radio" aria-checked={!keyed} data-on={!keyed} onClick={() => st.set('colour', { open, tab: 'always' })} title="Added on top of every keyframe">
          Always
          {anyAlways && <span className={s.segDot} aria-label="in use" />}
        </button>
      </div>

      {keyed ? (
        <KeyNavigator keys={keys} hit={hit} owner={first} time={time} />
      ) : (
        <p className={s.hint}>{owners[0] === null ? 'Graded over every screen, on top of the keys.' : 'Applies everywhere, on top of the keys.'}</p>
      )}
      {mixed && <p className={s.hint}>These differ between the {owners.length} layers; showing the first. A change applies to all of them.</p>}

      <label className={s.dialSelect}>
        <span>Preset</span>
        <select
          className={s.select}
          value={preset?.id ?? ''}
          onChange={(e) => {
            const p = PRESETS.find((x) => x.id === e.target.value);
            write(() => ({ ...(p?.values ?? {}) }));
          }}
        >
          <option value="">{touched ? 'Your own' : 'None'}</option>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <AdjustSliders values={values} onChange={setOne} />
      {keyed && keys.length > 0 && (
        <button className={s.btnGhost} onClick={() => owners.forEach((o) => st.clearLookKeys(o))}>
          Remove every colour key
        </button>
      )}
    </Folder>
  );
}

/** ◀ ◆ ▶: step between colour keys, and key or un-key the playhead. */
function KeyNavigator({ keys, hit, owner, time }: { keys: LookKey[]; hit: LookKey | null; owner: LookOwner; time: number }) {
  const st = useStudio.getState();
  const screens = st.project.screens;
  const { prev, next } = lookNeighbours(keys, screens, time);
  const sc = hit?.screen ? screens.find((x) => x.id === hit.screen) : null;
  const where = hit ? (sc ? `Key on ${sc.name}` : `Key at ${keyTime(hit, screens).toFixed(2)}s`) : keys.length ? 'Between keys' : 'No keys yet';
  return (
    <>
      <div className={s.keyNav}>
        <button className={s.iconBtn} disabled={prev == null} onClick={() => prev != null && st.setTime(prev)} title="Previous colour key" aria-label="Previous colour key">
          <ChevronLeft size={14} />
        </button>
        <button className={s.keyNavMain} data-on={!!hit} onClick={() => st.toggleLookKey(owner)} title={hit ? 'Remove this key' : 'Key the look here'}>
          <span className={s.keyNavDiamond} aria-hidden />
          {where}
        </button>
        <button className={s.iconBtn} disabled={next == null} onClick={() => next != null && st.setTime(next)} title="Next colour key" aria-label="Next colour key">
          <ChevronRight size={14} />
        </button>
      </div>
      {!hit && <p className={s.hint}>Moving a slider keys the look here{keys.length ? '' : '; with one key it holds the whole way through'}.</p>}
    </>
  );
}

export function AdjustSliders({ values, onChange }: { values: Adjust; onChange: (k: AdjustId, v: number) => void }) {
  return (
    <>
      {(['Light', 'Colour'] as const).map((group) => (
        <div key={group} className={s.dialGroup} role="group" aria-label={group}>
          {ADJUSTMENTS.filter((a) => a.group === group).map((a) => (
            <DialSlider
              key={a.id}
              label={a.label}
              min={a.min}
              max={a.max}
              origin={0}
              reset={0}
              value={values[a.id] ?? 0}
              unit={a.id === 'hue' ? '°' : ''}
              onChange={(v) => onChange(a.id, v)}
            />
          ))}
        </div>
      ))}
    </>
  );
}

/* ================================================================ a key === */

/** One colour key, picked on the timeline: its look, when it is, and how it eases in. */
export function LookKeyPanel({ owner, keyId }: { owner: LookOwner; keyId: string }) {
  const project = useStudio((st) => st.project);
  const st = useStudio.getState();
  const key = looksOf(project, owner)?.find((k) => k.id === keyId);
  const layer = owner ? project.layers.find((l) => l.id === owner) : null;
  if (!key || (owner && !layer)) return null;
  const sc = key.screen ? project.screens.find((x) => x.id === key.screen) : null;
  const tag = `lk-${keyId}`;
  return (
    <>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>{layer ? `${layer.name}: colour key` : 'Grade key'}</h3>
        {sc ? (
          <p className={s.hint}>
            Held for all of <strong>{sc.name}</strong>, and moves with it when you retime it. Drag the diamond off the screen&rsquo;s start to pin it to a time instead.
          </p>
        ) : (
          <NumberField label="At" value={key.t ?? 0} step={0.02} digits={2} suffix="s" min={0} onChange={(v, t) => st.updateLookKey(owner, keyId, { t: v }, t ?? `${tag}-t`)} />
        )}
        <AdjustSliders values={key.v} onChange={(k, v) => st.updateLookKey(owner, keyId, { v: tidyAdjust({ ...key.v, [k]: v }) ?? {} }, `${tag}-${k}`)} />
      </section>
      <section className={s.section}>
        <h3 className={s.sectionTitle}>Easing into this key</h3>
        <EaseEditor value={key.ease} match={keyEase(looksOf(project, owner) ?? [], project.screens, keyId)} onChange={(e, t) => st.updateLookKey(owner, keyId, { ease: e }, t)} />
      </section>
      <section className={s.section}>
        <div className={s.row}>
          <button className={`${s.btnGhost} ${s.grow}`} onClick={() => st.select(owner ? { kind: 'layers', ids: [owner] } : { kind: 'none' })}>
            {layer ? 'Back to the layer' : 'Back to the book'}
          </button>
          <button className={s.btnDanger} onClick={() => st.removeLookKey(owner, keyId)}>
            <Trash2 size={13} /> Delete key
          </button>
        </div>
      </section>
    </>
  );
}
