'use client';

import { useRef, useState } from 'react';
import { Copy, Eye, EyeOff, Lock, LockOpen, Scissors, SlidersHorizontal, Trash2, Crosshair, Navigation } from 'lucide-react';
import { bezierOf, EASES, ease, keyAt, locate, poseAt } from './anim';
import { FRAMES, PAPER_SWATCHES, SOFTNESS, uid, type Easing, type Idle, type Key, type Layer, type Pivot, type Prop, type Screen } from './model';
import { atDistance } from './place';
import { eyeOf } from './Stage';
import { selectedLayerIds, useStudio } from './store';
import { Slider, Toggle } from './cut/CutTable';
import AdjustPanel from './Adjust';
import s from './diorama.module.css';

export default function Inspector() {
  const selection = useStudio((st) => st.selection);
  const project = useStudio((st) => st.project);
  useStudio((st) => st.time); // values follow the playhead
  const ids = selectedLayerIds(selection);
  const layers = project.layers.filter((l) => ids.includes(l.id));

  const adjust = useStudio((st) => st.adjust);
  useStudio((st) => st.reframe);
  let body: React.ReactNode;
  if (adjust) body = <AdjustPanel />;
  else if (selection.kind === 'key') body = <KeyPanel />;
  else if (selection.kind === 'travel') body = <TravelPanel id={selection.id} />;
  else if (selection.kind === 'screen') body = <ScreenPanel id={selection.id} />;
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

function Swatches({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className={s.swatches}>
      {PAPER_SWATCHES.map((c) => (
        <button key={c} className={s.swatch} data-on={c.toLowerCase() === value.toLowerCase()} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
      <label className={s.swatchCustom} title="Any colour">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className={s.section}>
      <h3 className={s.sectionTitle}>
        {title}
        {aside}
      </h3>
      {children}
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
const IDLES: Idle[] = ['none', 'sway', 'float', 'breathe', 'flutter', 'drift'];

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
        <div className={s.row}>
          {plateId && (
            <button className={s.btnWide} onClick={() => st.set('cut', { assetId: plateId, cutoutId: cutout?.id ?? null, layerId: layer.id })}>
              <Scissors size={13} /> {cutout ? 'Edit the cut' : 'Cut a piece from it'}
            </button>
          )}
          <AdjustButton active={!!layer.adjust} onClick={() => st.set('adjust', 'layers')} />
        </div>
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
          <div className={s.spacer} />
          <button className={s.iconBtn} onClick={() => st.removeLayers([layer.id])} title="Delete (⌫)">
            <Trash2 size={14} />
          </button>
        </div>
      </Section>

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
          title="How far from the camera you're looking through, in pages (1 = on the page, 2 = twice as far: half the parallax). Drag the label to push it back."
          onChange={(v, tag) => st.setLayerProps(layer.id, atDistance(layer, project, eye, time, v * F, keepSize), tag ?? `depth-${layer.id}`)}
          keyState={keyState('z')}
          onKey={() => st.toggleKey(layer.id, 'z')}
        />
        <Toggle label="Keep its size on screen when moving in depth" value={keepSize} onChange={setKeepSize} />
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
        {field('opacity', 'Opacity', { step: 0.01, digits: 2, min: 0, max: 1 })}
      </Section>

      <Section title="Paper">
        <Slider label="Die-cut margin" value={layer.border} min={0} max={60} onChange={(v) => st.updateLayer(layer.id, { border: v }, `border-${layer.id}`)} />
        {layer.border > 0 && <Swatches value={layer.borderColor} onChange={(c) => st.updateLayer(layer.id, { borderColor: c }, `bc-${layer.id}`)} />}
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
        {layer.source.kind === 'paper' && (
          <Swatches
            value={layer.source.color}
            onChange={(c) => st.updateLayer(layer.id, { source: { ...(layer.source as { kind: 'paper'; w: number; h: number; color: string }), color: c } }, `paper-${layer.id}`)}
          />
        )}
      </Section>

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
        {Object.keys(layer.tracks).length > 0 && (
          <button className={s.btnGhost} onClick={() => st.updateLayer(layer.id, { tracks: {}, ...pose })}>
            Clear its animation (keep it as it looks now)
          </button>
        )}
      </Section>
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
  { id: 'popup', label: 'Pop up', title: 'Lies flat, then stands up on its base as this screen arrives' },
  { id: 'fold', label: 'Fold away', title: 'Folds flat after this screen' },
  { id: 'slide-l', label: 'Slide in ←', title: 'Slides in from the left as this screen arrives' },
  { id: 'slide-r', label: 'Slide in →', title: 'Slides in from the right' },
  { id: 'rise', label: 'Rise', title: 'Rises up from below' },
  { id: 'fade', label: 'Fade in', title: 'Fades in as this screen arrives' },
  { id: 'door', label: 'Swing open', title: 'Swings open on its left hinge, like a door, after this screen' },
  { id: 'turn', label: 'Turn in', title: 'Turns to face you as this screen arrives' },
] as const;

/** Writes keys that play into (or out of) the screen the playhead rests on. */
function applyPreset(layer: Layer, id: (typeof PRESETS)[number]['id']) {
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
  const k = (p: Prop, from: number, to: number, out = false, ez: Easing = { id: 'out-quart' }) => {
    const keys: Key[] = (layer.tracks[p] ?? []).filter((x) => x.screen !== sc.id);
    if (out) {
      keys.push({ id: uid('k_'), screen: sc.id, v: from, ease: ez });
      keys.push({ id: uid('k_'), t: sc.t + sc.hold + Math.min(0.9, nx ? nx.t - sc.t - sc.hold : 0.9), v: to, ease: { id: 'in-out-cubic' } });
    } else {
      keys.push({ id: uid('k_'), t: arriveFrom, v: from, ease: { id: 'linear' } });
      keys.push({ id: uid('k_'), screen: sc.id, v: to, ease: ez });
    }
    return keys;
  };
  const tracks = { ...layer.tracks };
  const patch: Partial<Layer> = {};
  switch (id) {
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
      tracks.opacity = k('opacity', 0, pose.opacity, false, { id: 'ease' });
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

function MultiPanel({ layers }: { layers: Layer[] }) {
  const st = useStudio.getState();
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
    <Section title={`${layers.length} layers`}>
      <button className={s.btnWide} onClick={spread} title="Pushes them apart in depth without changing how this screen looks: instant parallax">
        Spread in depth
      </button>
      <AdjustButton wide active={layers.some((l) => !!l.adjust)} onClick={() => st.set('adjust', 'layers')} />
      <div className={s.grid2}>
        <button className={s.btn} onClick={() => st.duplicateLayers(layers.map((l) => l.id))}>
          Duplicate
        </button>
        <button className={s.btn} onClick={() => st.removeLayers(layers.map((l) => l.id))}>
          Delete
        </button>
      </div>
      <p className={s.hint}>Drag any of them on the screen to move them together. ⌥-scroll pushes them all deeper.</p>
    </Section>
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
            <p className={s.hint}>
              Or by eye: drag its arrows in 3D, drag the dashed “Next” frame on the screen before, or Explore (F) from here and press M.
            </p>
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
      </div>
      <EaseEditor value={to.travel.ease} onChange={(e, tag) => setTravel({ ease: e }, tag)} />
      <NumberField label="Twist" value={to.travel.twist} suffix="°" onChange={(v, tag) => setTravel({ twist: v }, tag ?? `twist-${id}`)} title="Rolls the camera on the way and back out, like turning a page" />
    </Section>
  );
}

/* ================================================================ easing === */

export function EaseEditor({ value, onChange }: { value: Easing; onChange: (e: Easing, tag?: string) => void }) {
  const b = bezierOf(value) ?? [0, 0, 1, 1];
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  const tag = useRef('');
  const W = 220, H = 140, P = 18;
  const X = (x: number) => P + x * (W - P * 2);
  const Y = (y: number) => H - P - y * (H - P * 2);
  const pts: string[] = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    pts.push(`${X(u).toFixed(1)},${Y(ease(value, u)).toFixed(1)}`);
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
  return (
    <div className={s.easeEditor}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={s.easeSvg} onPointerMove={move} onPointerUp={() => (drag.current = null)}>
        <rect x={X(0)} y={Y(1)} width={X(1) - X(0)} height={Y(0) - Y(1)} className={s.easeBox} />
        {value.id !== 'hold' && (
          <>
            <line x1={X(0)} y1={Y(0)} x2={X(b[0])} y2={Y(b[1])} className={s.easeArm} />
            <line x1={X(1)} y1={Y(1)} x2={X(b[2])} y2={Y(b[3])} className={s.easeArm} />
          </>
        )}
        <polyline points={pts.join(' ')} className={s.easeCurve} />
        {value.id !== 'hold' &&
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
        {EASES.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
        <option value="custom">Custom curve</option>
      </select>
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
          <p className={s.hint}>
            Held for all of <strong>{sc.name}</strong>. It moves with the screen when you retime it. Drag the diamond off the screen to pin it to a time instead.
          </p>
        ) : (
          <NumberField label="At" value={key.t ?? 0} step={0.02} digits={2} suffix="s" min={0} onChange={(v, tag) => st.updateKey(layer.id, sel.prop, key.id, { t: v }, tag ?? `kt-${key.id}`)} />
        )}
        <button className={s.btnGhost} onClick={() => st.select({ kind: 'layers', ids: [layer.id] })}>
          Back to the layer
        </button>
      </Section>
      <Section title="Easing into this key">
        <EaseEditor value={key.ease} onChange={(e, tag) => st.updateKey(layer.id, sel.prop, key.id, { ease: e }, tag)} />
      </Section>
      <button className={s.btnDanger} onClick={() => st.removeKey(layer.id, sel.prop, key.id)}>
        <Trash2 size={13} /> Delete key
      </button>
    </>
  );
}

/* ================================================================== book === */

function BookPanel() {
  const st = useStudio.getState();
  const p = st.project;
  const resting = st.restingScreen();
  const frameId = FRAMES.find((f) => f.w === p.frame.w && f.h === p.frame.h)?.id ?? 'custom';
  return (
    <>
      {resting && (
        <Section title="You're on">
          <button className={s.btnWide} onClick={() => st.select({ kind: 'screen', id: resting.id })}>
            {resting.name}: edit screen
          </button>
        </Section>
      )}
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
        <AdjustButton wide label="Colour grade" active={!!p.grade} onClick={() => st.set('adjust', 'book')} />
        <span className={s.label}>Backdrop</span>
        <Swatches value={p.background} onChange={(c) => st.edit((q) => ({ ...q, background: c }), 'bg')} />
        <Slider label="Haze with depth" value={Math.round(p.haze * 100)} min={0} max={100} unit="%" onChange={(v) => st.edit((q) => ({ ...q, haze: v / 100 }), 'haze')} />
      </Section>
      <Section title="Getting around">
        <dl className={s.keys}>
          <dt>Space</dt>
          <dd>Play / pause</dd>
          <dt>⇧ ← →</dt>
          <dd>Previous / next screen</dd>
          <dt>, .</dt>
          <dd>Step a frame</dd>
          <dt>F</dt>
          <dd>Explore: fly anywhere</dd>
          <dt>M</dt>
          <dd>Make this view a screen</dd>
          <dt>N</dt>
          <dd>Next screen (through the selection)</dd>
          <dt>⌥ scroll</dt>
          <dd>Push selection deeper, same size</dd>
          <dt>[ ]</dt>
          <dd>Selection back / forward</dd>
          <dt>K</dt>
          <dd>Key the selection where it is</dd>
          <dt>R</dt>
          <dd>Record keys as you edit</dd>
          <dt>1 2 3</dt>
          <dd>Screen · Split · 3D</dd>
          <dt>⇧ scroll</dt>
          <dd>Scrub time</dd>
          <dt>P</dt>
          <dd>Present</dd>
          <dt>C</dt>
          <dd>Adjust colour (selection, or the whole book)</dd>
          <dt>\</dt>
          <dd>Hold to compare without adjustments</dd>
          <dt>⌘V</dt>
          <dd>Paste an image or image link onto the screen</dd>
        </dl>
      </Section>
    </>
  );
}

/** Opens the colour adjustment panel. A dot shows when something is already adjusted. */
function AdjustButton({ onClick, active, wide, label = 'Adjust' }: { onClick: () => void; active: boolean; wide?: boolean; label?: string }) {
  return (
    <button className={wide ? s.btnWide : s.btn} onClick={onClick} title="Brightness, contrast, colour… (C)">
      <SlidersHorizontal size={13} /> {label}
      {active && <span className={s.adjustDot} />}
    </button>
  );
}
