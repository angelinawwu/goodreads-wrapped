"use client";

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronFirst,
  ChevronLast,
  Circle,
  FastForward,
  Hand,
  Pause,
  Play,
  Plus,
  Repeat,
} from "lucide-react";
import { ease, fmtTime, keyPoints, keyTime } from "./anim";
import {
  ANIMATABLE,
  duration,
  type Key,
  type LookKey,
  type Prop,
} from "./model";
import {
  selectedKeyRefs,
  selectedLayerIds,
  selectKeys,
  useStudio,
  type KeyRef,
  type LookOwner,
} from "./store";
import s from "./diorama.module.css";

const PROP_LABEL: Record<Prop, string> = {
  x: "X",
  y: "Y",
  z: "Depth",
  scale: "Scale",
  rotation: "Rotation",
  tiltX: "Fold",
  tiltY: "Turn",
  opacity: "Opacity",
  reveal: "Reveal",
};

/** A row of keys: one animated property of a layer, or the colour keys of a layer (or of the book, owner null). */
type Row =
  | { kind: "prop"; owner: string; name: string; prop: Prop; keys: Key[] }
  | { kind: "look"; owner: LookOwner; name: string; keys: LookKey[] };
const rowLabel = (r: Row) =>
  r.kind === "prop" ? PROP_LABEL[r.prop] : r.owner ? "Colour" : "Grade";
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
  const pps = useStudio((st) => st.timeline.pps); // px per second
  const setPps = (f: (v: number) => number) =>
    useStudio.setState((st) => ({
      timeline: { ...st.timeline, pps: f(st.timeline.pps) },
    }));
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = duration(project);
  const width = Math.max(total + 3, 8) * pps;
  const screens = project.screens;
  const selIds = selectedLayerIds(selection);
  const selKeys = new Set(selectedKeyRefs(selection).map((r) => r.key));
  const innerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);

  // Rows: the book's grade, then every animated property and colour of every layer, in story order
  // (by the screen each layer belongs to). The order never follows the selection, so rows stay put as you click.
  const rows = useMemo(() => {
    const out: Row[] = [];
    if (project.gradeKeys?.length)
      out.push({
        kind: "look",
        owner: null,
        name: "Book",
        keys: project.gradeKeys,
      });
    const at = new Map(screens.map((x, i) => [x.id, i]));
    const place = (screen: string | null) =>
      screen != null ? (at.get(screen) ?? screens.length) : screens.length;
    const order = project.layers
      .map((l, i) => ({ l, i }))
      .sort((a, b) => place(a.l.screen) - place(b.l.screen) || a.i - b.i);
    for (const { l } of order) {
      for (const p of ANIMATABLE) {
        const keys = l.tracks[p];
        if (keys?.length)
          out.push({ kind: "prop", owner: l.id, name: l.name, prop: p, keys });
      }
      if (l.looks?.length)
        out.push({ kind: "look", owner: l.id, name: l.name, keys: l.looks });
    }
    return out;
  }, [project.layers, project.gradeKeys, screens]);

  const toTime = (clientX: number) => {
    const r = scrollRef.current!.getBoundingClientRect();
    return (clientX - r.left + scrollRef.current!.scrollLeft - HEAD) / pps;
  };

  // Back where it was scrolled to, after being hidden (presenting) and shown again
  useLayoutEffect(() => {
    if (scrollRef.current)
      scrollRef.current.scrollLeft = useStudio.getState().timeline.scroll;
  }, []);

  // Keep the playhead in view while playing
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !playing) return;
    const x = HEAD + time * pps;
    if (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft + HEAD)
      el.scrollLeft = x - HEAD - 40;
  }, [time, playing, pps]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setPps((v) =>
        Math.min(600, Math.max(30, v * Math.exp(-e.deltaY * 0.01))),
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  /* ------------------------------------------------------------- drags */
  const drag = useRef<
    | { kind: "scrub" }
    /** Pressed on an empty keyframe lane: a click selects the row, a drag draws a box that selects keys (x, y relative to the tracks) */
    | {
        kind: "lane";
        row: Row;
        x: number;
        y: number;
        base: KeyRef[];
        moved: boolean;
      }
    | { kind: "screen"; id: string; x: number; t0: number; moved: boolean }
    | { kind: "hold"; id: string; x: number; h0: number }
    /** Dragging keys: the one grabbed and every other selected key with it. A click on one of several picks just it. */
    | {
        kind: "key";
        grab: string;
        refs: KeyRef[];
        t0s: Map<string, number>;
        x: number;
        t0: number;
        moved: boolean;
        collapse: KeyRef | null;
      }
    | null
  >(null);

  const onScrubDown = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { kind: "scrub" };
    st.setPlaying(false);
    st.setTime(snap(toTime(e.clientX), e.shiftKey));
  };

  /** Where a pointer is, relative to the scrolling tracks */
  const local = (e: { clientX: number; clientY: number }) => {
    const r = innerRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onLaneDown = (e: React.PointerEvent, row: Row) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const at = local(e);
    const add = e.shiftKey || e.metaKey || e.ctrlKey;
    drag.current = {
      kind: "lane",
      row,
      x: at.x,
      y: at.y,
      base: add ? selectedKeyRefs(useStudio.getState().selection) : [],
      moved: false,
    };
  };

  /** Every key's time, by id, for dragging several at once */
  const keyTimes = new Map<string, number>();
  for (const r of rows)
    for (const k of r.keys) keyTimes.set(k.id, keyTime(k, screens));

  const onKeyDown = (
    e: React.PointerEvent,
    r: Row,
    k: Key | LookKey,
    t: number,
  ) => {
    e.stopPropagation();
    const ref: KeyRef = {
      owner: r.owner,
      prop: r.kind === "prop" ? r.prop : null,
      key: k.id,
    };
    const cur = selectedKeyRefs(useStudio.getState().selection);
    const has = cur.some((x) => x.key === k.id);
    // ⇧ / ⌘ click adds the key to the selection, or takes it out
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      st.select(
        selectKeys(has ? cur.filter((x) => x.key !== k.id) : [...cur, ref]),
      );
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const group = has && cur.length > 1 ? cur : [ref];
    if (group.length === 1) st.select(selectKeys(group));
    const t0s = new Map(group.map((g) => [g.key, keyTimes.get(g.key) ?? 0]));
    drag.current = {
      kind: "key",
      grab: k.id,
      refs: group,
      t0s,
      x: e.clientX,
      t0: t,
      moved: false,
      collapse: group.length > 1 ? ref : null,
    };
  };

  /**
   * Snaps to screen edges, other keys and the playhead within 6px, nearest first
   * (⇧ to snap to tenths of a second instead). `skip` leaves out the keys being dragged.
   */
  const snap = (t: number, fine = false, skip?: Map<string, number>) => {
    if (fine) return Math.round(t * 10) / 10;
    const marks = screens.flatMap((x) => [x.t, x.t + x.hold]);
    for (const r of rows)
      for (const k of r.keys)
        if (!skip?.has(k.id)) marks.push(keyTime(k, screens));
    if (skip) marks.push(time);
    let best = t,
      gap = 6 / pps;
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
    if (d.kind === "scrub") st.setTime(snap(toTime(e.clientX), e.shiftKey));
    else if (d.kind === "lane") {
      const at = local(e);
      if (!d.moved && Math.hypot(at.x - d.x, at.y - d.y) < 4) return;
      d.moved = true;
      setBox({ x0: d.x, y0: d.y, x1: at.x, y1: at.y });
      // Every diamond the box touches, plus what was already picked when it started with ⇧ / ⌘
      const r = innerRef.current!.getBoundingClientRect();
      const L = r.left + Math.min(d.x, at.x),
        R = r.left + Math.max(d.x, at.x),
        T = r.top + Math.min(d.y, at.y),
        B = r.top + Math.max(d.y, at.y);
      const hits: KeyRef[] = [...d.base];
      for (const el of innerRef.current!.querySelectorAll<HTMLElement>(
        "[data-key]",
      )) {
        const b = el.getBoundingClientRect();
        if (b.right < L || b.left > R || b.bottom < T || b.top > B) continue;
        const key = el.dataset.key!;
        if (hits.some((h) => h.key === key)) continue;
        hits.push({
          owner: el.dataset.owner || null,
          prop: (el.dataset.prop || null) as Prop | null,
          key,
        });
      }
      st.select(
        hits.length
          ? selectKeys(hits)
          : d.row.owner
            ? { kind: "layers", ids: [d.row.owner] }
            : { kind: "none" },
      );
    } else if (d.kind === "screen") {
      const dt = (e.clientX - d.x) / pps;
      if (Math.abs(e.clientX - d.x) > 3) d.moved = true;
      if (d.moved)
        st.retime(d.id, Math.round((d.t0 + dt) * 20) / 20, `retime-${d.id}`);
    } else if (d.kind === "hold") {
      const h = Math.max(
        0,
        Math.round((d.h0 + (e.clientX - d.x) / pps) * 20) / 20,
      );
      const sc = screens.find((x) => x.id === d.id);
      const nx = sc ? screens[screens.indexOf(sc) + 1] : null;
      if (sc && (!nx || sc.t + h < nx.t - 0.1))
        st.updateScreen(d.id, { hold: h }, `hold-${d.id}`);
    } else if (d.kind === "key") {
      if (Math.abs(e.clientX - d.x) > 3) d.moved = true;
      if (!d.moved) return;
      // The grabbed key snaps; the rest keep their spacing to it, and none goes before 0
      const earliest = Math.min(...d.t0s.values());
      const dt = Math.max(
        -earliest,
        snap(d.t0 + (e.clientX - d.x) / pps, e.shiftKey, d.t0s) - d.t0,
      );
      // Dropped on a screen's start (it snaps there), a key becomes that screen's key again, held for its rest.
      // Anywhere else it stays where you put it, even inside a rest, so it never jumps away from the cursor.
      st.updateKeys(
        d.refs,
        (_, ref) => {
          const t = Math.max(0, (d.t0s.get(ref.key) ?? 0) + dt);
          const on = screens.find((x) => Math.abs(t - x.t) < 1e-3);
          return on
            ? { screen: on.id, t: undefined }
            : { t, screen: undefined };
        },
        `key-${d.grab}`,
      );
    }
  };
  const onUp = () => {
    const d = drag.current;
    // A click on a key (not a drag) also brings the playhead to it, so you see what you're editing
    if (d?.kind === "key" && !d.moved) {
      if (d.collapse) st.select(selectKeys([d.collapse]));
      st.setTime(d.t0);
    }
    // A click on an empty lane picks its layer (or the book) and leaves the playhead alone
    if (d?.kind === "lane" && !d.moved && !d.base.length)
      st.select(
        d.row.owner ? { kind: "layers", ids: [d.row.owner] } : { kind: "none" },
      );
    drag.current = null;
    setBox(null);
  };

  const end = screens.length
    ? screens[screens.length - 1].t + screens[screens.length - 1].hold
    : 0;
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
        <button
          className={s.iconBtn}
          onClick={goPrev}
          title="Previous screen (⇧←)"
        >
          <ChevronFirst size={15} />
        </button>
        <button
          className={s.playBtn}
          onClick={() => st.setPlaying(!playing)}
          title="Play / pause (Space)"
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <button className={s.iconBtn} onClick={goNext} title="Next screen (⇧→)">
          <ChevronLast size={15} />
        </button>
        <span className={s.timecode}>
          {fmtTime(time)} <span className={s.faint}>/ {fmtTime(end)}</span>
        </span>
        <button
          className={s.iconBtn}
          data-on={loop}
          onClick={() => st.set("loop", !loop)}
          title="Loop"
        >
          <Repeat size={14} />
        </button>
        <select
          className={s.select}
          value={speed}
          onChange={(e) => st.set("speed", Number(e.target.value))}
          title="Playback speed"
        >
          {[0.1, 0.25, 0.5, 1, 1.5, 2].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
        <span className={s.divider} />
        <button
          className={s.recBtn}
          data-on={record}
          onClick={() => st.set("record", !record)}
          title="Record: every edit sets a key at the playhead (R)"
        >
          <Circle size={10} fill="currentColor" />{" "}
          {record ? "Recording keys" : "Record"}
        </button>
        <div className={s.spacer} />
        <button
          className={s.btn}
          onClick={() =>
            st.addScreenAfter(st.restingScreen()?.id ?? null, selIds[0] ?? null)
          }
          title="Add the next screen (N)"
        >
          <Plus size={13} /> Screen
        </button>
      </div>

      <div
        ref={scrollRef}
        className={s.tracks}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onScroll={(e) => {
          const scroll = e.currentTarget.scrollLeft;
          useStudio.setState((st) => ({
            timeline: { ...st.timeline, scroll },
          }));
        }}
      >
        <div
          ref={innerRef}
          className={s.tracksInner}
          style={{ width: width + HEAD }}
        >
          {/* The ruler and the story stay pinned above the keyframe rows */}
          <div className={s.pinned}>
            {/* Ruler */}
            <div className={s.rulerRow}>
              <div className={s.trackHead} />
              <div
                className={s.ruler}
                style={{ width }}
                onPointerDown={onScrubDown}
              >
                {ticks.map((t) => (
                  <span
                    key={t}
                    className={s.tick}
                    data-major={Math.abs(t - Math.round(t)) < 1e-6}
                    style={{ transform: `translateX(${t * pps}px)` }}
                  >
                    {Math.abs(t - Math.round(t)) < 1e-6 ? `${t}s` : ""}
                  </span>
                ))}
                <span
                  className={s.playheadHandle}
                  style={{ transform: `translateX(${time * pps}px)` }}
                />
              </div>
            </div>

            {/* The story: screens and the travels between them */}
            <div className={s.trackRow} data-kind="story">
              <div className={s.trackHead}>
                <strong>Story</strong>
                <span className={s.faint}>{screens.length} screens</span>
              </div>
              <div
                className={s.lane}
                style={{ width }}
                onPointerDown={onScrubDown}
              >
                {screens.map((sc, i) => {
                  const nx = screens[i + 1];
                  const selected =
                    selection.kind === "screen" && selection.id === sc.id;
                  const travelSel =
                    selection.kind === "travel" && nx && selection.id === nx.id;
                  return (
                    <Fragment key={sc.id}>
                      <div
                        className={s.screenBlock}
                        data-on={selected}
                        style={{
                          transform: `translateX(${sc.t * pps}px)`,
                          width: Math.max(14, sc.hold * pps),
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          (e.currentTarget as Element).setPointerCapture(
                            e.pointerId,
                          );
                          st.select({ kind: "screen", id: sc.id });
                          if (e.detail >= 2) {
                            st.goToScreen(sc.id);
                            return;
                          }
                          drag.current = {
                            kind: "screen",
                            id: sc.id,
                            x: e.clientX,
                            t0: sc.t,
                            moved: false,
                          };
                        }}
                        onPointerUp={() => {
                          const d = drag.current;
                          if (d?.kind === "screen" && !d.moved)
                            st.goToScreen(sc.id);
                        }}
                        title={sc.name}
                      >
                        <span className={s.screenIdx}>{i + 1}</span>
                        <span className={s.screenName}>{sc.name}</span>
                        {sc.advance === "hold" && (
                          <Hand
                            size={10}
                            className={s.screenGate}
                            aria-label="Moves on with a press and hold"
                          />
                        )}
                        {sc.advance === "auto" && (
                          <FastForward
                            size={10}
                            className={s.screenGate}
                            aria-label="Moves on by itself"
                          />
                        )}
                        <span
                          className={s.holdGrip}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            (e.currentTarget as Element).setPointerCapture(
                              e.pointerId,
                            );
                            drag.current = {
                              kind: "hold",
                              id: sc.id,
                              x: e.clientX,
                              h0: sc.hold,
                            };
                          }}
                        />
                      </div>
                      {nx && (
                        <button
                          className={s.travel}
                          data-on={!!travelSel}
                          style={{
                            transform: `translateX(${(sc.t + sc.hold) * pps}px)`,
                            width: Math.max(8, (nx.t - sc.t - sc.hold) * pps),
                          }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            st.select({ kind: "travel", id: nx.id });
                          }}
                          title={`Travel to ${nx.name}`}
                        >
                          <EaseGlyph id={nx.id} />
                          <span className={s.travelLabel}>
                            {(nx.t - sc.t - sc.hold).toFixed(1)}s
                          </span>
                        </button>
                      )}
                    </Fragment>
                  );
                })}
                <span
                  className={s.playheadLine}
                  style={{ transform: `translateX(${time * pps}px)` }}
                />
              </div>
            </div>
          </div>

          {/* Keyframes */}
          {rows.map((r, i) => {
            const first = i === 0 || rows[i - 1].owner !== r.owner;
            const label = rowLabel(r);
            const picked = r.owner
              ? selIds.includes(r.owner)
              : selection.kind === "look" && selection.owner === null;
            // The stretches where the value is changing, drawn between keys
            const pts = keyPoints(r.keys as (Key | LookKey)[], screens, (k) =>
              "v" in k && typeof k.v === "number" ? k.v : 0,
            );
            return (
              <div
                key={`${r.owner}-${r.kind === "prop" ? r.prop : "look"}`}
                className={s.trackRow}
                data-first={first}
                data-look={r.kind === "look"}
                data-on={picked}
              >
                <div
                  className={s.trackHead}
                  onClick={() =>
                    st.select(
                      r.owner
                        ? { kind: "layers", ids: [r.owner] }
                        : { kind: "none" },
                    )
                  }
                  data-on={picked}
                >
                  {first ? (
                    <strong className={s.ellipsis}>{r.name}</strong>
                  ) : (
                    <span />
                  )}
                  <span className={s.faint}>{label}</span>
                </div>
                <div
                  className={s.lane}
                  style={{ width }}
                  onPointerDown={(e) => onLaneDown(e, r)}
                >
                  {pts.slice(1).map((b, j) => {
                    const a = pts[j];
                    if (b.t - a.t < 1e-3 || (r.kind === "prop" && a.v === b.v))
                      return null;
                    return (
                      <span
                        key={`span-${j}`}
                        className={s.keySpan}
                        style={{
                          transform: `translateX(${a.t * pps}px)`,
                          width: (b.t - a.t) * pps,
                        }}
                      />
                    );
                  })}
                  {r.keys.map((k: Key | LookKey) => {
                    const t = keyTime(k, screens);
                    const sc = k.screen
                      ? screens.find((x) => x.id === k.screen)
                      : null;
                    const on = selKeys.has(k.id);
                    const value =
                      r.kind === "prop" ? `= ${(k as Key).v.toFixed(2)}` : "";
                    return (
                      <Fragment key={k.id}>
                        {sc && sc.hold > 0 && (
                          <span
                            className={s.keyHold}
                            style={{
                              transform: `translateX(${t * pps}px)`,
                              width: sc.hold * pps,
                            }}
                          />
                        )}
                        <button
                          className={s.key}
                          data-on={on}
                          data-screen={!!sc}
                          style={{
                            transform: `translateX(${t * pps - 6}px) rotate(45deg)`,
                          }}
                          data-key={k.id}
                          data-owner={r.owner ?? ""}
                          data-prop={r.kind === "prop" ? r.prop : ""}
                          onPointerDown={(e) => onKeyDown(e, r, k, t)}
                          title={`${label} ${value}${sc ? `, held on ${sc.name}` : `, at ${t.toFixed(2)}s`}`}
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
                No keys yet. Press ◆ beside a property, or turn on Record.
              </div>
            </div>
          )}

          {box && (
            <div
              className={s.marquee}
              style={{
                left: Math.min(box.x0, box.x1),
                top: Math.min(box.y0, box.y1),
                width: Math.abs(box.x1 - box.x0),
                height: Math.abs(box.y1 - box.y0),
              }}
            />
          )}
          <div
            className={s.playhead}
            style={{ transform: `translateX(${HEAD + time * pps}px)` }}
          />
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
    pts.push(
      `${(u * 40).toFixed(1)},${(14 - ease(sc.travel.ease, u) * 12).toFixed(1)}`,
    );
  }
  return (
    <svg className={s.easeGlyph} viewBox="0 0 40 16" aria-hidden>
      <polyline points={pts.join(" ")} />
    </svg>
  );
}
