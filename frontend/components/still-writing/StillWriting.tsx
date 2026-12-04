'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { track } from '@vercel/analytics';
import { SheetView } from '@/components/cutout/SheetView';
import { fontVariables } from '@/components/cutout/fonts';
import { setFontRoot } from '@/components/cutout/geometry';
import { adaptScreen } from '@/components/cutout/adapt';
import type { CustomShape, Screen, Sheet } from '@/components/cutout/model';
import homeDesign from '@/designs/home.json';
import { registerShapes, type ShapeDef } from '@/components/cutout/shapes';
import { SlipBody, type Bounds } from './slip-physics';
import styles from './still-writing.module.css';

/**
 * The standing page until Wrapped 2026 is ready: the "Home" screen from
 * Cutout Studio (designs/home.json), laid out for the viewport by the same
 * reflow the Studio's device previews use, so the two match.
 *
 * Paper is drawn on a canvas in design px, like the Studio's artboards: a
 * phone gets a 1080-wide canvas (as the Story, Portrait and Square previews
 * do), anything wider is drawn 1:1 (as Desktop is). The canvas is then
 * scaled down to the viewport, so grain, deckle, relief and shadows keep the
 * Studio's proportions instead of coarsening on small screens.
 *
 * The scale-down is CSS `zoom`, not a transform. WebKit (every iPhone
 * browser) renders SVG filters at their size before a transform, so a
 * scaled-down 1080 canvas ran the relief filters over ~8× the pixels it
 * showed, holding the card off screen for seconds. Zoom lays it out at its
 * on-screen size, so filters run at the display's own resolution.
 *
 * The slip is the one live piece: it's drawn the same way, but rides in CSS
 * px on top so its physics and the email form follow the pointer directly.
 */

const TEMPLATE = homeDesign as Screen;
/** Imported SVG shapes the Home screen cuts, mirrored out of the Studio on save. */
const CUSTOM: CustomShape[] = (homeDesign as { customShapes?: CustomShape[] }).customShapes ?? [];
// The frames it uses from the library, carried in home.json so the multi-MB library.json is never fetched here
registerShapes((homeDesign as unknown as { libraryShapes?: ShapeDef[] }).libraryShapes ?? []);

/** The narrowest canvas paper is drawn on, in design px. */
const CANVAS_MIN = 1080;

type Status = 'idle' | 'sending' | 'done' | 'error';

const markOf = (id: string) => TEMPLATE.sheets.flatMap((s) => s.marks).find((m) => m.id === id);
const LABEL_TEXT = markOf('sw-label')?.text || 'EMAIL ME WHEN IT DROPS';

// Follow the label's case, so the replies read in the same voice as it
const caps = LABEL_TEXT === LABEL_TEXT.toUpperCase();
const LABEL: Record<Status, string> = {
  idle: LABEL_TEXT,
  sending: LABEL_TEXT,
  done: caps ? 'YOU’RE ON THE LIST' : 'You’re on the list',
  error: caps ? 'HMM, TRY THAT AGAIN' : 'Hmm, try that again',
};

/** The Home screen laid out for a W × H viewport (CSS px), with the slip's label set for the form's state. */
function compose(W: number, H: number, label: string) {
  // Design px per CSS px
  const f = Math.max(1, CANVAS_MIN / W);
  const cw = Math.round(W * f);
  const ch = Math.round(H * f);
  const template: Screen = {
    ...TEMPLATE,
    sheets: TEMPLATE.sheets.map((s) => ({ ...s, marks: s.marks.map((m) => (m.id === 'sw-label' && m.text !== label ? { ...m, text: label, spans: undefined } : m)) })),
  };
  const screen = adaptScreen(template, cw, ch, W);
  const paper = screen.sheets.find((s) => s.id === 'sw-slip');
  const slip = paper && { x: paper.x / f, y: paper.y / f, w: paper.w / f, h: paper.h / f, rotation: paper.rotation };
  const background = screen.sheets.find((s) => s.id === 'sw-board')?.color ?? screen.background;
  return { f, cw, ch, sheets: screen.sheets, slip, background };
}

type Slip = { x: number; y: number; w: number; h: number; rotation: number };
type Feel = 'rest' | 'hover' | 'held';

/** The slip and its form as one physical object: one transform moves, tilts and lifts all of it together. */
function SlipRig({ sheet, layer, slip, f, size, children }: { sheet: Sheet; layer: number; slip: Slip; f: number; size: { W: number; H: number }; children: ReactNode }) {
  const rigRef = useRef<HTMLDivElement>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const body = useRef<SlipBody | null>(null);
  const raf = useRef(0);
  const last = useRef(0);
  const base = useRef({ x: slip.x, y: slip.y });
  const pointer = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const [feel, setFeel] = useState<Feel>('rest');

  // Keep the whole slip on screen, with a little room
  const bounds = (): Bounds => {
    const px = Math.min(size.W / 2, slip.w / 2 + 12);
    const py = Math.min(size.H / 2, slip.h / 2 + 12);
    return { minX: px, maxX: size.W - px, minY: py, maxY: size.H - py };
  };

  const write = () => {
    if (rigRef.current && body.current) rigRef.current.style.transform = body.current.css(slip.w, slip.h);
  };

  const tick = (t: number) => {
    const b = body.current;
    if (!b) return;
    const dt = Math.min(0.034, (t - (last.current || t)) / 1000);
    last.current = t;
    // Small fixed substeps keep the spring stable on slow frames
    let moving = false;
    for (let i = 0; i < 4; i++) moving = b.step(dt / 4, t);
    write();
    raf.current = moving ? requestAnimationFrame(tick) : 0;
  };

  const wake = () => {
    if (raf.current) return;
    last.current = 0;
    raf.current = requestAnimationFrame(tick);
  };

  // Create the body once, then follow layout changes (resize, label swaps) without losing where it was dropped
  useLayoutEffect(() => {
    if (!body.current) {
      body.current = new SlipBody({ x: slip.x, y: slip.y }, slip.w, slip.h, bounds());
    } else {
      const b = body.current;
      b.c = { x: b.c.x + slip.x - base.current.x, y: b.c.y + slip.y - base.current.y };
      b.resize(slip.w, slip.h, bounds());
    }
    base.current = { x: slip.x, y: slip.y };
    write();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slip.x, slip.y, slip.w, slip.h, size.W, size.H]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      if (body.current) body.current.reduced = mq.matches;
    };
    sync();
    mq.addEventListener('change', sync);
    // Once the paper has landed, a single small sway says it's loose
    const hint = window.setTimeout(() => {
      body.current?.nudge(0.45);
      wake();
    }, 900);
    return () => {
      mq.removeEventListener('change', sync);
      window.clearTimeout(hint);
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    const b = body.current;
    // One hand at a time: a second finger mid-drag would make the slip jump
    if (!b || pointer.current || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    b.grab({ x: e.clientX, y: e.clientY }, e.timeStamp);
    // Lift from where it was picked up, not from its middle
    if (liftRef.current) liftRef.current.style.transformOrigin = `${slip.w / 2 + b.g.x}px ${slip.h / 2 + b.g.y}px`;
    setFeel('held');
    wake();
  };

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const b = body.current;
    if (!b) return;
    const held = pointer.current;
    if (held && held.id === e.pointerId) {
      b.move({ x: e.clientX, y: e.clientY }, e.timeStamp);
      wake();
      return;
    }
    // A mouse sweeping across the paper rustles it
    if (!held && e.pointerType === 'mouse') {
      const prev = hoverAt.current;
      hoverAt.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      if (!prev) return;
      const dt = Math.max(1, e.timeStamp - prev.t) / 1000;
      if (dt > 0.1) return;
      b.brush({ x: e.clientX, y: e.clientY }, { x: (e.clientX - prev.x) / dt, y: (e.clientY - prev.y) / dt }, dt);
      wake();
    }
  };
  const hoverAt = useRef<{ x: number; y: number; t: number } | null>(null);

  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const held = pointer.current;
    if (!held || held.id !== e.pointerId) return;
    pointer.current = null;
    body.current?.release(e.timeStamp);
    setFeel(e.pointerType === 'mouse' ? 'hover' : 'rest');
    wake();
  };

  // Lifted paper sits higher off the table: its shadow falls further and a touch darker
  const lifted = useMemo(() => {
    const lift = sheet.lift ?? 1;
    const shadow = sheet.shadow ?? 1;
    const local = { ...sheet, x: sheet.w / 2, y: sheet.h / 2 };
    if (feel === 'hover') return { ...local, lift: lift * 1.5 };
    if (feel === 'held') return { ...local, lift: lift * 2.8, shadow: shadow * 1.12 };
    return local;
  }, [sheet, feel]);

  return (
    // Hover and brushing listen on the whole slip, so passing over the field or button counts too
    <div
      ref={rigRef}
      className={styles.rig}
      data-feel={feel}
      style={{ width: slip.w, height: slip.h }}
      onPointerMove={onMove}
      onPointerEnter={(e) => e.pointerType === 'mouse' && !pointer.current && setFeel('hover')}
      onPointerLeave={(e) => {
        hoverAt.current = null;
        if (e.pointerType === 'mouse' && !pointer.current) setFeel('rest');
      }}
    >
      <div className={styles.handle} aria-hidden onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} />
      <div ref={liftRef} className={styles.lift}>
        <div className={styles.paper} style={{ width: sheet.w, height: sheet.h, zoom: 1 / f }}>
          <SheetView sheet={lifted} custom={CUSTOM} layer={layer} />
        </div>
        {children}
      </div>
    </div>
  );
}

export default function StillWriting() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ W: number; H: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [email, setEmail] = useState('');

  // Fonts shape the composition (text is measured to lay it out), so wait for them before showing any paper
  useLayoutEffect(() => {
    setFontRoot(rootRef.current);
    document.fonts.ready.then(() => {
      setFontRoot(rootRef.current);
      setReady(true);
    });
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    let frame = 0;
    const ro = new ResizeObserver(([entry]) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { width, height } = entry.contentRect;
        // DevTools and tab switches can report a collapsed viewport for a frame; the frame
        // would come out with a negative size, so keep the last real one instead
        if (width < 160 || height < 160) return;
        setSize({ W: Math.round(width), H: Math.round(height) });
      });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const scene = useMemo(() => (ready && size ? compose(size.W, size.H, LABEL[status]) : null), [ready, size, status]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (status === 'sending' || status === 'done') return;
    const form = new FormData(e.target as HTMLFormElement);
    setStatus('sending');
    try {
      const res = await fetch('/api/notify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, company: form.get('company') }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setStatus('done');
      track('Joined waitlist');
    } catch {
      setStatus('error');
    }
  }

  return (
    <main ref={rootRef} className={`${styles.root} ${fontVariables}`} style={{ background: scene?.background }}>
      <h1 className="sr-only">Goodreads Wrapped 2026 is still being written…</h1>
      {scene && size && (
        <div className={styles.canvas} style={{ width: scene.cw, height: scene.ch, zoom: 1 / scene.f }}>
          {scene.sheets.map((s, i) => s.id !== 'sw-slip' && <SheetView key={s.id} sheet={s} custom={CUSTOM} layer={i} />)}
        </div>
      )}
      {scene &&
        size &&
        scene.slip &&
        scene.sheets.map(
          (s, i) =>
            s.id === 'sw-slip' && (
            <SlipRig key={s.id} sheet={s} layer={i} slip={scene.slip!} f={scene.f} size={size}>
              <form
                className={styles.form}
                data-status={status}
                onSubmit={submit}
                // Placed in the slip's own frame, so it can never drift from the paper
                style={{
                  width: scene.slip!.w - 48,
                  // Below the label, in the slip's lower part, at the same share of its height at any size
                  transform: `translate(${scene.slip!.w / 2}px, ${scene.slip!.h * 0.62}px) translate(-50%, -50%) rotate(${scene.slip!.rotation}deg)`,
                }}
              >
                <label htmlFor="notify-email" className="sr-only">
                  {LABEL[status]}
                </label>
                <input
                  id="notify-email"
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  inputMode="email"
                  placeholder="you@example.com"
                  value={email}
                  disabled={status === 'done'}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (status === 'error') setStatus('idle');
                  }}
                  className={styles.input}
                />
                {/* Bots fill every field; people never see this one */}
                <input type="text" name="company" tabIndex={-1} autoComplete="off" aria-hidden className={styles.trap} />
                <button type="submit" className={styles.button} disabled={status === 'sending' || status === 'done'} aria-label="Notify me">
                  <ArrowRight size={18} strokeWidth={2.25} aria-hidden />
                </button>
              </form>
            </SlipRig>
            ),
        )}
    </main>
  );
}
