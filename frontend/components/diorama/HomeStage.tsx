"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { create } from "zustand";
import ImportSlot from "./ImportSlot";
import { slotOf, slotShowsAt } from "./home";
import type { HomeSlot, SlotState } from "./model";
import { useStudio } from "./store";
import type { Board } from "./world";
import h from "./home.module.css";

/** Which of the slot's states the studio shows: picked in its inspector, or stepped through in Present */
export const useSlotView = create<{ state: SlotState }>(() => ({
  state: "start",
}));
export const showSlotState = (state: SlotState) =>
  useSlotView.setState({ state });

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * The import slot over the screen view, on the home page's book only. While
 * editing it moves, resizes and turns like a layer; in Present its buttons
 * step through its states, as the page's would.
 */
export default function HomeStage({
  fit,
}: {
  fit: (rect: { w: number; h: number }) => Board;
}) {
  // Measured here rather than handed down: the pane changes size when Present starts
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setSize({ w: el.clientWidth, h: el.clientHeight }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useStudio((x) => x.board);
  const project = useStudio((x) => x.project);
  const present = useStudio((x) => x.present);
  const time = useStudio((x) => x.time);
  const selected = useStudio((x) => x.selection.kind === "slot");
  const state = useSlotView((x) => x.state);
  const frame = project.frame;
  const board = fit(size);
  const zoom = board.zoom;
  const frameRect = {
    x: size.w / 2 + board.x - (frame.w * zoom) / 2,
    y: size.h / 2 + board.y - (frame.h * zoom) / 2,
    w: frame.w * zoom,
    h: frame.h * zoom,
  };
  const slot = slotOf(project);
  const shows = slotShowsAt(project, time);
  const hidden = !project.home || !size.w || (present && !shows);

  const edit = (fn: (s: HomeSlot) => HomeSlot, tag: string) =>
    useStudio
      .getState()
      .edit(
        (p) =>
          p.home ? { ...p, home: { ...p.home, slot: fn(slotOf(p)) } } : p,
        tag,
      );

  const onBoxDown = (
    e: ReactPointerEvent<HTMLElement>,
    part: "move" | "resize" | "rotate",
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    useStudio.getState().select({ kind: "slot" });
    const layer = (e.currentTarget as HTMLElement)
      .closest("[data-slot-layer]")!
      .getBoundingClientRect();
    const start = slotOf(useStudio.getState().project);
    // The slot's centre on screen, and its axes (it may be turned)
    const cx = layer.left + start.x * frame.w * zoom;
    const cy = layer.top + start.y * frame.h * zoom;
    const a = (start.rotation * Math.PI) / 180;
    const x0 = e.clientX,
      y0 = e.clientY;
    const tag = `slot-${part}-${e.timeStamp}`;
    const move = (ev: PointerEvent) => {
      if (part === "move") {
        const dx = (ev.clientX - x0) / (frame.w * zoom);
        const dy = (ev.clientY - y0) / (frame.h * zoom);
        edit(
          (s) => ({ ...s, x: round(start.x + dx), y: round(start.y + dy) }),
          tag,
        );
      } else if (part === "resize") {
        // From the middle out, both sides at once, along the slot's own axes
        const px = ev.clientX - cx,
          py = ev.clientY - cy;
        const u = Math.abs(px * Math.cos(a) + py * Math.sin(a)) * 2;
        const v = Math.abs(-px * Math.sin(a) + py * Math.cos(a)) * 2;
        edit(
          (s) => ({
            ...s,
            w: round(Math.max(60, u / zoom) / frame.w),
            h: round(Math.max(40, v / zoom) / frame.h),
          }),
          tag,
        );
      } else {
        let deg =
          (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
        if (deg > 180) deg -= 360;
        // Snaps square within a few degrees; ⇧ turns in 15° steps
        deg = ev.shiftKey
          ? Math.round(deg / 15) * 15
          : Math.abs(deg) < 3
            ? 0
            : Math.round(deg * 10) / 10;
        edit((s) => ({ ...s, rotation: deg }), tag);
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div ref={hostRef} className={h.host}>
      {!hidden && (
        <div
          className={h.layer}
          data-slot-layer
          data-present={present || undefined}
          style={{
            transform: `translate(${frameRect.x}px, ${frameRect.y}px)`,
            width: frameRect.w,
            height: frameRect.h,
            left: 0,
            top: 0,
            opacity: shows ? 1 : 0.4,
          }}
          // Taps on the slot in Present are its own, not the book's
          onPointerDown={(e) => present && e.stopPropagation()}
          onPointerUp={(e) => present && e.stopPropagation()}
          onClick={(e) => present && e.stopPropagation()}
        >
          <ImportSlot
            slot={slot}
            state={state}
            frame={frame}
            zoom={zoom}
            editing={!present}
            selected={selected}
            onBoxDown={onBoxDown}
            onGo={() => showSlotState("exporting")}
            onQuiet={() => showSlotState("reading")}
            onChoose={() => showSlotState("reading")}
            onReopen={() => showSlotState("exporting")}
          />
        </div>
      )}
    </div>
  );
}
