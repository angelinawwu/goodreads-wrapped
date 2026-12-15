'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronFirst, ChevronLast, Circle, Pause, Play, Plus, Repeat } from 'lucide-react';
import { ease, fmtTime, keyPoints, keyTime } from './anim';
import { ANIMATABLE, duration, type Key, type LookKey, type Prop } from './model';
import { selectedLayerIds, useStudio, type LookOwner } from './store';
import s from './diorama.module.css';

const PROP_LABEL: Record<Prop, string> = { x: 'X', y: 'Y', z: 'Depth', scale: 'Scale', rotation: 'Rotation', tiltX: 'Fold', tiltY: 'Turn', opacity: 'Opacity' };

/** A row of keys: one animated property of a layer, or the colour keys of a layer (or of the book, owner null). */
type Row =
  | { kind: 'prop'; owner: string; name: string; prop: Prop; keys: Key[] }
  | { kind: 'look'; owner: LookOwner; name: string; keys: LookKey[] };
const rowLabel = (r: Row) => (r.kind === 'prop' ? PROP_LABEL[r.prop] : r.owner ? 'Colour' : 'Grade');
const HEAD = 168; // width of the track-name column

export default function Timeline() {
  const project = useStudio((st) => st.project);
  const time = useStudio((st) => st.time);
  const playing = useStudio((st) => st.playing);
  const loop = useStudio((st) => st.loop);
  const speed = useStudio((st) => st.speed);
  const record = useStudio((st) => st.record);
  const selection = useStudio((st) => st.selection);
  const st = useStudio.getState();
  const [pps, setPps] = useState(120); // px per second
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = duration(project);
  const width = Math.max(total + 3, 8) * pps;
  const screens = project.screens;
  const selIds = selectedLayerIds(selection);

  // Rows: the book's grade, then every animated property and colour of every layer, in story order
  // (by the screen each layer belongs to). The order never follows the selection, so rows stay put as you click.
  const rows = useMemo(() => {
    const out: Row[] = [];
    if (project.gradeKeys?.length) out.push({ kind: 'look', owner: null, name: 'Book', keys: project.gradeKeys });
    const at = new Map(screens.map((x, i) => [x.id, i]));
    const place = (screen: string | null) => (screen != null ? (at.get(screen) ?? screens.length) : screens.length);
    const order = project.layers.map((l, i) => ({ l, i })).sort((a, b) => place(a.l.screen) - place(b.l.screen) || a.i - b.i);
    for (const { l } of order) {
      for (const p of ANIMATABLE) {
        const keys = l.tracks[p];
        if (keys?.length) out.push({ kind: 'prop', owner: l.id, name: l.name, prop: p, keys });
      }
      if (l.looks?.length) out.push({ kind: 'look', owner: l.id, name: l.name, keys: l.looks });
    }
    return out;
  }, [project.layers, project.gradeKeys, screens]);

  const toTime = (clientX: number) => {
    const r = scrollRef.current!.getBoundingClientRect();
    return (clientX - r.left + scrollRef.current!.scrollLeft - HEAD) / pps;
  };

  // Keep the playhead in view while playing
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !playing) return;
    const x = HEAD + time * pps;
    if (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft + HEAD) el.scrollLeft = x - HEAD - 40;
  }, [time, playing, pps]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setPps((v) => Math.min(600, Math.max(30, v * Math.exp(-e.deltaY * 0.01))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  /* ------------------------------------------------------------- drags */
  const drag = useRef<
    | { kind: 'scrub' }
    /** Pressed on an empty keyframe lane: a click selects the row, a drag scrubs */
    | { kind: 'lane'; row: Row; x: number; moved: boolean }
    | { kind: 'screen'; id: string; x: number; t0: number; moved: boolean }
    | { kind: 'hold'; id: string; x: number; h0: number }
    | { kind: 'key'; row: Row; key: string; x: number; t0: number; moved: boolean }
    | null
  >(null);

  const onScrubDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { kind: 'scrub' };
    st.setPlaying(false);
    st.setTime(snap(toTime(e.clientX), e.shiftKey));
  };

  const onLaneDown = (e: React.PointerEvent, row: Row) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { kind: 'lane', row, x: e.clientX, moved: false };
  };

  /**
   * Snaps to screen edges, other keys and the playhead within 6px, nearest first
   * (⇧ to snap to tenths of a second instead). `skip` leaves out the key being dragged.
   */
  const snap = (t: number, fine = false, skip?: string) => {
    if (fine) return Math.round(t * 10) / 10;
    const marks = screens.flatMap((x) => [x.t, x.t + x.hold]);
    for (const r of rows) for (const k of r.keys) if (k.id !== skip) marks.push(keyTime(k, screens));
    if (skip) marks.push(time);
    let best = t, gap = 6 / pps;
    for (const m of marks) {
      const d = Math.abs(m - t);
      if (d < gap) {
        gap = d;
        best = m;
      }
    }
    return best;
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'scrub') st.setTime(snap(toTime(e.clientX), e.shiftKey));
    else if (d.kind === 'lane') {
      if (Math.abs(e.clientX - d.x) > 3 && !d.moved) {
        d.moved = true;
        st.setPlaying(false);
      }
      if (d.moved) st.setTime(snap(toTime(e.clientX), e.shiftKey));
    } else if (d.kind === 'screen') {
      const dt = (e.clientX - d.x) / pps;
      if (Math.abs(e.clientX - d.x) > 3) d.moved = true;
      if (d.moved) st.retime(d.id, Math.round((d.t0 + dt) * 20) / 20, `retime-${d.id}`);
    } else if (d.kind === 'hold') {
      const h = Math.max(0, Math.round((d.h0 + (e.clientX - d.x) / pps) * 20) / 20);
      const sc = screens.find((x) => x.id === d.id);
      const nx = sc ? screens[screens.indexOf(sc) + 1] : null;
      if (sc && (!nx || sc.t + h < nx.t - 0.1)) st.updateScreen(d.id, { hold: h }, `hold-${d.id}`);
    } else if (d.kind === 'key') {
      if (Math.abs(e.clientX - d.x) > 3) d.moved = true;
      if (!d.moved) return;
      const t = Math.max(0, snap(d.t0 + (e.clientX - d.x) / pps, e.shiftKey, d.key));
      // Dropped on a screen's start (it snaps there), it becomes that screen's key again, held for its rest.
      // Anywhere else it stays where you put it, even inside a rest, so it never jumps away from the cursor.
      const on = screens.find((x) => Math.abs(t - x.t) < 1e-3);
      const patch = on ? { screen: on.id, t: undefined } : { t, screen: undefined };
      if (d.row.kind === 'prop') st.updateKey(d.row.owner, d.row.prop, d.key, patch, `key-${d.key}`);
      else st.updateLookKey(d.row.owner, d.key, patch, `key-${d.key}`);
    }
  };
  const onUp = () => {
    const d = drag.current;
    // A click on a key (not a drag) also brings the playhead to it, so you see what you're editing
    if (d?.kind === 'key' && !d.moved) st.setTime(d.t0);
    // A click on an empty lane picks its layer (or the book) and leaves the playhead alone
    if (d?.kind === 'lane' && !d.moved) st.select(d.row.owner ? { kind: 'layers', ids: [d.row.owner] } : { kind: 'none' });
    drag.current = null;
  };

  const end = screens.length ? screens[screens.length - 1].t + screens[screens.length - 1].hold : 0;
  const ticks = [];
  const step = pps > 220 ? 0.25 : pps > 90 ? 0.5 : 1;
  for (let t = 0; t <= Math.max(total + 3, 8); t += step) ticks.push(t);

  const goPrev = () => {
    const prev = [...screens].reverse().find((x) => x.t < time - 0.01);
    if (prev) st.goToScreen(prev.id);
    else st.setTime(0);
  };
  const goNext = () => {
    const nx = screens.find((x) => x.t > time + 0.01);
    if (nx) st.goToScreen(nx.id);
  };

  return (
    <section className={s.timeline} aria-label="Timeline">
      <div className={s.transport}>
        <button className={s.iconBtn} onClick={goPrev} title="Previous screen (⇧←)">
          <ChevronFirst size={15} />
        </button>
        <button className={s.playBtn} onClick={() => st.setPlaying(!playing)} title="Play / pause (Space)">
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <button className={s.iconBtn} onClick={goNext} title="Next screen (⇧→)">
          <ChevronLast size={15} />
        </button>
        <span className={s.timecode}>
          {fmtTime(time)} <span className={s.faint}>/ {fmtTime(end)}</span>
        </span>
        <button className={s.iconBtn} data-on={loop} onClick={() => st.set('loop', !loop)} title="Loop">
          <Repeat size={14} />
        </button>
        <select className={s.select} value={speed} onChange={(e) => st.set('speed', Number(e.target.value))} title="Playback speed">
          {[0.1, 0.25, 0.5, 1, 1.5, 2].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <span className={s.divider} />
        <button className={s.recBtn} data-on={record} onClick={() => st.set('record', !record)} title="Record: every edit sets a key at the playhead (R)">
          <Circle size={10} fill="currentColor" /> {record ? 'Recording keys' : 'Record'}
        </button>
        <div className={s.spacer} />
        <span className={s.faint}>⌘-scroll to zoom</span>
        <button className={s.btn} onClick={() => st.addScreenAfter(st.restingScreen()?.id ?? null, selIds[0] ?? null)} title="Add the next screen (N)">
          <Plus size={13} /> Screen
        </button>
      </div>

      <div ref={scrollRef} className={s.tracks} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className={s.tracksInner} style={{ width: width + HEAD }}>
          {/* Ruler */}
          <div className={s.rulerRow}>
            <div className={s.trackHead} />
            <div className={s.ruler} style={{ width }} onPointerDown={onScrubDown}>
              {ticks.map((t) => (
                <span key={t} className={s.tick} data-major={Math.abs(t - Math.round(t)) < 1e-6} style={{ transform: `translateX(${t * pps}px)` }}>
                  {Math.abs(t - Math.round(t)) < 1e-6 ? `${t}s` : ''}
                </span>
              ))}
              <span className={s.playheadHandle} style={{ transform: `translateX(${time * pps}px)` }} />
            </div>
          </div>

          {/* The story: screens and the travels between them */}
          <div className={s.trackRow} data-kind="story">
            <div className={s.trackHead}>
              <strong>Story</strong>
              <span className={s.faint}>{screens.length} screens</span>
            </div>
            <div className={s.lane} style={{ width }} onPointerDown={onScrubDown}>
              {screens.map((sc, i) => {
                const nx = screens[i + 1];
                const selected = selection.kind === 'screen' && selection.id === sc.id;
                const travelSel = selection.kind === 'travel' && nx && selection.id === nx.id;
                return (
                  <Fragment key={sc.id}>
                    <div
                      className={s.screenBlock}
                      data-on={selected}
                      style={{ transform: `translateX(${sc.t * pps}px)`, width: Math.max(14, sc.hold * pps) }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (e.currentTarget as Element).setPointerCapture(e.pointerId);
                        st.select({ kind: 'screen', id: sc.id });
                        if (e.detail >= 2) {
                          st.goToScreen(sc.id);
                          return;
                        }
                        drag.current = { kind: 'screen', id: sc.id, x: e.clientX, t0: sc.t, moved: false };
                      }}
                      onPointerUp={() => {
                        const d = drag.current;
                        if (d?.kind === 'screen' && !d.moved) st.goToScreen(sc.id);
                      }}
                      title={`${sc.name}: click to go there · drag to retime · drag the right edge to rest longer`}
                    >
                      <span className={s.screenIdx}>{i + 1}</span>
                      <span className={s.screenName}>{sc.name}</span>
                      <span
                        className={s.holdGrip}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          (e.currentTarget as Element).setPointerCapture(e.pointerId);
                          drag.current = { kind: 'hold', id: sc.id, x: e.clientX, h0: sc.hold };
                        }}
                      />
                    </div>
                    {nx && (
                      <button
                        className={s.travel}
                        data-on={!!travelSel}
                        style={{ transform: `translateX(${(sc.t + sc.hold) * pps}px)`, width: Math.max(8, (nx.t - sc.t - sc.hold) * pps) }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          st.select({ kind: 'travel', id: nx.id });
                        }}
                        title={`Travel to ${nx.name}: ${(nx.t - sc.t - sc.hold).toFixed(2)}s · click to shape it`}
                      >
                        <EaseGlyph id={nx.id} />
                        <span className={s.travelLabel}>{(nx.t - sc.t - sc.hold).toFixed(1)}s</span>
                      </button>
                    )}
                  </Fragment>
                );
              })}
            </div>
          </div>

          {/* Keyframes */}
          {rows.map((r, i) => {
            const first = i === 0 || rows[i - 1].owner !== r.owner;
            const label = rowLabel(r);
            const picked = r.owner ? selIds.includes(r.owner) : selection.kind === 'look' && selection.owner === null;
            // The stretches where the value is changing, drawn between keys
            const pts = keyPoints(r.keys as (Key | LookKey)[], screens, (k) => ('v' in k && typeof k.v === 'number' ? k.v : 0));
            return (
              <div key={`${r.owner}-${r.kind === 'prop' ? r.prop : 'look'}`} className={s.trackRow} data-first={first} data-look={r.kind === 'look'} data-on={picked}>
                <div
                  className={s.trackHead}
                  onClick={() => st.select(r.owner ? { kind: 'layers', ids: [r.owner] } : { kind: 'none' })}
                  data-on={picked}
                >
                  {first ? <strong className={s.ellipsis}>{r.name}</strong> : <span />}
                  <span className={s.faint}>{label}</span>
                </div>
                <div className={s.lane} style={{ width }} onPointerDown={(e) => onLaneDown(e, r)} title="Click to pick this layer · drag to scrub">
                  {pts.slice(1).map((b, j) => {
                    const a = pts[j];
                    if (b.t - a.t < 1e-3 || (r.kind === 'prop' && a.v === b.v)) return null;
                    return <span key={`span-${j}`} className={s.keySpan} style={{ transform: `translateX(${a.t * pps}px)`, width: (b.t - a.t) * pps }} />;
                  })}
                  {r.keys.map((k: Key | LookKey) => {
                    const t = keyTime(k, screens);
                    const sc = k.screen ? screens.find((x) => x.id === k.screen) : null;
                    const on = (selection.kind === 'key' || selection.kind === 'look') && selection.key === k.id;
                    const value = r.kind === 'prop' ? `= ${(k as Key).v.toFixed(2)}` : '';
                    return (
                      <Fragment key={k.id}>
                        {sc && sc.hold > 0 && <span className={s.keyHold} style={{ transform: `translateX(${t * pps}px)`, width: sc.hold * pps }} />}
                        <button
                          className={s.key}
                          data-on={on}
                          data-screen={!!sc}
                          style={{ transform: `translateX(${t * pps - 6}px) rotate(45deg)` }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            (e.currentTarget as Element).setPointerCapture(e.pointerId);
                            st.select(r.kind === 'prop' ? { kind: 'key', layer: r.owner, prop: r.prop, key: k.id } : { kind: 'look', owner: r.owner, key: k.id });
                            drag.current = { kind: 'key', row: r, key: k.id, x: e.clientX, t0: t, moved: false };
                          }}
                          title={`${label} ${value}${sc ? `, held on ${sc.name}` : `, at ${t.toFixed(2)}s`}. Click to go there, drag to retime (drop on a screen's start to hold it there)`}
                        />
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!rows.length && (
            <div className={s.trackRow}>
              <div className={s.trackHead} />
              <div className={s.laneHint}>
                Layers ride the camera on their own. To move one between screens, select it and press ◆ beside a property in the inspector (or turn on Record and just move it). To change its colour over time, use Keyframes in its Colour folder.
              </div>
            </div>
          )}

          <div className={s.playhead} style={{ transform: `translateX(${HEAD + time * pps}px)` }} />
        </div>
      </div>
    </section>
  );
}

/** The travel's easing, drawn small. */
function EaseGlyph({ id }: { id: string }) {
  const sc = useStudio((st) => st.project.screens.find((x) => x.id === id));
  if (!sc) return null;
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    pts.push(`${(u * 40).toFixed(1)},${(14 - ease(sc.travel.ease, u) * 12).toFixed(1)}`);
  }
  return (
    <svg className={s.easeGlyph} viewBox="0 0 40 16" aria-hidden>
      <polyline points={pts.join(' ')} />
    </svg>
  );
}
