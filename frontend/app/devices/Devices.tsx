'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import book from '@/designs/diorama/p_9u4o5t4fpq.json';
import homeDesign from '@/designs/diorama/p_home.json';
import { skippedScreens } from '@/components/diorama/data';
import { fitReader } from '@/components/diorama/fitReader';
import { upgradeBook } from '@/components/diorama/link';
import { loadFaces } from '@/components/diorama/make';
import type { Project } from '@/components/diorama/model';
import {
  DEFAULT_RESPONSIVE,
  DEVICES,
  fitToDevice,
  frameFor,
  groupsOf,
  issuesFor,
  pinOf,
  toViewport,
  viewportOf,
  type Box,
  type Device,
  type Group,
  type Issue,
  type Pin,
  type Responsive,
} from '@/components/diorama/responsive';
import { storyAndTokens } from '@/lib/wrapped/story';
import { loadStats } from '@/lib/wrapped/store';
import type { WrappedStats } from '@/lib/wrapped/types';
import s from './devices.module.css';

/**
 * Dev only: the story as each common phone shows it, side by side, all on the
 * same screen. Every frame is the real /wrapped, sized to that phone's viewport
 * (in its browser, or full screen with its insets). Pick a group of layers on the
 * right to see where it lands and pin it to another edge or scale it another way;
 * the frames lay out again as you change it. Save writes designs/responsive.json,
 * and "Use in the live story" turns it on for everyone. Home shows the home page
 * the same way, laid out by the same pins.
 */

type Mode = 'browser' | 'full';
type Book = 'story' | 'home';
type FitMode = 'device' | 'design';
type Story = { jump: (i: number) => void; pause: (v: boolean, why?: 'user') => void };
type FrameWin = Window & { __story?: Story; __fit?: (r: Responsive) => void };
type BarCheck = { ok: boolean; why: string } | null;

const X_PINS: Pin['x'][] = ['left', 'center', 'right', 'relative'];
const Y_PINS: Pin['y'][] = ['top', 'center', 'bottom', 'relative'];
const SCALES: Pin['scale'][] = ['frame', 'width', 'height', 'cover', 'contain'];
const PIN_HELP: Record<string, string> = {
  relative: 'keeps its share of the frame',
  frame: 'grows with the frame, as designed',
  width: "grows with the frame's width",
  height: "grows with the frame's height",
  cover: 'grows until it fills the frame',
  contain: 'grows only as far as it still fits',
};

/** What sits in the top of a device's screen, CSS px */
function cutoutRect(d: Device): { x: number; y: number; w: number; h: number; r: number } | null {
  switch (d.cutout) {
    case 'island':
      return { x: d.w / 2 - 62, y: 11, w: 124, h: 36, r: 18 };
    case 'notch':
      return { x: d.w / 2 - 81, y: 0, w: 162, h: 32, r: 16 };
    case 'hole':
      return { x: d.w / 2 - 6, y: 10, w: 12, h: 12, r: 6 };
    default:
      return null;
  }
}

/** Whether a point on the screen is inside its rounded corners */
function onScreen(d: Device, x: number, y: number) {
  const r = d.radius;
  const cx = x < r ? r : x > d.w - r ? d.w - r : x;
  const cy = y < r ? r : y > d.h - r ? d.h - r : y;
  return Math.hypot(x - cx, y - cy) <= r + 0.5;
}

/** Reads where a frame drew its progress bars, and whether anything hides them */
function checkBar(frame: HTMLIFrameElement | null, d: Device, mode: Mode): BarCheck {
  const el = frame?.contentDocument?.querySelector('[data-progress]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const v = viewportOf(d, mode);
  if (r.top < 0 || r.left < 0 || r.right > v.w + 0.5 || r.bottom > v.h + 0.5) return { ok: false, why: 'runs off the screen' };
  if (mode === 'browser') return { ok: true, why: `${Math.round(r.top)}px from the top` };
  const c = cutoutRect(d);
  if (c && r.top < c.y + c.h && r.bottom > c.y && r.left < c.x + c.w && r.right > c.x) return { ok: false, why: `under the ${d.cutout}` };
  if (r.top < d.safe.top) return { ok: false, why: 'under the status bar' };
  if (![[r.left, r.top], [r.right, r.top], [r.left, r.bottom], [r.right, r.bottom]].every(([x, y]) => onScreen(d, x, y)))
    return { ok: false, why: 'clipped by a rounded corner' };
  return { ok: true, why: `${Math.round(r.top)}px from the top, clear of the ${d.cutout === 'none' ? 'status bar' : d.cutout}` };
}

/** Where a design-frame box shows on a letterboxed frame (the story as designed), CSS px */
function letterboxed(box: Box, design: { w: number; h: number }, v: { w: number; h: number }) {
  const z = Math.min(v.w / design.w, v.h / design.h);
  const ox = (v.w - design.w * z) / 2, oy = (v.h - design.h * z) / 2;
  return { left: ox + (box.x0 + design.w / 2) * z, top: oy + (box.y0 + design.h / 2) * z, width: (box.x1 - box.x0) * z, height: (box.y1 - box.y0) * z };
}

export default function Devices() {
  const [rules, setRules] = useState<Responsive>(DEFAULT_RESPONSIVE);
  const [saved, setSaved] = useState<string>('');
  const [readers, setReaders] = useState<Record<string, { stats: WrappedStats }> | null>(null);
  const [reader, setReader] = useState('');
  const [which, setWhich] = useState<Book>('story');
  const [mode, setMode] = useState<Mode>('browser');
  const [fit, setFit] = useState<FitMode>('device');
  const [height, setHeight] = useState(520);
  const [on, setOn] = useState<Set<string>>(() => new Set(DEVICES.filter((d) => d.id !== 'ipadmini').map((d) => d.id)));
  const [screenIndex, setScreenIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [bars, setBars] = useState<Record<string, BarCheck>>({});
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  /** Which screen each frame has been sent to, so a frame that loads late catches up */
  const sentTo = useRef(new Map<string, string>());

  useEffect(() => {
    fetch('/api/responsive')
      .then((r) => r.json())
      .then((r: Partial<Responsive>) => {
        const next = { ...DEFAULT_RESPONSIVE, ...r, pins: r.pins ?? {} };
        setRules(next);
        setSaved(JSON.stringify(next));
      })
      .catch(() => setSaved(JSON.stringify(DEFAULT_RESPONSIVE)));
    fetch('/dev-readers.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((all) => {
        setReaders(all);
        // A test reader by default when there's no story of the session's own
        if (all && !loadStats()) setReader(Object.keys(all).includes('typical') ? 'typical' : Object.keys(all)[0]);
      })
      .catch(() => setReaders(null));
  }, []);

  const stats = useMemo(() => (reader ? readers?.[reader]?.stats : loadStats()) ?? null, [reader, readers]);
  const tokens = useMemo(() => (stats ? storyAndTokens(stats).tokens : {}), [stats]);
  const project = useMemo(
    () => (which === 'home' ? upgradeBook(homeDesign as unknown as Project) : fitReader(upgradeBook(book as unknown as Project), tokens)),
    [tokens, which],
  );
  // Type is measured in the book's own faces, as the story measures it: nothing is grouped until they've loaded
  const [faces, setFaces] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all(project.layers.map((l) => (l.source.kind === 'text' ? loadFaces(l.source) : null))).then(() => alive && setFaces(true));
    return () => {
      alive = false;
    };
  }, [project]);
  const { alone, together } = rules;
  const groups = useMemo(() => (faces ? groupsOf(project, { alone, together }) : []), [project, faces, alone, together]);
  const sample = useMemo(() => ({ ...project.sample, ...tokens }), [project, tokens]);
  const skipped = useMemo(() => skippedScreens(project, sample), [project, sample]);
  const screens = project.screens;
  const screen = screens[screenIndex];
  const here = useMemo(() => groups.filter((g) => g.screen === screen?.id), [groups, screen]);
  const names = useMemo(() => new Map(project.layers.map((l) => [l.id, `${l.name}${l.source.kind === 'text' ? ' · type' : ''}`])), [project]);
  const devices = DEVICES.filter((d) => on.has(d.id));

  // Each device's layout and what's off on it, for the screen shown and the whole book
  const layouts = useMemo(
    () =>
      new Map(
        DEVICES.map((d) => {
          const v = viewportOf(d, mode);
          const fitted = fitToDevice(project, v, rules, groups);
          const issues = fit === 'device' ? issuesFor(project, fitted, v.safe.top).filter((i) => !skipped.has(i.screen)) : [];
          return [d.id, { v, fitted, issues }];
        }),
      ),
    [project, rules, groups, mode, fit, skipped],
  );

  // For poking at from the console
  useEffect(() => void Object.assign(window, { __layouts: layouts, __groups: groups }), [layouts, groups]);

  // Pins go to every frame as they change
  useEffect(() => {
    for (const f of frames.current.values()) (f.contentWindow as FrameWin | null)?.__fit?.(rules);
  }, [rules]);

  // Every frame on the screen picked: once a frame is ready, it's sent there and held still
  useEffect(() => {
    const tick = () => {
      const next: Record<string, BarCheck> = {};
      for (const d of devices) {
        const f = frames.current.get(d.id);
        const win = f?.contentWindow as FrameWin | null | undefined;
        // The home page has no screens to step through: it only takes the pins
        if (which === 'home') {
          if (win?.__fit && sentTo.current.get(d.id) !== 'home') {
            sentTo.current.set(d.id, 'home');
            win.__fit(rules);
          }
          continue;
        }
        const ready = !!f?.contentDocument?.querySelector('[data-progress]');
        if (win?.__story && ready && sentTo.current.get(d.id) !== `${screenIndex}`) {
          sentTo.current.set(d.id, `${screenIndex}`);
          win.__fit?.(rules);
          win.__story.jump(screenIndex);
          win.__story.pause(true, 'user');
        }
        next[d.id] = checkBar(f ?? null, d, mode);
      }
      setBars((b) => (JSON.stringify(b) === JSON.stringify(next) ? b : next));
    };
    tick();
    const id = window.setInterval(tick, 400);
    return () => window.clearInterval(id);
  }, [devices, screenIndex, rules, mode, which]);

  const go = useCallback(
    (by: number) => {
      let i = screenIndex;
      do i += by;
      while (i >= 0 && i < screens.length && skipped.has(screens[i].id));
      if (i >= 0 && i < screens.length) {
        setScreenIndex(i);
        setSelected(null);
      }
    },
    [screenIndex, screens, skipped],
  );

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return;
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go]);

  /** Sets one part of a group's pin on all its layers; the auto value clears it */
  const setPin = (g: Group, part: keyof Pin, value: string) => {
    setRules((r) => {
      const pins = { ...r.pins };
      for (const id of g.layers) {
        const p: Partial<Pin> = { ...pins[id] };
        if (g.auto[part] === value) delete p[part];
        else (p as Record<string, string>)[part] = value;
        if (Object.keys(p).length) pins[id] = p;
        else delete pins[id];
      }
      return { ...r, pins };
    });
  };
  const resetGroup = (g: Group) =>
    setRules((r) => {
      const pins = { ...r.pins };
      for (const id of g.layers) delete pins[id];
      return { ...r, pins };
    });

  const save = async () => {
    const res = await fetch('/api/responsive', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rules) });
    if (res.ok) setSaved(JSON.stringify(rules));
  };
  const dirty = saved !== '' && saved !== JSON.stringify(rules);

  const src = (d: Device) => {
    const v = viewportOf(d, mode);
    const q = new URLSearchParams({ device: d.id, safe: `${v.safe.top},${v.safe.bottom},0`, fit });
    if (which === 'home') return `/?${q}`;
    if (reader) q.set('play', reader);
    return `/wrapped?${q}`;
  };

  const issuesHere = (id: string) => layouts.get(id)?.issues.filter((i) => i.screen === screen?.id) ?? [];
  const byGroup = new Map<string, { device: Device; issue: Issue }[]>();
  for (const d of devices) for (const issue of issuesHere(d.id)) byGroup.set(issue.group, [...(byGroup.get(issue.group) ?? []), { device: d, issue }]);

  return (
    <div className={s.root}>
      <header className={s.bar}>
        <strong className={s.title}>Devices</strong>
        <Segmented
          value={which}
          options={[
            ['story', 'Story'],
            ['home', 'Home'],
          ]}
          onChange={(v) => (setWhich(v as Book), setScreenIndex(0), setSelected(null), setFaces(false))}
        />
        <label className={s.field} hidden={which === 'home'}>
          Reader
          <select value={reader} onChange={(e) => setReader(e.target.value)}>
            <option value="">This session’s story</option>
            {readers && Object.keys(readers).map((id) => <option key={id}>{id}</option>)}
          </select>
        </label>
        <div className={s.stepper}>
          <button type="button" onClick={() => go(-1)} aria-label="Previous screen">
            ←
          </button>
          <select value={screenIndex} onChange={(e) => (setScreenIndex(Number(e.target.value)), setSelected(null))}>
            {screens.map((sc, i) => (
              <option key={sc.id} value={i} disabled={skipped.has(sc.id)}>
                {i + 1}. {sc.name}
                {skipped.has(sc.id) ? ' (skipped for this reader)' : ''}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => go(1)} aria-label="Next screen">
            →
          </button>
        </div>
        <Segmented
          value={mode}
          options={[
            ['browser', 'In the browser'],
            ['full', 'Full screen'],
          ]}
          onChange={(v) => setMode(v as Mode)}
        />
        <Segmented
          value={fit}
          options={[
            ['device', 'Fit each phone'],
            ['design', 'As designed'],
          ]}
          onChange={(v) => setFit(v as FitMode)}
        />
        <label className={s.field} title="How much of the design's height a short phone may crop before the frame widens instead">
          Crop up to {Math.round(rules.maxCrop * 100)}%
          <input type="range" min={0} max={0.3} step={0.01} value={rules.maxCrop} onChange={(e) => setRules((r) => ({ ...r, maxCrop: Number(e.target.value) }))} />
        </label>
        <label className={s.field}>
          Size
          <input type="range" min={320} max={820} step={10} value={height} onChange={(e) => setHeight(Number(e.target.value))} />
        </label>
        <span className={s.spacer} />
        <label className={s.check} title="Plays the story full screen with these pins for every reader, once saved">
          <input type="checkbox" checked={rules.enabled} onChange={(e) => setRules((r) => ({ ...r, enabled: e.target.checked }))} />
          Use in the live story
        </label>
        <button type="button" className={s.save} onClick={save} disabled={!dirty}>
          {dirty ? 'Save' : 'Saved'}
        </button>
      </header>

      <div className={s.devicesBar}>
        {DEVICES.map((d) => (
          <label key={d.id} className={s.chip} data-on={on.has(d.id)}>
            <input
              type="checkbox"
              checked={on.has(d.id)}
              onChange={() =>
                setOn((o) => {
                  const n = new Set(o);
                  if (n.has(d.id)) n.delete(d.id);
                  else n.add(d.id);
                  return n;
                })
              }
            />
            {d.label}
          </label>
        ))}
        {!readers && <span className={s.hint}>No test readers: run npm run story:check -- --dump public/dev-readers.json</span>}
      </div>

      <main className={s.main}>
        <section className={s.grid} onClick={() => setSelected(null)}>
          {devices.map((d) => {
            const layout = layouts.get(d.id)!;
            const { v } = layout;
            const k = height / (mode === 'full' ? d.h : v.h);
            const group = here.find((g) => g.id === selected);
            const box = group && (fit === 'device' ? layout.fitted.boxes.get(group.id) : group.box);
            const rect = box && (fit === 'device' ? toViewport(box, layout.fitted.fit) : letterboxed(box, project.frame, v));
            const bar = bars[d.id];
            const n = issuesHere(d.id).length;
            const frame = frameFor(project.frame, v, rules.maxCrop).frame;
            const c = cutoutRect(d);
            return (
              <figure key={d.id} className={s.card}>
                <div
                  className={s.device}
                  data-mode={mode}
                  style={{ width: v.w * k, height: v.h * k, borderRadius: mode === 'full' ? d.radius * k : 4 * k }}
                >
                  <iframe
                    key={src(d)}
                    ref={(el) => {
                      if (el) frames.current.set(d.id, el);
                      else frames.current.delete(d.id);
                    }}
                    src={src(d)}
                    title={d.label}
                    className={s.frame}
                    style={{ width: v.w, height: v.h, transform: `scale(${k})` }}
                    onLoad={() => sentTo.current.delete(d.id)}
                  />
                  {rect && (
                    <div
                      className={s.outline}
                      style={{ left: rect.left * k, top: rect.top * k, width: rect.width * k, height: rect.height * k }}
                      aria-hidden
                    />
                  )}
                  {mode === 'full' && c && (
                    <span className={s.cutout} style={{ left: c.x * k, top: c.y * k, width: c.w * k, height: c.h * k, borderRadius: d.cutout === 'notch' ? `0 0 ${c.r * k}px ${c.r * k}px` : c.r * k }} aria-hidden />
                  )}
                  {mode === 'full' && d.safe.bottom > 0 && <span className={s.homeBar} style={{ bottom: 8 * k, width: 134 * k, height: 5 * k }} aria-hidden />}
                </div>
                <figcaption className={s.caption}>
                  <span className={s.name}>{d.label}</span>
                  <span className={s.dims}>
                    {v.w} × {v.h}
                    {fit === 'device' && ` · frame ${Math.round(frame.w)} × ${Math.round(frame.h)}`}
                  </span>
                  <span className={s.badges}>
                    {which === 'story' && (
                      <span className={s.badge} data-ok={bar ? bar.ok : undefined} title={bar?.why ?? 'Loading…'}>
                        {bar ? (bar.ok ? 'Bar clear' : `Bar ${bar.why}`) : 'Loading…'}
                      </span>
                    )}
                    {fit === 'device' && (
                      <span className={s.badge} data-ok={n === 0} title={`${layout.issues.length} in the whole story for this reader`}>
                        {n ? `${n} issue${n > 1 ? 's' : ''} here` : 'Nothing clipped'}
                      </span>
                    )}
                  </span>
                </figcaption>
              </figure>
            );
          })}
        </section>

        <aside className={s.inspector}>
          <h2 className={s.heading}>
            {screen?.name} <span className={s.dim}>· {here.length} groups</span>
          </h2>
          <p className={s.note}>
            Layers that touch move together. Each group is pinned where the design suggests; change it here, and every phone lays out again.
            {fit === 'design' && ' (Pins only show in “Fit each phone”.)'}
          </p>
          <ul className={s.groups}>
            {here.map((g) => {
              const pin = pinOf(g, rules);
              const custom = g.layers.some((id) => rules.pins[id] && Object.keys(rules.pins[id]).length);
              const problems = byGroup.get(g.id) ?? [];
              return (
                <li key={g.id} className={s.group} data-selected={selected === g.id} onClick={() => setSelected(g.id === selected ? null : g.id)}>
                  <div className={s.groupHead}>
                    <span className={s.groupName}>{g.layers.map((id) => names.get(id)).join(', ')}</span>
                    {custom && (
                      <button type="button" className={s.reset} onClick={(e) => (e.stopPropagation(), resetGroup(g))}>
                        Auto
                      </button>
                    )}
                  </div>
                  <span className={s.why}>
                    Auto: {g.auto.x} · {g.auto.y} · {g.auto.scale} ({g.why})
                  </span>
                  <div className={s.controls} onClick={(e) => e.stopPropagation()}>
                    <PinRow label="Across" values={X_PINS} value={pin.x} auto={g.auto.x} onChange={(v) => setPin(g, 'x', v)} />
                    <PinRow label="Down" values={Y_PINS} value={pin.y} auto={g.auto.y} onChange={(v) => setPin(g, 'y', v)} />
                    <PinRow label="Scale" values={SCALES} value={pin.scale} auto={g.auto.scale} onChange={(v) => setPin(g, 'scale', v)} />
                  </div>
                  {problems.length > 0 && (
                    <ul className={s.problems}>
                      {problems.map(({ device, issue }) => (
                        <li key={device.id + issue.kind}>
                          {device.label}: {issue.text}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </aside>
      </main>
    </div>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className={s.segmented} role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} data-on={value === v} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function PinRow<T extends string>({ label, values, value, auto, onChange }: { label: string; values: T[]; value: T; auto: T; onChange: (v: T) => void }) {
  return (
    <div className={s.pinRow}>
      <span className={s.pinLabel}>{label}</span>
      <div className={s.pinOptions}>
        {values.map((v) => (
          <button key={v} type="button" data-on={value === v} data-auto={auto === v} title={PIN_HELP[v] ?? `keeps its distance from the ${v}`} onClick={() => onChange(v)}>
            {v}
          </button>
        ))}
      </div>
    </div>
  );
}
