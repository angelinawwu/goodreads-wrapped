'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import homeDesign from '@/designs/diorama/p_home.json';
import pins from '@/designs/responsive.json';
import { fontCss, fontVariables } from '../cutout/fonts';
import type { GuideStep, StartPhase } from '@/components/wrapped26/Start26';
import { cameraAt } from './anim';
import { buildPiece, loadPlates } from './assets';
import { devFit } from './devDevice';
import { PASTE_LINK, slotOf, TOUCH_COPY } from './home';
import ImportSlot from './ImportSlot';
import { upgradeBook } from './link';
import { loadFaces } from './make';
import type { HomeSlot, Project, SlotState } from './model';
import { fitToDevice, groupsOf, type Fit, type Responsive } from './responsive';
import { createLookDrag } from './useLookDrag';
import { World } from './world';
import h from './home.module.css';

type Props = {
  phase: StartPhase;
  profile: string;
  onProfile: (v: string) => void;
  onSubmit: () => void;
  onChooseFile: () => void;
  dragging: boolean;
  step: GuideStep;
  onStep: (step: GuideStep) => void;
  onOpenGoodreads: () => void;
  /** Goodreads' export page, which the Go and Reopen links open in a new tab */
  exportUrl: string;
  back: boolean;
  /** A phone or tablet: tap, not click, and no file to drop */
  touch?: boolean;
  top?: ReactNode;
  fine: ReactNode;
};

const PRELOAD_CAP = 6000;

/**
 * Where the slot sits on a frame laid out for the phone, as shares of the design
 * frame (what ImportSlot places by): it keeps its distance from the bottom, as
 * designed, and its place across from the middle.
 */
function slotOnFit(slot: HomeSlot, design: { w: number; h: number }, fit: Fit | null): HomeSlot {
  if (!fit) return slot;
  const x = (slot.x - 0.5) * design.w;
  const y = fit.frame.h / 2 - (1 - slot.y) * design.h;
  return { ...slot, x: (x + fit.frame.w / 2) / design.w, y: (y + fit.frame.h / 2) / design.h };
}

/**
 * The homepage designed in Diorama Studio (designs/diorama/p_home.json),
 * rendered live with Three.js parallax and the interactive ImportSlot overlay
 * for /make. Dragging anywhere outside the slot tilts the diorama in 3D.
 */
export default function HomeBook({
  phase,
  profile,
  onProfile,
  onSubmit,
  onChooseFile,
  dragging,
  step,
  onStep,
  onOpenGoodreads,
  exportUrl,
  back,
  touch = false,
  top,
  fine,
}: Props) {
  const project = useMemo(() => upgradeBook(homeDesign as unknown as Project), []);
  const slot = useMemo(() => {
    const designed = slotOf(project);
    return touch ? { ...designed, copy: { ...designed.copy, ...TOUCH_COPY } } : designed;
  }, [project, touch]);
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ready, setReady] = useState(false);
  const [looking, setLooking] = useState(false);
  const lookRef = useRef<ReturnType<typeof createLookDrag> | null>(null);
  // Laid out for the phone's shape with the story's pins (designs/responsive.json), once they're turned on
  const [responsive] = useState(() => devFit(pins as Responsive));
  const fitOn = responsive.enabled;
  const rulesRef = useRef({ rules: responsive, version: 0 });
  const [fit, setFit] = useState<Fit | null>(null);

  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const world = new World(canvas);
    const look = createLookDrag(() => setLooking(true), project.frame.w);
    lookRef.current = look;
    let raf = 0;
    let last = performance.now();
    let idle = 0;
    let curSize = { w: 0, h: 0 };
    let alive = true;
    let fitted = -1;
    let zoom = 1;
    // Dev only: /devices sends pins as they change
    if (process.env.NODE_ENV !== 'production')
      Object.assign(window, { __fit: (r: Responsive) => (rulesRef.current = { rules: r, version: rulesRef.current.version + 1 }) });

    const screen0 = project.screens[0];
    const t0 = screen0 ? screen0.t + screen0.hold : 0;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      idle += dt;
      const el = frameRef.current;
      if (!el) return;
      const w = el.clientWidth;
      const hgt = el.clientHeight;
      if (!w || !hgt) return;
      const rules = rulesRef.current;
      if (w !== curSize.w || hgt !== curSize.h || rules.version !== fitted) {
        curSize = { w, h: hgt };
        fitted = rules.version;
        world.setSize(w, hgt, Math.min(2, window.devicePixelRatio || 1));
        if (fitOn) {
          const f = fitToDevice(project, { w, h: hgt }, rules.rules, groupsOf(project, rules.rules));
          world.sync(f.project);
          zoom = f.fit.zoom;
          setFit((was) => (JSON.stringify(was) === JSON.stringify(f.fit) ? was : f.fit));
        } else zoom = w / project.frame.w;
      }
      const pane = { x: 0, y: 0, w, h: hgt };
      const board = { zoom, x: 0, y: 0 };
      const eye = cameraAt(project, t0);
      look.setScale(1 / zoom);
      const { yaw, pitch } = look.step(dt);
      world.setLookOffset(yaw, pitch);
      world.pose(t0, eye, [], true, idle);
      world.aimScreen(eye, pane, board);
      world.render('screen', pane, hgt, { showHelpers: false, eye, gizmoOn: false });
      world.finish(pane, hgt);
    };

    (async () => {
      // Type is measured in its own faces before anything is laid out by it
      await Promise.all([
        loadPlates().catch(() => []),
        ...(fitOn ? project.layers.map((l) => (l.source.kind === 'text' ? loadFaces(l.source).catch(() => null) : null)) : []),
      ]);
      if (!alive) return;
      world.sync(project);
      const pieces = Promise.all(project.layers.map((l) => buildPiece(l, project).catch(() => null)));
      await Promise.race([pieces, new Promise((r) => setTimeout(r, PRELOAD_CAP))]);
      if (!alive) return;
      setReady(true);
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      look.dispose();
      world.dispose();
    };
  }, [project, fitOn]);

  const zoom = fit ? fit.zoom : size.w ? size.w / project.frame.w : 1;
  const placed = slotOnFit(slot, project.frame, fit);

  // Map real /make state onto ImportSlot's designed states
  let slotState: SlotState = 'start';
  let note: ReactNode = undefined;
  if (dragging) {
    slotState = 'drop';
  } else if (phase.name === 'fetching') {
    slotState = 'reading';
    note = phase.count > 0 ? `${phase.count} books so far` : undefined;
  } else if (phase.name === 'building') {
    slotState = 'reading';
    note =
      phase.shelved < phase.total
        ? `Shelving ${phase.shelved + 1} of ${phase.total}${phase.current ? ` · ${phase.current}` : ''}`
        : `All ${phase.total} books shelved.`;
  } else if (step === 'exporting') {
    slotState = 'exporting';
    note = phase.error ? (
      phase.error
    ) : back ? (
      // A phone's export opens in a viewer, which doesn't save it
      touch ? 'Welcome back! Save the export to Files if you haven’t, then select it.' : 'Welcome back — choose the .csv file you downloaded.'
    ) : undefined;
  } else if (phase.error) {
    note = phase.error;
  }

  const ratio = project.frame.w / project.frame.h;

  return (
    <main className={`${h.pageRoot} phone-shell ${fontVariables}`} style={{ background: project.background }}>
      <h1 className="sr-only">Goodreads Wrapped 2026</h1>
      <div
        ref={frameRef}
        className={`${h.pageFrame} phone-screen`}
        data-dragging={looking || undefined}
        data-fit={fitOn ? 'device' : undefined}
        style={{ ...(fitOn ? {} : { aspectRatio: `${project.frame.w} / ${project.frame.h}` }), ['--frame-ratio' as string]: ratio }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          lookRef.current?.down(e.pointerId, e.clientX, e.clientY);
        }}
        onPointerMove={(e) => lookRef.current?.move(e.pointerId, e.clientX, e.clientY)}
        onPointerUp={(e) => {
          if (lookRef.current?.up(e.pointerId)) setLooking(false);
        }}
        onPointerCancel={() => {
          lookRef.current?.cancel();
          setLooking(false);
        }}
      >
        <canvas ref={canvasRef} className={h.pageCanvas} aria-hidden />
        {top && (
          <div
            className={h.pageTop}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
          >
            {top}
          </div>
        )}
        {size.w > 0 && ready && (
          <div
            className={h.pageSlotWrap}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
          >
            {step === 'profile' && phase.name === 'idle' && !dragging ? (
              <div
                className={h.slot}
                style={{
                  left: placed.x * project.frame.w * zoom,
                  top: placed.y * project.frame.h * zoom,
                  width: slot.w * project.frame.w,
                  height: slot.h * project.frame.h,
                  transform: `translate(-50%, -50%) scale(${zoom}) rotate(${slot.rotation}deg)`,
                  background: slot.paper || 'transparent',
                  borderRadius: slot.radius,
                  padding: slot.pad,
                  color: slot.ink,
                  textAlign: slot.align,
                  alignItems: slot.align === 'center' ? 'center' : 'flex-start',
                  boxShadow:
                    slot.paper && slot.shadow
                      ? `0 ${2 * slot.shadow}px 0 rgba(0,0,0,${0.22 * slot.shadow}), 0 ${10 * slot.shadow}px ${22 * slot.shadow}px rgba(0,0,0,${0.32 * slot.shadow})`
                      : 'none',
                  '--slot-body': fontCss(slot.bodyFont),
                  '--slot-body-size': `${slot.bodySize}px`,
                  '--slot-button': slot.button,
                  '--slot-button-ink': slot.buttonInk,
                  '--slot-ink': slot.ink,
                } as React.CSSProperties}
              >
                <form
                  className={h.profileForm}
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSubmit();
                  }}
                >
                  <p className={h.big} style={{ fontFamily: fontCss(slot.font), fontSize: slot.size, fontWeight: slot.weight }}>
                    Paste your profile
                  </p>
                  {phase.error && (
                    <p role="alert" className={h.small}>
                      {phase.error}
                    </p>
                  )}
                  <input
                    type="text"
                    value={profile}
                    onChange={(e) => onProfile(e.target.value)}
                    placeholder="goodreads.com/user/show/..."
                    className={h.profileInput}
                    aria-label="Goodreads profile link or username"
                  />
                  <div className={h.actions}>
                    <button type="submit" className={h.go}>
                      Make my Wrapped
                    </button>
                    <button type="button" className={h.quiet} onClick={() => onStep('start')}>
                      Back
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <ImportSlot
                slot={placed}
                state={slotState}
                frame={project.frame}
                zoom={zoom}
                note={note}
                onGo={onOpenGoodreads}
                onQuiet={onChooseFile}
                onChoose={onChooseFile}
                onReopen={onOpenGoodreads}
                goHref={exportUrl}
                paste={touch ? PASTE_LINK : undefined}
              />
            )}
          </div>
        )}
        <div
          className={h.pageFine}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
        >
          {fine}
        </div>
      </div>
    </main>
  );
}
