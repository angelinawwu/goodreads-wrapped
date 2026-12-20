'use client';

import { useRef, useState } from 'react';
import { ChevronRight, Copy, Eye, EyeOff, FlipHorizontal2, FlipVertical2, Lock, LockOpen, Scissors, Trash2, Crosshair, Navigation } from 'lucide-react';
import { bezierOf, CUE, EASES, SCROLL_CUE, ease, keyAt, keyEase, keyedLook, locate, poseAt } from './anim';
import { clampAdjust, EASE_MATCH, EASE_TRAVEL, FRAMES, newPage, newTurn, PAPER_SWATCHES, type PageCurl, SOFTNESS, tidyAdjust, uid, type Adjust, type Advance, type Easing, type Idle, type Key, type Layer, type LookKey, type Pivot, type Prop, type Screen } from './model';
import { Choice, CoverFields, DataFields, SampleReader, ShapeFields, TextFields, WhenFields } from './MakeFields';
import { passes, sampleOf } from './data';
import { atDistance, placePageSheet, TEAR_SPOTS, tornHole } from './place';
import { eyeOf } from './Stage';
import { isBars } from './bars';
import { looksOf, selectedLayerIds, useStudio, type KeyRef } from './store';
import { Slider, Toggle } from './cut/CutTable';
import ColourFolder, { LookKeyPanel } from './Adjust';
import FinishFolder from './FinishFolder';
import { HomeBookNote, SlotPanel } from './HomePanel';
import s from './diorama.module.css';

export default function Inspector() {
  const selection = useStudio((st) => st.selection);
  const project = useStudio((st) => st.project);
  useStudio((st) => st.time); // values follow the playhead
  const ids = selectedLayerIds(selection);
  const layers = project.layers.filter((l) => ids.includes(l.id));

  useStudio((st) => st.reframe);
  let body: React.ReactNode;
  if (selection.kind === 'look') body = <LookKeyPanel key={selection.key} owner={selection.owner} keyId={selection.key} />;
  else if (selection.kind === 'key') body = <KeyPanel />;
  else if (selection.kind === 'keys') body = <KeysPanel refs={selection.keys} />;
  else if (selection.kind === 'travel') body = <TravelPanel id={selection.id} />;
  else if (selection.kind === 'screen') body = <ScreenPanel id={selection.id} />;
  else if (selection.kind === 'slot') body = <SlotPanel />;
  else if (layers.length === 1) body = <LayerPanel layer={layers[0]} />;
  else if (layers.length > 1) body = <MultiPanel layers={layers} />;
  else body = <BookPanel />;
  return <aside className={s.inspector}>{body}</aside>;
}

/* ============================================================== fields === */

export function NumberField({
  label,
  value,
  onChange,
  step = 1,
  min = -Infinity,
  max = Infinity,
  digits = 0,
  suffix = '',
  keyState,
  onKey,
  title,
}: {
  label: string;
  value: number;
  onChange: (v: number, tag?: string) => void;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
  suffix?: string;
  keyState?: 'none' | 'animated' | 'on';
  onKey?: () => void;
  title?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const drag = useRef<{ x: number; v: number; tag: string } | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className={s.field} title={title}>
      <span
        className={s.fieldLabel}
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, v: value, tag: uid('scrub') };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const k = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
          onChange(clamp(d.v + ((e.clientX - d.x) / 2) * step * k), d.tag);
        }}
        onPointerUp={() => (drag.current = null)}
      >
        {label}
      </span>
      <input
        className={s.fieldInput}
        value={text ?? `${value.toFixed(digits)}${suffix}`}
        onFocus={(e) => {
          setText(value.toFixed(digits));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text != null) {
            const v = Number(text.replace(/[^\d.\-e]/g, ''));
            if (!Number.isNaN(v)) onChange(clamp(v));
          }
          setText(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setText(null);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const v = clamp(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
            onChange(v);
            setText(v.toFixed(digits));
          }
        }}
      />
      {onKey && (
        <button className={s.keyBtn} data-state={keyState} onClick={onKey} title={keyState === 'on' ? 'Remove this key' : 'Set a key here'} aria-label="Keyframe">
          <span />
        </button>
      )}
    </div>
  );
}

export function Swatches({ value, onChange, palette = PAPER_SWATCHES }: { value: string; onChange: (v: string) => void; palette?: string[] }) {
  return (
    <div className={s.swatches}>
      {palette.map((c) => (
        <button key={c} className={s.swatch} data-on={c.toLowerCase() === value.toLowerCase()} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
      <label className={s.swatchCustom} title="Any colour">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

/** Sections folded shut, by title, so a fold outlasts switching what's selected */
const folded = new Map<string, boolean>();

/** A titled group of fields. Click the title to fold it; `fold` sets whether it starts folded. */
export function Section({ title, children, aside, fold = false }: { title: string; children: React.ReactNode; aside?: React.ReactNode; fold?: boolean }) {
  const [, redraw] = useState(0);
  const shut = folded.get(title) ?? fold;
  return (
    <section className={s.section} data-shut={shut}>
      <h3 className={s.sectionTitle}>
        <button
          className={s.foldBtn}
          aria-expanded={!shut}
          onClick={() => {
            folded.set(title, !shut);
            redraw((n) => n + 1);
          }}
        >
          <ChevronRight size={12} className={s.foldIcon} />
          {title}
        </button>
        {aside}
      </h3>
      {!shut && children}
    </section>
  );
}

/* =============================================================== layer === */

const PIVOTS: { id: Pivot; label: string }[] = [
  { id: 'bottom', label: 'Base' },
  { id: 'center', label: 'Centre' },
  { id: 'top', label: 'Top' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
];
const IDLES: Idle[] = ['none', 'sway', 'float', 'bob', 'breathe', 'flutter', 'drift', 'flicker'];

function LayerPanel({ layer }: { layer: Layer }) {
  const st = useStudio.getState();
  const { project, time } = st;
  const pose = poseAt(layer, project.screens, time, false);
  const eye = eyeOf();
  const F = project.focal;
  const dist = (eye.z - pose.z) / F;
  const [keepSize, setKeepSize] = useState(true);

  const keyState = (p: Prop): 'none' | 'animated' | 'on' => {
    const keys = layer.tracks[p];
    if (!keys?.length) return 'none';
    return keyAt(keys, project.screens, time) ? 'on' : 'animated';
  };
  const set = (p: Prop) => (v: number, tag?: string) => st.setLayerProps(layer.id, { [p]: v }, tag ?? `${p}-${layer.id}`);
  const field = (p: Prop, label: string, opts: Partial<Parameters<typeof NumberField>[0]> = {}) => (
    <NumberField label={label} value={pose[p]} onChange={set(p)} keyState={keyState(p)} onKey={() => st.toggleKey(layer.id, p)} {...opts} />
  );
  const cutout = layer.source.kind === 'cutout' ? project.cutouts.find((c) => c.id === (layer.source as { id: string }).id) : null;
  const plateId = cutout?.assetId ?? (layer.source.kind === 'asset' ? layer.source.id : null);

  return (
    <>
      <Section title="Layer">
        <input className={s.nameInput} value={layer.name} onChange={(e) => st.updateLayer(layer.id, { name: e.target.value }, `name-${layer.id}`)} />
        {plateId && (
          <button className={s.btnWide} onClick={() => st.set('cut', { assetId: plateId, cutoutId: cutout?.id ?? null, layerId: layer.id })}>
            <Scissors size={13} /> {cutout ? 'Edit the cut' : 'Cut a piece from it'}
          </button>
        )}
        <div className={s.iconRow}>
          <button className={s.iconBtn} onClick={() => st.updateLayer(layer.id, { hidden: !layer.hidden })} title="Hide (H)">
            {layer.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
          <button className={s.iconBtn} onClick={() => st.updateLayer(layer.id, { locked: !layer.locked })} title="Lock">
            {layer.locked ? <Lock size={14} /> : <LockOpen size={14} />}
          </button>
          <button className={s.iconBtn} onClick={() => st.duplicateLayers([layer.id])} title="Duplicate (⌘D)">
            <Copy size={14} />
          </button>
          <button className={s.iconBtn} onClick={() => stage3dFocus(layer)} title="Show it in the 3D view">
            <Crosshair size={14} />
          </button>
          {layer.source.kind !== 'windows' && (
            <>
              <button
                className={s.iconBtn}
                data-on={!!layer.flipX}
                aria-pressed={!!layer.flipX}
                onClick={() => st.updateLayer(layer.id, { flipX: layer.flipX ? undefined : true })}
                title="Flip horizontally"
              >
                <FlipHorizontal2 size={14} />
              </button>
              <button
                className={s.iconBtn}
                data-on={!!layer.flipY}
                aria-pressed={!!layer.flipY}
                onClick={() => st.updateLayer(layer.id, { flipY: layer.flipY ? undefined : true })}
                title="Flip vertically"
              >
                <FlipVertical2 size={14} />
              </button>
            </>
          )}
          <div className={s.spacer} />
          <button className={s.iconBtn} onClick={() => st.removeLayers([layer.id])} title="Delete (⌫)">
            <Trash2 size={14} />
          </button>
        </div>
      </Section>

      {layer.source.kind === 'text' && <TextFields layer={layer} />}
      {layer.source.kind === 'paper' && <ShapeFields layer={layer} />}
      {layer.source.kind === 'cover' && <CoverFields layer={layer} />}

      <Section title="Place">
        <div className={s.grid2}>
          {field('x', 'X')}
          {field('y', 'Y')}
        </div>
        <NumberField
          label="Depth"
          value={dist}
          step={0.01}
          digits={2}
          suffix=" pages"
          min={0.05}
          title="Distance from the camera, in pages. 1 is on the page; 2 has half the parallax."
          onChange={(v, tag) => st.setLayerProps(layer.id, atDistance(layer, project, eye, time, v * F, keepSize), tag ?? `depth-${layer.id}`)}
          keyState={keyState('z')}
          onKey={() => st.toggleKey(layer.id, 'z')}
        />
        <Toggle label="Keep size on screen" value={keepSize} onChange={setKeepSize} />
        <div className={s.grid2}>
          {field('scale', 'Scale', { step: 0.01, digits: 2, min: 0.01 })}
          {field('rotation', 'Rotate', { suffix: '°' })}
        </div>
        <div className={s.grid2}>
          {field('tiltX', 'Fold', { suffix: '°', title: 'Folds it back on its hinge, like a pop-up flap' })}
          {field('tiltY', 'Turn', { suffix: '°', title: 'Turns it on its hinge, like a door' })}
        </div>
        <div className={s.seg} role="radiogroup" aria-label="Hinge">
          {PIVOTS.map((p) => (
            <button key={p.id} className={s.segItem} data-on={layer.pivot === p.id} onClick={() => st.updateLayer(layer.id, { pivot: p.id })} title={`Hinge at the ${p.label.toLowerCase()}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className={s.grid2}>
          {field('opacity', 'Opacity', { step: 0.01, digits: 2, min: 0, max: 1 })}
          {field('reveal', 'Reveal', { step: 0.01, digits: 2, min: 0, max: 1, title: 'How much shows, wiped in from the hinge side' })}
        </div>
      </Section>

      <Section title="Paper">
        {layer.source.kind !== 'paper' && layer.source.kind !== 'cover' && layer.source.kind !== 'windows' && (
          <>
            <Slider label="Die-cut margin" value={layer.border} min={0} max={60} onChange={(v) => st.updateLayer(layer.id, { border: v }, `border-${layer.id}`)} />
            {layer.border > 0 && <Swatches value={layer.borderColor} onChange={(c) => st.updateLayer(layer.id, { borderColor: c }, `bc-${layer.id}`)} />}
          </>
        )}
        <Slider label="Soft edge" value={layer.feather ?? 0} min={0} max={240} onChange={(v) => st.updateLayer(layer.id, { feather: v }, `feather-${layer.id}`)} />
        <Slider label="Shadow" value={Math.round(layer.shadow * 100)} min={0} max={100} unit="%" onChange={(v) => st.updateLayer(layer.id, { shadow: v / 100 }, `shadow-${layer.id}`)} />
        {layer.shadow > 0.01 && (
          <Slider
            label="Softness"
            value={Math.round((layer.softness ?? SOFTNESS) * 100)}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => st.updateLayer(layer.id, { softness: v / 100 }, `soft-${layer.id}`)}
          />
        )}
        <Slider
          label="Thread"
          value={layer.thread ?? 0}
          min={0}
          max={900}
          step={10}
          onChange={(v) => st.updateLayer(layer.id, { thread: v || undefined, ...(v && !layer.thread ? { pivot: 'top' as const } : {}) }, `thread-${layer.id}`)}
        />
        <Toggle label="Hang from the top" value={!!layer.hang} onChange={(v) => st.updateLayer(layer.id, { hang: v || undefined })} />
      </Section>

      <DataFields layer={layer} />

      <ColourFolder owners={[layer.id]} />

      <Section title="Motion">
        <div className={s.presetGrid}>
          {PRESETS.map((p) => (
            <button key={p.id} className={s.btn} onClick={() => applyPreset(layer, p.id)} title={p.title}>
              {p.label}
            </button>
          ))}
        </div>
        <label className={s.fieldRow}>
          <span>Idle</span>
          <select className={s.select} value={layer.idle.type} onChange={(e) => st.updateLayer(layer.id, { idle: { ...layer.idle, type: e.target.value as Idle } })}>
            {IDLES.map((i) => (
              <option key={i} value={i}>
                {i === 'none' ? 'Still' : i[0].toUpperCase() + i.slice(1)}
              </option>
            ))}
          </select>
        </label>
        {layer.idle.type !== 'none' && (
          <>
            <Slider label="Amount" value={Math.round(layer.idle.amount * 100)} min={0} max={100} unit="%" onChange={(v) => st.updateLayer(layer.id, { idle: { ...layer.idle, amount: v / 100 } }, `idle-${layer.id}`)} />
            <Slider label="Period" value={layer.idle.period} min={0.5} max={12} step={0.1} unit="s" onChange={(v) => st.updateLayer(layer.id, { idle: { ...layer.idle, period: v } }, `idlep-${layer.id}`)} />
          </>
        )}
        {layer.source.kind === 'text' && <TextCueFields layer={layer} />}
        {Object.keys(layer.tracks).length > 0 && (
          <button className={s.btnGhost} onClick={() => st.updateLayer(layer.id, { tracks: {}, ...pose })} title="Removes its keys and keeps it as it looks now">
            Clear animation
          </button>
        )}
      </Section>
    </>
  );
}

/** Which screens text shows on, and how it comes and goes around them (cueOf in anim.ts) */
function TextCueFields({ layer }: { layer: Layer }) {
  const screens = useStudio((x) => x.project.screens);
  const st = useStudio.getState();
  const set = (patch: Partial<Layer>, tag?: string) => st.updateLayer(layer.id, patch, tag);
  const first = layer.screen ? screens.findIndex((x) => x.id === layer.screen) : -1;
  const bound = layer.screenOnly !== false && first >= 0;
  const room = first >= 0 ? screens.length - first : 1;
  const span = Math.min(room, Math.max(1, Math.round(layer.span ?? 1)));
  const last = screens[first + span - 1];
  const cue = layer.cue ?? {};
  // A scroll takes longer to unfurl than type takes to rise
  const isScrollText = layer.source.kind === 'text' && layer.source.style === 'scroll';
  const enterDefault = isScrollText ? SCROLL_CUE.enter : CUE.rise;
  const setCue = (patch: Partial<NonNullable<Layer['cue']>>, tag?: string) => {
    const next = { ...cue, ...patch };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k];
    set({ cue: Object.keys(next).length ? next : undefined }, tag);
  };
  return (
    <>
      <label className={s.fieldRow}>
        <span>Starts on</span>
        <select className={s.select} value={layer.screen ?? ''} onChange={(e) => set({ screen: e.target.value || null })}>
          <option value="">No screen</option>
          {screens.map((x, i) => (
            <option key={x.id} value={x.id}>
              {i + 1}. {x.name}
            </option>
          ))}
        </select>
      </label>
      {first >= 0 && <Toggle label="Only on its screens" value={layer.screenOnly !== false} onChange={(v) => set({ screenOnly: v ? undefined : false })} />}
      {bound && (
        <>
          {room > 1 && <Slider label="Lasts" value={span} min={1} max={room} unit={span === 1 ? ' screen' : ' screens'} onChange={(v) => set({ span: v > 1 ? v : undefined }, `span-${layer.id}`)} />}
          {span > 1 && last && <p className={s.hint}>Through {first + span}. {last.name}</p>}
          {span > 1 && <Toggle label="Hold on the frame as the camera moves" value={!layer.inScene} onChange={(v) => set({ inScene: v ? undefined : true })} />}
          {first > 0 && (
            <>
              <Choice label="Comes in" value={cue.enter ?? 'rise'} options={[['rise', 'Rise'], ['fade', 'Fade'], ['cut', 'Cut']]} onChange={(v) => setCue({ enter: v === 'rise' ? undefined : v })} />
              {cue.enter !== 'cut' && (
                <Slider label="Over" value={cue.enterDur ?? enterDefault} min={0.1} max={3} step={0.05} unit="s" onChange={(v) => setCue({ enterDur: Math.abs(v - enterDefault) < 1e-3 ? undefined : v }, `cuein-${layer.id}`)} />
              )}
            </>
          )}
          {isScrollText && (
            <>
              <Choice label="Once read" value={cue.rest ?? 'stay'} options={[['stay', 'Stays open'], ['roll', 'Rolls away']]} onChange={(v) => setCue({ rest: v === 'roll' ? 'roll' : undefined, restAfter: v === 'roll' ? cue.restAfter : undefined })} />
              {cue.rest === 'roll' && (
                <>
                  <Slider label="After" value={cue.restAfter ?? SCROLL_CUE.restAfter} min={0.5} max={10} step={0.1} unit="s" onChange={(v) => setCue({ restAfter: Math.abs(v - SCROLL_CUE.restAfter) < 1e-3 ? undefined : v }, `restafter-${layer.id}`)} />
                  {screens[first] && screens[first].hold < (cue.restAfter ?? SCROLL_CUE.restAfter) + SCROLL_CUE.roll + SCROLL_CUE.settle ? (
                    <p className={s.hint}>
                      Its screen holds {screens[first].hold.toFixed(1)}s. Tapping through, it still rolls away while the screen waits; playing straight through moves on first unless the screen holds at least {((cue.restAfter ?? SCROLL_CUE.restAfter) + SCROLL_CUE.roll + SCROLL_CUE.settle).toFixed(1)}s.
                    </p>
                  ) : (
                    <p className={s.hint}>Rolls itself shut and lies at the foot of the page, so the whole picture shows. In Present, tapping the roll opens it again.</p>
                  )}
                </>
              )}
            </>
          )}
          {first + span < screens.length && (
            <Choice label="Goes" value={cue.exit ?? 'fade'} options={[['fade', 'Fade'], ['cut', 'Cut']]} onChange={(v) => setCue({ exit: v === 'fade' ? undefined : v })} />
          )}
        </>
      )}
      {layer.screenOnly === false && first >= 0 && <p className={s.hint}>Stays in the scene the whole book; only its keys move or hide it.</p>}
    </>
  );
}

function stage3dFocus(layer: Layer) {
  const st = useStudio.getState();
  if (st.view === 'screen') st.set('view', 'split');
  requestAnimationFrame(() => import('./Stage').then(({ stage }) => stage.world?.focusOrbit(layer)));
}

/* ------------------------------------------------------------- presets -- */

const PRESETS = [
  { id: 'pop', label: 'Pop', title: 'Grows in from a little smaller, overshooting slightly' },
  { id: 'rise', label: 'Rise', title: 'Rises up from below' },
  { id: 'drop', label: 'Drop', title: 'Drops in from above, like a star on a thread' },
  { id: 'grow', label: 'Grow', title: 'Wipes in from its hinge side: bars, towers, lines of text' },
  { id: 'popup', label: 'Pop up', title: 'Lies flat, then stands up on its base as this screen arrives' },
  { id: 'fold', label: 'Fold away', title: 'Folds flat after this screen' },
  { id: 'slide-l', label: 'Slide in ←', title: 'Slides in from the left as this screen arrives' },
  { id: 'slide-r', label: 'Slide in →', title: 'Slides in from the right' },
  { id: 'fade', label: 'Fade in', title: 'Fades in as this screen arrives' },
  { id: 'door', label: 'Swing open', title: 'Swings open on its left hinge, like a door, after this screen' },
  { id: 'turn', label: 'Turn in', title: 'Turns to face you as this screen arrives' },
] as const;

/**
 * Writes keys that play into (or out of) the screen the playhead rests on.
 * `delay` holds an entrance back that long into the screen's rest, for staggering a group.
 */
function applyPreset(layer: Layer, id: (typeof PRESETS)[number]['id'], delay?: number) {
  const st = useStudio.getState();
  const { project, time } = st;
  const where = locate(project.screens, time);
  const sc = 'rest' in where ? where.rest : where.seg.to;
  const i = project.screens.indexOf(sc);
  const prev = project.screens[i - 1];
  const nx = project.screens[i + 1];
  const pose = poseAt(layer, project.screens, time, false);
  const arriveFrom = prev ? Math.max(prev.t + prev.hold, sc.t - 0.9) : Math.max(0, sc.t - 0.9);
  const eye = eyeOf();
  const d = (eye.z - pose.z) / project.focal;
  const k = (p: Prop, from: number, to: number, out = false, ez: Easing = EASE_MATCH) => {
    // Replaces what an earlier preset put on this screen: its held key and any keys timed inside its rest
    const keys: Key[] = (layer.tracks[p] ?? []).filter((x) => x.screen !== sc.id && !(x.t != null && x.t >= sc.t - 1e-3 && x.t <= sc.t + sc.hold + 1e-3));
    if (out) {
      keys.push({ id: uid('k_'), screen: sc.id, v: from, ease: ez });
      keys.push({ id: uid('k_'), t: sc.t + sc.hold + Math.min(0.9, nx ? nx.t - sc.t - sc.hold : 0.9), v: to, ease: EASE_MATCH });
    } else if (delay != null) {
      // Staggered: the entrance plays during the rest, starting `delay` after the screen arrives
      // Timed keys, not one held on the screen: a held key would repeat its value at the end of the rest
      const start = sc.t + delay;
      keys.push({ id: uid('k_'), t: sc.t, v: from, ease: { id: 'linear' } });
      if (delay > 0) keys.push({ id: uid('k_'), t: start, v: from, ease: { id: 'linear' } });
      keys.push({ id: uid('k_'), t: start + 0.6, v: to, ease: ez.id === 'travel' ? { id: 'out-quart' } : ez });
    } else {
      keys.push({ id: uid('k_'), t: arriveFrom, v: from, ease: { id: 'linear' } });
      keys.push({ id: uid('k_'), screen: sc.id, v: to, ease: ez });
    }
    return keys;
  };
  const tracks = { ...layer.tracks };
  const patch: Partial<Layer> = {};
  switch (id) {
    case 'pop':
      tracks.scale = k('scale', pose.scale * 0.85, pose.scale, false, { id: 'bounce' });
      tracks.opacity = k('opacity', 0, pose.opacity);
      break;
    case 'drop':
      tracks.y = k('y', pose.y + project.frame.h * 0.8 * d, pose.y, false, { id: 'bounce' });
      break;
    case 'grow':
      tracks.reveal = k('reveal', 0, Math.max(0.01, pose.reveal));
      break;
    case 'popup':
      patch.pivot = 'bottom';
      tracks.tiltX = k('tiltX', 88, pose.tiltX);
      break;
    case 'fold':
      patch.pivot = 'bottom';
      tracks.tiltX = k('tiltX', pose.tiltX, 88, true);
      break;
    case 'slide-l':
      tracks.x = k('x', pose.x - project.frame.w * 1.3 * d, pose.x);
      break;
    case 'slide-r':
      tracks.x = k('x', pose.x + project.frame.w * 1.3 * d, pose.x);
      break;
    case 'rise':
      tracks.y = k('y', pose.y - project.frame.h * 0.9 * d, pose.y);
      break;
    case 'fade':
      tracks.opacity = k('opacity', 0, pose.opacity);
      break;
    case 'door':
      patch.pivot = 'left';
      tracks.tiltY = k('tiltY', pose.tiltY, -100, true);
      break;
    case 'turn':
      tracks.tiltY = k('tiltY', 85, pose.tiltY);
      break;
  }
  st.updateLayer(layer.id, { ...patch, tracks });
}

/* =============================================================== multi === */

/** Gap between staggered entrances, seconds; kept between selections */
let staggerGap = 0.12;

function MultiPanel({ layers }: { layers: Layer[] }) {
  const st = useStudio.getState();
  const [gap, setGap] = useState(staggerGap);
  // Left to right, then top to bottom on screen: the order a reader's eye takes them in
  const ordered = () => {
    const { project, time } = useStudio.getState();
    return layers
      .map((l) => ({ l, p: poseAt(l, project.screens, time, false) }))
      .sort((a, b) => (Math.abs(a.p.y - b.p.y) > 40 ? b.p.y - a.p.y : a.p.x - b.p.x))
      .map((x) => x.l);
  };
  const spread = () => {
    const { project, time } = st;
    const eye = eyeOf();
    const withD = layers.map((l) => ({ l, d: eye.z - poseAt(l, project.screens, time, false).z })).sort((a, b) => a.d - b.d);
    const F = project.focal;
    const near = withD[0].d, far = withD[withD.length - 1].d;
    const lo = far - near < F * 0.1 ? F : near;
    const hi = far - near < F * 0.1 ? F * 3.5 : far;
    // Biggest piece goes furthest back: backdrops behind, details in front
    const bySize = [...withD].sort((a, b) => b.l.scale * 1 - a.l.scale * 1);
    bySize.forEach(({ l }, i) => {
      const t = withD.length > 1 ? 1 - i / (withD.length - 1) : 0;
      st.setLayerProps(l.id, atDistance(l, project, eye, time, lo + (hi - lo) * t, true), 'spread');
    });
  };
  return (
    <>
    <Section title={`${layers.length} layers`}>
      <button className={s.btnWide} onClick={spread} title="Pushes them apart in depth without changing how this screen looks: instant parallax">
        Spread in depth
      </button>
      <div className={s.grid2}>
        <button className={s.btn} onClick={() => st.duplicateLayers(layers.map((l) => l.id))}>
          Duplicate
        </button>
        <button className={s.btn} onClick={() => st.removeLayers(layers.map((l) => l.id))}>
          Delete
        </button>
      </div>
    </Section>
    <Section title="Motion">
      <div className={s.presetGrid}>
        {PRESETS.filter((p) => !['fold', 'door'].includes(p.id)).map((p) => (
          <button
            key={p.id}
            className={s.btn}
            title={`${p.title}, one after another`}
            onClick={() =>
              ordered().forEach((l, i) => {
                const fresh = useStudio.getState().project.layers.find((x) => x.id === l.id);
                if (fresh) applyPreset(fresh, p.id, i * gap);
              })
            }
          >
            {p.label}
          </button>
        ))}
      </div>
      <Slider
        label="Stagger"
        value={Math.round(gap * 100) / 100}
        min={0}
        max={1}
        step={0.02}
        unit="s"
        onChange={(v) => {
          staggerGap = v;
          setGap(v);
        }}
      />
    </Section>
    <ColourFolder owners={layers.map((l) => l.id)} />
    </>
  );
}

/* ============================================================== screens === */

function ScreenPanel({ id }: { id: string }) {
  const st = useStudio.getState();
  const project = st.project;
  const sc = project.screens.find((x) => x.id === id);
  if (!sc) return <BookPanel />;
  const i = project.screens.indexOf(sc);
  const cam = sc.camera;
  const reframing = st.reframe === id;
  const setCam = (k: keyof Screen['camera']) => (v: number, tag?: string) => st.updateScreen(id, { camera: { ...cam, [k]: v } }, tag ?? `cam-${id}-${k}`);
  return (
    <>
      <Section title={`Screen ${i + 1}`}>
        <input className={s.nameInput} value={sc.name} onChange={(e) => st.updateScreen(id, { name: e.target.value }, `sname-${id}`)} />
        <div className={s.grid2}>
          <NumberField label="Arrives" value={sc.t} step={0.05} digits={2} suffix="s" min={0} onChange={(v, tag) => st.retime(id, v, tag ?? `retime-${id}`)} />
          <NumberField label="Rests" value={sc.hold} step={0.05} digits={2} suffix="s" min={0} onChange={(v, tag) => st.updateScreen(id, { hold: v }, tag ?? `hold-${id}`)} />
        </div>
        <Choice<Advance>
          label="Moves on"
          value={sc.advance ?? 'tap'}
          options={[['tap', 'Tap'], ['hold', 'Hold'], ['auto', 'Auto']]}
          onChange={(advance) => st.updateScreen(id, { advance: advance === 'tap' ? undefined : advance })}
        />
        <WhenFields label="Plays when" always="Always" when={sc.when} tag={`swhen-${id}`} onChange={(when, tag) => st.updateScreen(id, { when }, tag)} />
        {sc.when && !passes(sc, sampleOf(project)) && <p className={s.hint}>The sample reader skips this screen: the story flies straight past it.</p>}
        <button className={s.btn} onClick={() => st.goToScreen(id)}>
          <Navigation size={13} /> Go there
        </button>
      </Section>
      <Section title="Camera">
        {/* Framing is locked until you ask to change it, so no stray drag, scroll or key can move it */}
        <button
          className={s.btn}
          data-on={reframing}
          onClick={() => st.set('reframe', reframing ? null : id)}
          title={reframing ? 'Lock this framing again' : 'Unlock this screen’s camera to change its framing'}
        >
          {reframing ? <LockOpen size={13} /> : <Lock size={13} />} {reframing ? 'Done reframing' : 'Reframe'}
        </button>
        {reframing ? (
          <>
            <div className={s.grid2}>
              <NumberField label="X" value={cam.x} onChange={setCam('x')} />
              <NumberField label="Y" value={cam.y} onChange={setCam('y')} />
            </div>
            <div className={s.grid2}>
              <NumberField label="Z" value={cam.z} step={5} onChange={setCam('z')} title="Deeper is more negative" />
              <NumberField label="Roll" value={cam.roll} suffix="°" onChange={setCam('roll')} />
            </div>
            <button
              className={s.btn}
              onClick={() => st.updateScreen(id, { camera: eyeOf() }, `reframe-${id}`)}
              title="Point this screen's camera where you're looking now (great after Explore)"
            >
              <Crosshair size={13} /> Use this view
            </button>
          </>
        ) : (
          <p className={`${s.hint} ${s.mono}`}>
            {cam.x.toFixed(0)}, {cam.y.toFixed(0)}, {cam.z.toFixed(0)} · {cam.roll.toFixed(0)}°
          </p>
        )}
      </Section>
      {i > 0 && <TravelPanel id={id} embedded />}
      {project.screens.length > 1 && (
        <button className={s.btnDanger} onClick={() => st.removeScreen(id)}>
          <Trash2 size={13} /> Delete screen
        </button>
      )}
    </>
  );
}

function TravelPanel({ id, embedded }: { id: string; embedded?: boolean }) {
  const st = useStudio.getState();
  const project = st.project;
  const to = project.screens.find((x) => x.id === id);
  if (!to) return <BookPanel />;
  const i = project.screens.indexOf(to);
  const from = project.screens[i - 1];
  if (!from) return embedded ? null : <ScreenPanel id={id} />;
  const dur = to.t - from.t - from.hold;
  const setTravel = (patch: Partial<Screen['travel']>, tag?: string) => st.updateScreen(id, { travel: { ...to.travel, ...patch } }, tag);
  // This screen's genre bars can zoom out of the top genre's scene
  const zoomsOut = st.project.layers.some((l) => l.screen === id && isBars(l));
  return (
    <Section title={embedded ? 'Getting here' : `Travel · ${from.name} → ${to.name}`}>
      <NumberField
        label="Takes"
        value={dur}
        step={0.05}
        digits={2}
        suffix="s"
        min={0.1}
        onChange={(v, tag) => {
          // Lengthening a travel pushes this screen and everything after it later
          const shift = v - dur;
          st.edit((p) => ({ ...p, screens: p.screens.map((x) => (x.t >= to.t ? { ...x, t: Math.round((x.t + shift) * 100) / 100 } : x)) }), tag ?? `travel-${id}`);
        }}
      />
      <div className={s.seg} role="radiogroup" aria-label="Path">
        <button className={s.segItem} data-on={to.travel.mode === 'zoom'} onClick={() => setTravel({ mode: 'zoom' })} title="Distance closes at a steady rate: a dive into the scene">
          Dive
        </button>
        <button className={s.segItem} data-on={to.travel.mode === 'glide'} onClick={() => setTravel({ mode: 'glide' })} title="A plain glide along the path">
          Glide
        </button>
        <button
          className={s.segItem}
          data-on={to.travel.mode === 'turn'}
          // A turn keeps the framing: this screen takes the one before it's camera
          onClick={() => st.updateScreen(id, { camera: { ...from.camera }, travel: { ...to.travel, mode: 'turn', twist: 0, turn: to.travel.turn ?? newTurn() } })}
          title="Hold the framing of the screen before and swing scenery out and in, like a sun-and-moon wheel"
        >
          Turn
        </button>
        <button className={s.segItem} data-on={to.travel.mode === 'page'} onClick={() => setTravel({ mode: 'page', twist: 0 })} title="The screen before curls up from its bottom right corner and turns over like a page, showing this one underneath">
          Page
        </button>
        {(to.travel.mode === 'window' || st.project.layers.some((l) => l.screen === from.id && l.source.kind === 'windows' && !l.source.scene) || zoomsOut) && (
          <button
            className={s.segItem}
            data-on={to.travel.mode === 'window'}
            // The windows page does the moving: this screen keeps the one before it's framing
            onClick={() => st.updateScreen(id, { camera: { ...from.camera }, travel: { ...to.travel, mode: 'window', twist: 0 } })}
            title={zoomsOut ? "Zoom out of the top genre's scene on the screen before to this screen's genre bars" : "Step through the top genre's window on the screen before until its scene fills the frame"}
          >
            Window
          </button>
        )}
      </div>
      <EaseEditor value={to.travel.ease} onChange={(e, tag) => setTravel({ ease: e }, tag)} />
      {to.travel.mode === 'turn' ? (
        <TurnFields from={from} to={to} />
      ) : to.travel.mode === 'page' ? (
        <PageFields to={to} />
      ) : to.travel.mode === 'window' ? null : (
        <>
          <Toggle label="Straight path" value={!!to.travel.straight} onChange={(v) => setTravel({ straight: v || undefined })} />
          <NumberField label="Twist" value={to.travel.twist} suffix="°" onChange={(v, tag) => setTravel({ twist: v }, tag ?? `twist-${id}`)} title="Rolls the camera on the way and back out, like turning a page" />
        </>
      )}
    </Section>
  );
}

const CORNERS: { id: PageCurl['corner']; label: string; name: string }[] = [
  { id: 'tl', label: '↖', name: 'top left' },
  { id: 'tr', label: '↗', name: 'top right' },
  { id: 'bl', label: '↙', name: 'bottom left' },
  { id: 'br', label: '↘', name: 'bottom right' },
];

/** How a page turns: which corner lifts, its paper, how loosely it rolls, and whether it wipes the page. */
function PageFields({ to }: { to: Screen }) {
  const st = useStudio.getState();
  const page = to.travel.page ?? newPage();
  const setPage = (patch: Partial<PageCurl>, tag?: string) => st.updateScreen(to.id, { travel: { ...to.travel, page: { ...page, ...patch } } }, tag);
  // The sheet this screen's page is drawn on, once a hole has been torn in it
  const sheet = st.project.layers.find((l) => l.screen === to.id && l.source.kind === 'paper' && l.source.page);
  const tear = () => {
    if (sheet && sheet.source.kind === 'paper') {
      const src = sheet.source;
      const n = src.holes?.length ?? 0;
      const [x, y] = TEAR_SPOTS[n % TEAR_SPOTS.length];
      st.updateLayer(sheet.id, { source: { ...src, holes: [...(src.holes ?? []), tornHole(src.w, src.h, x, y, 0.26)] } });
      st.select({ kind: 'layers', ids: [sheet.id] });
      return;
    }
    st.addLayer(placePageSheet(st.project, to, page.paper));
  };
  // The sheet keeps the page's paper when it changes
  const setPaper = (paper: string) =>
    st.edit(
      (p) => ({
        ...p,
        screens: p.screens.map((x) => (x.id === to.id ? { ...x, travel: { ...x.travel, page: { ...page, paper } } } : x)),
        layers: p.layers.map((l) =>
          l.screen !== to.id ? l : l.source.kind === 'paper' && l.source.page ? { ...l, source: { ...l.source, color: paper } } : l.source.kind === 'windows' ? { ...l, source: { ...l.source, paper } } : l,
        ),
      }),
      `paper-${to.id}`,
    );
  return (
    <>
      <div className={s.seg} role="radiogroup" aria-label="Corner that lifts">
        {CORNERS.map((c) => (
          <button key={c.id} className={s.segItem} data-on={page.corner === c.id} aria-pressed={page.corner === c.id} onClick={() => setPage({ corner: c.id })} title={`Lift the ${c.name} corner first`}>
            {c.label}
          </button>
        ))}
      </div>
      <Slider label="Roll size" value={Math.round(page.roll * 100)} min={30} max={250} unit="%" onChange={(v) => setPage({ roll: v / 100 }, `roll-${to.id}`)} />
      <Swatches value={page.paper} onChange={setPaper} />
      <Toggle label="Wipe: start on a blank page" value={page.wipe} onChange={(v) => setPage({ wipe: v })} />
      <button className={s.btn} onClick={tear} title="Tear a ragged hole right through this screen's page. Push things deeper (⌥-scroll) to show them through it">
        {sheet ? 'Tear another hole in the page' : 'Tear a hole in the page'}
      </button>
    </>
  );
}

/** Day to night, as a grade: darker, punchier, richer */
const NIGHT: Adjust = { brightness: -30, contrast: 24, saturation: 20 };

/** What a turn swings, and about where. */
function TurnFields({ from, to }: { from: Screen; to: Screen }) {
  const st = useStudio.getState();
  const project = st.project;
  const turn = to.travel.turn ?? newTurn();
  const setTurn = (patch: Partial<typeof turn>, tag?: string) => st.updateScreen(to.id, { travel: { ...to.travel, turn: { ...turn, ...patch } } }, tag);
  const role = (lid: string) => (turn.out.includes(lid) ? 'out' : turn.in.includes(lid) ? 'in' : null);
  const setRole = (lid: string, r: 'out' | 'in') => {
    const was = role(lid);
    const outIds = turn.out.filter((x) => x !== lid);
    const inIds = turn.in.filter((x) => x !== lid);
    if (was !== r) (r === 'out' ? outIds : inIds).push(lid);
    setTurn({ out: outIds, in: inIds });
  };
  // Nearest first, as seen from the screen the turn leaves
  const rows = project.layers
    .filter((l) => !l.hidden || role(l.id))
    .map((l) => ({ l, d: from.camera.z - poseAt(l, project.screens, from.t, false).z }))
    .filter(({ l, d }) => d > 0 || role(l.id))
    .sort((a, b) => a.d - b.d);
  const keyNight = () => {
    st.edit((p) => {
      const keys = p.gradeKeys ?? [];
      const here = keyedLook(keys, p.screens, from.t);
      const rest = keys.filter((k) => k.screen !== from.id && k.screen !== to.id);
      // Hold the day look up to the turn, then ease into night in step with it
      const day = keys.find((k) => k.screen === from.id) ?? { id: uid('c_'), screen: from.id, v: here, ease: EASE_MATCH };
      const night: Adjust = { ...here };
      for (const [k, v] of Object.entries(NIGHT) as [keyof Adjust, number][]) night[k] = (night[k] ?? 0) + v;
      const prev = keys.find((k) => k.screen === to.id);
      return { ...p, gradeKeys: [...rest, day, { id: prev?.id ?? uid('c_'), screen: to.id, v: tidyAdjust(clampAdjust(night)) ?? {}, ease: EASE_MATCH }] };
    });
  };
  return (
    <>
      <NumberField label="Swing" value={turn.swing} suffix="°" min={0} max={360} onChange={(v, tag) => setTurn({ swing: v }, tag ?? `swing-${to.id}`)} title="How far each layer turns, clockwise" />
      <div className={s.grid2}>
        <NumberField label="Pivot X" value={turn.pivot.x * 100} suffix="%" onChange={(v, tag) => setTurn({ pivot: { ...turn.pivot, x: v / 100 } }, tag ?? `pivot-${to.id}`)} title="Across the frame, from the left" />
        <NumberField label="Pivot Y" value={turn.pivot.y * 100} suffix="%" onChange={(v, tag) => setTurn({ pivot: { ...turn.pivot, y: v / 100 } }, tag ?? `pivot-${to.id}`)} title="Down the frame, from the top" />
      </div>
      <ul className={s.turnList} aria-label="What swings">
        {rows.map(({ l }) => {
          const r = role(l.id);
          return (
            <li key={l.id} className={s.turnRow}>
              <span className={s.turnName} title={l.name}>
                {l.name}
              </span>
              <span className={s.seg}>
                <button className={s.segItem} data-on={r === 'out'} aria-pressed={r === 'out'} onClick={() => setRole(l.id, 'out')} title={`${l.name} swings away`}>
                  Out
                </button>
                <button className={s.segItem} data-on={r === 'in'} aria-pressed={r === 'in'} onClick={() => setRole(l.id, 'in')} title={`${l.name} swings in`}>
                  In
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      <button className={s.btn} onClick={keyNight} title="Keys the book's grade: the look on the screen before holds, then eases darker, punchier and richer by the time this screen arrives">
        Key a night grade
      </button>
    </>
  );
}

/* ================================================================ easing === */

/**
 * A curve, drawn and editable. Pass `match` (the curve of the travel a key plays
 * during) to offer "Match screen travel"; a key keeps following the travel
 * until you pick or drag a curve of its own.
 */
export function EaseEditor({ value, match, onChange }: { value: Easing; match?: Easing; onChange: (e: Easing, tag?: string) => void }) {
  const matching = value.id === 'travel';
  const shown = matching ? (match ?? EASE_TRAVEL) : value;
  const bz = bezierOf(shown);
  const b = bz ?? [0, 0, 1, 1];
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  const tag = useRef('');
  const W = 220, H = 140, P = 18;
  const X = (x: number) => P + x * (W - P * 2);
  const Y = (y: number) => H - P - y * (H - P * 2);
  const pts: string[] = [];
  for (let i = 0; i <= 80; i++) {
    const u = i / 80;
    pts.push(`${X(u).toFixed(1)},${Y(ease(shown, u)).toFixed(1)}`);
  }
  const move = (e: React.PointerEvent) => {
    if (drag.current == null) return;
    const r = svgRef.current!.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, ((e.clientX - r.left) * (W / r.width) - P) / (W - P * 2)));
    const y = Math.min(1.6, Math.max(-0.6, (H - P - (e.clientY - r.top) * (H / r.height)) / (H - P * 2)));
    const nb: [number, number, number, number] = [...b] as [number, number, number, number];
    nb[drag.current * 2] = Math.round(x * 1000) / 1000;
    nb[drag.current * 2 + 1] = Math.round(y * 1000) / 1000;
    onChange({ id: 'custom', bezier: nb }, tag.current);
  };
  const label = (e: Easing) => (e.id === 'custom' ? 'Custom curve' : (EASES.find((x) => x.id === e.id)?.label ?? e.id));
  return (
    <div className={s.easeEditor}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={s.easeSvg} onPointerMove={move} onPointerUp={() => (drag.current = null)}>
        <rect x={X(0)} y={Y(1)} width={X(1) - X(0)} height={Y(0) - Y(1)} className={s.easeBox} />
        {bz && (
          <>
            <line x1={X(0)} y1={Y(0)} x2={X(b[0])} y2={Y(b[1])} className={s.easeArm} />
            <line x1={X(1)} y1={Y(1)} x2={X(b[2])} y2={Y(b[3])} className={s.easeArm} />
          </>
        )}
        <polyline points={pts.join(' ')} className={s.easeCurve} />
        {bz &&
          ([0, 1] as const).map((h) => (
            <circle
              key={h}
              cx={X(b[h * 2])}
              cy={Y(b[h * 2 + 1])}
              r={6}
              className={s.easeKnob}
              onPointerDown={(e) => {
                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                drag.current = h;
                tag.current = uid('ease');
              }}
            />
          ))}
      </svg>
      <select className={s.select} value={value.id} onChange={(e) => onChange({ id: e.target.value as Easing['id'] })}>
        {match && <option value="travel">Match screen travel</option>}
        {EASES.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
        <option value="custom">Custom curve</option>
      </select>
      {matching && <span className={s.faint}>{label(shown)}</span>}
      {value.id === 'custom' && <span className={`${s.mono} ${s.faint}`}>cubic-bezier({b.join(', ')})</span>}
    </div>
  );
}

/* ================================================================== keys === */

function KeyPanel() {
  const st = useStudio.getState();
  const sel = st.selection;
  if (sel.kind !== 'key') return null;
  const layer = st.project.layers.find((l) => l.id === sel.layer);
  const key = layer?.tracks[sel.prop]?.find((k) => k.id === sel.key);
  if (!layer || !key) return <BookPanel />;
  const sc = key.screen ? st.project.screens.find((x) => x.id === key.screen) : null;
  return (
    <>
      <Section title={`${layer.name} · ${sel.prop}`}>
        <NumberField label="Value" value={key.v} step={sel.prop === 'scale' || sel.prop === 'opacity' ? 0.01 : 1} digits={sel.prop === 'scale' || sel.prop === 'opacity' ? 2 : 1} onChange={(v, tag) => st.updateKey(layer.id, sel.prop, key.id, { v }, tag ?? `kv-${key.id}`)} />
        {sc ? (
          <p className={s.hint}>Held on {sc.name}</p>
        ) : (
          <NumberField label="At" value={key.t ?? 0} step={0.02} digits={2} suffix="s" min={0} onChange={(v, tag) => st.updateKey(layer.id, sel.prop, key.id, { t: v }, tag ?? `kt-${key.id}`)} />
        )}
        <button className={s.btnGhost} onClick={() => st.select({ kind: 'layers', ids: [layer.id] })}>
          Back to the layer
        </button>
      </Section>
      <Section title="Easing into this key">
        <EaseEditor value={key.ease} match={keyEase(layer.tracks[sel.prop] ?? [], st.project.screens, key.id)} onChange={(e, tag) => st.updateKey(layer.id, sel.prop, key.id, { ease: e }, tag)} />
      </Section>
      <button className={s.btnDanger} onClick={() => st.removeKey(layer.id, sel.prop, key.id)}>
        <Trash2 size={13} /> Delete key
      </button>
    </>
  );
}

/** Several keys picked on the timeline: set their curve all at once. */
function KeysPanel({ refs }: { refs: KeyRef[] }) {
  const project = useStudio((st) => st.project);
  const st = useStudio.getState();
  const PROP_NAME: Record<Prop, string> = { x: 'X', y: 'Y', z: 'Depth', scale: 'Scale', rotation: 'Rotation', tiltX: 'Fold', tiltY: 'Turn', opacity: 'Opacity', reveal: 'Reveal' };
  const found = refs.flatMap((ref) => {
    const keys: (Key | LookKey)[] | undefined = ref.prop ? project.layers.find((l) => l.id === ref.owner)?.tracks[ref.prop] : looksOf(project, ref.owner);
    const k = keys?.find((x) => x.id === ref.key);
    return k && keys ? [{ ref, k, keys }] : [];
  });
  if (!found.length) return <BookPanel />;
  const same = (a: Easing, b: Easing) => JSON.stringify(a) === JSON.stringify(b);
  const first = found[0];
  const mixed = found.some((f) => !same(f.k.ease, first.k.ease));
  const matched = found.map((f) => keyEase(f.keys, project.screens, f.k.id));
  const ownTravels = !mixed && first.k.ease.id === 'travel' && matched.some((m) => !same(m, matched[0]));
  const rows = [
    ...new Set(
      found.map(({ ref }) => {
        const layer = ref.owner ? project.layers.find((l) => l.id === ref.owner)?.name : 'Book';
        return `${layer} · ${ref.prop ? PROP_NAME[ref.prop] : ref.owner ? 'Colour' : 'Grade'}`;
      }),
    ),
  ];
  const live = found.map((f) => f.ref);
  return (
    <>
      <Section title={`${found.length} keys`}>
        <p className={s.hint}>
          {rows.slice(0, 4).join(', ')}
          {rows.length > 4 ? ` and ${rows.length - 4} more` : ''}
        </p>
      </Section>
      <Section title="Easing into these keys">
        <EaseEditor value={first.k.ease} match={matched[0]} onChange={(e, tag) => st.updateKeys(live, () => ({ ease: e }), tag)} />
        {(mixed || ownTravels) && <p className={s.hint}>Curves differ; showing the first.</p>}
      </Section>
      <div className={s.row}>
        <button className={`${s.btnGhost} ${s.grow}`} onClick={() => st.select({ kind: 'none' })}>
          Deselect
        </button>
        <button className={s.btnDanger} onClick={() => st.removeKeys(live)}>
          <Trash2 size={13} /> Delete {found.length} keys
        </button>
      </div>
    </>
  );
}

/* ================================================================== book === */

function BookPanel() {
  const st = useStudio.getState();
  const p = st.project;
  const frameId = FRAMES.find((f) => f.w === p.frame.w && f.h === p.frame.h)?.id ?? 'custom';
  return (
    <>
      <Section title="Book">
        <input className={s.nameInput} value={p.name} onChange={(e) => st.edit((q) => ({ ...q, name: e.target.value }), 'bookname')} />
        <label className={s.fieldRow}>
          <span>Frame</span>
          <select
            className={s.select}
            value={frameId}
            onChange={(e) => {
              const f = FRAMES.find((x) => x.id === e.target.value);
              if (f) st.edit((q) => ({ ...q, frame: { w: f.w, h: f.h } }));
            }}
          >
            {FRAMES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
            {frameId === 'custom' && <option value="custom">Custom</option>}
          </select>
        </label>
        <NumberField
          label="Lens"
          value={p.focal}
          step={10}
          min={200}
          max={5000}
          suffix=""
          title="Focal distance. Shorter = wide angle: deeper parallax and a faster-feeling dive. Longer = flatter, like a telephoto."
          onChange={(v, tag) => st.edit((q) => ({ ...q, focal: v }), tag ?? 'focal')}
        />
        <span className={s.label}>Backdrop</span>
        <Swatches value={p.background} onChange={(c) => st.edit((q) => ({ ...q, background: c }), 'bg')} />
        <Slider label="Haze with depth" value={Math.round(p.haze * 100)} min={0} max={100} unit="%" onChange={(v) => st.edit((q) => ({ ...q, haze: v / 100 }), 'haze')} />
      </Section>
      {p.home && <HomeBookNote />}
      <ColourFolder owners={[null]} title="Colour grade" />
      <FinishFolder />
      <SampleReader />
    </>
  );
}
