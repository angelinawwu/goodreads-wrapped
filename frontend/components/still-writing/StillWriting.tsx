'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { track } from '@vercel/analytics';
import { SheetView } from '@/components/cutout/SheetView';
import { fontVariables } from '@/components/cutout/fonts';
import { markSize, setFontRoot } from '@/components/cutout/geometry';
import { makeTextMark, type Mark, type Screen, type Sheet } from '@/components/cutout/model';
import { retext } from '@/components/cutout/spans';
import homeDesign from '@/designs/home.json';
import { loadLibrary } from '@/components/cutout/shapes';
import { SlipBody, type Bounds } from './slip-physics';
import styles from './still-writing.module.css';

/**
 * The standing page until Wrapped 2026 is ready: a Cutout Studio screen built
 * live at the viewport's size, so the framed card always fills the device.
 *
 * designs/home.json (the "Home" screen in Cutout Studio) is the template:
 * every sheet and mark keeps its look from there. The board, card, slip,
 * frame, headline and label get their size and place from the viewport;
 * anything else added in the Studio is scaled from the template's artboard.
 */

const TEMPLATE = homeDesign as Screen;


type Status = 'idle' | 'sending' | 'done' | 'error';

const sheetOf = (id: string) => TEMPLATE.sheets.find((s) => s.id === id);
const markOf = (id: string) => TEMPLATE.sheets.flatMap((s) => s.marks).find((m) => m.id === id);

const HEAD = markOf('sw-headline') ?? makeTextMark('Goodreads Wrapped 2026\nis still being written…', { font: 'blackletter', weight: 400, tracking: -0.02, leading: 1.02 });

/** The headline's words as typed in the Studio; per-word styling (a face for "2026") follows them through every re-break. */
const HEADLINE = HEAD.text.split(/\s+/).filter(Boolean);

/** Ways to break the headline, as each line's last word; whichever lets the letters grow biggest wins. The last is for phones only: elsewhere it reads choppy. */
const ENDS =
  HEADLINE.length === 7
    ? [[3, 7], [2, 3, 7], [1, 3, 5, 7], [1, 3, 5, 6, 7], [1, 2, 3, 5, 6, 7]]
    : [1, 2, 3, 4, 5, 6].filter((n) => n <= HEADLINE.length).map((n) => Array.from({ length: n }, (_, i) => Math.round(((i + 1) * HEADLINE.length) / n)));
const LAYOUTS = ENDS.map((ends) => ends.map((end, i) => HEADLINE.slice(i ? ends[i - 1] : 0, end).join(' ')));

/** The headline set in these lines, its word styles carried along. */
const headline = (lines: string[]) => retext(HEAD, lines.join('\n'));
const LABEL_TEXT = markOf('sw-label')?.text || 'EMAIL ME WHEN IT DROPS';

// Follow the label's case, so the replies read in the same voice as it
const caps = LABEL_TEXT === LABEL_TEXT.toUpperCase();
const LABEL: Record<Status, string> = {
  idle: LABEL_TEXT,
  sending: LABEL_TEXT,
  done: caps ? 'YOU’RE ON THE LIST' : 'You’re on the list',
  error: caps ? 'HMM, TRY THAT AGAIN' : 'Hmm, try that again',
};


/** The biggest headline that fits the box, and how its lines break. */
function fitHeadline(width: number, height: number, narrow: boolean) {
  let best = { lines: LAYOUTS[0], size: 0 };
  for (const lines of narrow ? LAYOUTS : LAYOUTS.slice(0, -1)) {
    const widest = markSize({ ...headline(lines), size: 100 }).w;
    const size = Math.min((width / widest) * 100, height / (lines.length * HEAD.leading), 230);
    if (size > best.size) best = { lines, size };
  }
  return best;
}

/** Scales a mark the Studio placed by hand: position follows its sheet, size follows the artboard. */
const scaleMark = (m: Mark, sx: number, sy: number, k: number): Mark => ({ ...m, x: m.x * sx, y: m.y * sy, w: m.w * k, h: m.h * k, size: m.size * k });

function compose(W: number, H: number, label: string) {
  const short = Math.min(W, H);
  const k = Math.min(W / TEMPLATE.width, H / TEMPLATE.height);
  const margin = Math.round(Math.min(24, Math.max(10, short * 0.025)));
  const inset = Math.round(Math.min(28, Math.max(10, short * 0.03)));
  const cardW = W - margin * 2;
  const cardH = H - margin * 2;
  const frameW = cardW - inset * 2;
  const frameH = cardH - inset * 2;
  const slipH = sheetOf('sw-slip')?.h ?? 132;

  // Keep clear of the frame's corner ornaments, which scale with its shorter fit
  const ornament = Math.min(frameW / 469, frameH / 667) * 90;
  const gap = Math.max(28, short * 0.05);
  const textW = Math.min(frameW - ornament * 2, 1180) * 0.92;
  const textH = (frameH - ornament * 2) * 0.92 - slipH - gap;
  const { lines, size } = fitHeadline(textW, textH, W < 600);
  const head = headline(lines);
  const blockH = lines.length * size * HEAD.leading;
  const total = blockH + gap + slipH;
  const slipY = H / 2 + total / 2 - slipH / 2;
  const slipW = Math.round(Math.min(460, Math.max(280, textW * 0.62), W - margin * 2 - 24));
  const labelSize = (markOf('sw-label')?.size ?? 13) * (W < 480 ? 12 / 13 : 1);

  const place: Record<string, Pick<Sheet, 'x' | 'y' | 'w' | 'h'>> = {
    'sw-board': { x: W / 2, y: H / 2, w: W, h: H },
    'sw-card': { x: W / 2, y: H / 2, w: cardW, h: cardH },
    'sw-slip': { x: W / 2, y: slipY, w: slipW, h: slipH },
  };
  const fitted: Record<string, Partial<Mark>> = {
    'sw-frame': { x: 0, y: 0, w: frameW, h: frameH },
    'sw-headline': { text: head.text, spans: head.spans, size, x: 0, y: -total / 2 + blockH / 2 },
    'sw-label': { text: label, spans: undefined, size: labelSize },
  };

  const sheets: Sheet[] = TEMPLATE.sheets.map((s) => {
    const at = place[s.id];
    if (!at) {
      // Added in the Studio: keep its spot relative to the artboard
      return { ...s, x: (s.x / TEMPLATE.width) * W, y: (s.y / TEMPLATE.height) * H, w: s.w * k, h: s.h * k, marks: s.marks.map((m) => scaleMark(m, k, k, k)) };
    }
    return {
      ...s,
      ...at,
      marks: s.marks.map((m) => (fitted[m.id] ? { ...m, ...fitted[m.id] } : scaleMark(m, at.w / s.w, at.h / s.h, k))),
    };
  });

  const slip = sheets.find((s) => s.id === 'sw-slip');
  return { sheets, slip: { x: W / 2, y: slipY, w: slipW, h: slipH, rotation: slip?.rotation ?? -2 }, background: sheetOf('sw-board')?.color ?? TEMPLATE.background };
}

type Slip = { x: number; y: number; w: number; h: number; rotation: number };
type Feel = 'rest' | 'hover' | 'held';

/** The slip and its form as one physical object: one transform moves, tilts and lifts all of it together. */
function SlipRig({ sheet, layer, slip, size, children }: { sheet: Sheet; layer: number; slip: Slip; size: { W: number; H: number }; children: ReactNode }) {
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
    const local = { ...sheet, x: slip.w / 2, y: slip.h / 2 };
    if (feel === 'hover') return { ...local, lift: lift * 1.5 };
    if (feel === 'held') return { ...local, lift: lift * 2.8, shadow: shadow * 1.12 };
    return local;
  }, [sheet, slip.w, slip.h, feel]);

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
        <SheetView sheet={lifted} custom={[]} layer={layer} />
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

  // Fonts and the frame library both shape the composition, so wait for them before showing any paper
  useLayoutEffect(() => {
    setFontRoot(rootRef.current);
    Promise.all([document.fonts.ready, loadLibrary()]).then(() => {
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
      {scene &&
        size &&
        scene.sheets.map((s, i) =>
          s.id !== 'sw-slip' ? (
            <SheetView key={s.id} sheet={s} custom={[]} layer={i} />
          ) : (
            <SlipRig key={s.id} sheet={s} layer={i} slip={scene.slip} size={size}>
              <form
                className={styles.form}
                data-status={status}
                onSubmit={submit}
                // Placed in the slip's own frame, so it can never drift from the paper
                style={{
                  width: scene.slip.w - 48,
                  transform: `translate(${scene.slip.w / 2}px, ${scene.slip.h / 2 + 16}px) translate(-50%, -50%) rotate(${scene.slip.rotation}deg)`,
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
