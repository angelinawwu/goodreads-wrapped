'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { track } from '@vercel/analytics';
import { SheetView } from '@/components/cutout/SheetView';
import { fontVariables } from '@/components/cutout/fonts';
import { markSize, setFontRoot } from '@/components/cutout/geometry';
import { makeTextMark, type Mark, type Screen, type Sheet } from '@/components/cutout/model';
import homeDesign from '@/designs/home.json';
import { loadLibrary } from '@/components/cutout/shapes';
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

const HEADLINE = ['Goodreads', 'Wrapped', '2026', 'is', 'still', 'being', 'written…'];

/** Ways to break the headline; whichever lets the letters grow biggest wins. */
const LAYOUTS = [
  [3, 7],
  [2, 3, 7],
  [1, 3, 5, 7],
  [1, 3, 5, 6, 7],
  // Phones only: elsewhere it reads choppy
  [1, 2, 3, 5, 6, 7],
].map((ends) => ends.map((end, i) => HEADLINE.slice(i ? ends[i - 1] : 0, end).join(' ')));

type Status = 'idle' | 'sending' | 'done' | 'error';

const sheetOf = (id: string) => TEMPLATE.sheets.find((s) => s.id === id);
const markOf = (id: string) => TEMPLATE.sheets.flatMap((s) => s.marks).find((m) => m.id === id);

const HEAD = markOf('sw-headline') ?? makeTextMark('', { font: 'blackletter', weight: 400, tracking: -0.02, leading: 1.02 });
const LABEL_TEXT = markOf('sw-label')?.text || 'EMAIL ME WHEN IT DROPS';

// Follow the label's case, so the replies read in the same voice as it
const caps = LABEL_TEXT === LABEL_TEXT.toUpperCase();
const LABEL: Record<Status, string> = {
  idle: LABEL_TEXT,
  sending: LABEL_TEXT,
  done: caps ? 'YOU’RE ON THE LIST' : 'You’re on the list',
  error: caps ? 'HMM, TRY THAT AGAIN' : 'Hmm, try that again',
};

const measure = (text: string, size: number) => markSize({ ...HEAD, text, size });

/** The biggest headline that fits the box, and how its lines break. */
function fitHeadline(width: number, height: number, narrow: boolean) {
  let best = { lines: LAYOUTS[0], size: 0 };
  for (const lines of narrow ? LAYOUTS : LAYOUTS.slice(0, -1)) {
    const widest = Math.max(...lines.map((l) => measure(l, 100).w));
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
    'sw-headline': { text: lines.join('\n'), size, x: 0, y: -total / 2 + blockH / 2 },
    'sw-label': { text: label, size: labelSize },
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

/** Past the edge the slip still follows the finger, but each pixel further moves it less. */
const band = (v: number, lo: number, hi: number) => (v < lo ? lo - Math.sqrt(lo - v) * 4 : v > hi ? hi + Math.sqrt(v - hi) * 4 : v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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

  // The slip is loose paper: pick it up anywhere outside the field and button, drop it anywhere
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [held, setHeld] = useState(false);
  const [settling, setSettling] = useState(false);
  const [touched, setTouched] = useState(false);
  const grab = useRef<{ id: number; px: number; py: number; ox: number; oy: number } | null>(null);

  // Keeps the whole slip on screen; the raw offset can stray past the edge while held
  const bounds = (o: { x: number; y: number }, fit: (v: number, lo: number, hi: number) => number) => {
    if (!scene || !size) return o;
    const px = Math.min(size.W / 2, scene.slip.w / 2 + 12);
    const py = Math.min(size.H / 2, scene.slip.h / 2 + 12);
    return {
      x: fit(scene.slip.x + o.x, px, size.W - px) - scene.slip.x,
      y: fit(scene.slip.y + o.y, py, size.H - py) - scene.slip.y,
    };
  };

  const onGrab = (e: PointerEvent<HTMLDivElement>) => {
    // One hand at a time: a second finger mid-drag would make the slip jump
    if (grab.current || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { id: e.pointerId, px: e.clientX, py: e.clientY, ox: offset.x, oy: offset.y };
    setSettling(false);
    setTouched(true);
    setHeld(true);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    setOffset(bounds({ x: g.ox + e.clientX - g.px, y: g.oy + e.clientY - g.py }, band));
  };
  const onDrop = (e: PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    grab.current = null;
    setHeld(false);
    const raw = { x: g.ox + e.clientX - g.px, y: g.oy + e.clientY - g.py };
    const kept = bounds(raw, clamp);
    // Only ease back when it was pulled past the edge; otherwise it stays exactly where it was let go
    if (kept.x !== bounds(raw, band).x || kept.y !== bounds(raw, band).y) setSettling(true);
    setOffset(kept);
  };

  // A resize can strand a dropped slip off screen
  useEffect(() => {
    setOffset((o) => bounds(o, clamp));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  const sheets = useMemo(
    () =>
      scene?.sheets.map((s) =>
        s.id === 'sw-slip'
          ? // Held paper sits higher off the table, so its shadow falls further and darker
            { ...s, x: s.x + offset.x, y: s.y + offset.y, ...(held && { lift: (s.lift ?? 1) * 2.4, shadow: (s.shadow ?? 1) * 1.1 }) }
          : s,
      ) ?? [],
    [scene, offset, held],
  );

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
    <main
      ref={rootRef}
      className={`${styles.root} ${fontVariables}`}
      style={{ background: scene?.background }}
      data-held={held || undefined}
      data-settling={settling || undefined}
      data-touched={touched || undefined}
    >
      <h1 className="sr-only">Goodreads Wrapped 2026 is still being written…</h1>
      {scene && (
        <>
          {sheets.map((s, i) => (
            <SheetView key={s.id} sheet={s} custom={[]} layer={i} />
          ))}
          <div
            className={styles.handle}
            aria-hidden
            onPointerDown={onGrab}
            onPointerMove={onMove}
            onPointerUp={onDrop}
            onPointerCancel={onDrop}
            onTransitionEnd={() => setSettling(false)}
            style={{
              width: scene.slip.w,
              height: scene.slip.h,
              transform: `translate(${scene.slip.x + offset.x}px, ${scene.slip.y + offset.y}px) translate(-50%, -50%) rotate(${scene.slip.rotation}deg)`,
            }}
          />
          <form
            className={styles.form}
            data-status={status}
            onSubmit={submit}
            style={{ width: scene.slip.w - 48, transform: `translate(${scene.slip.x + offset.x}px, ${scene.slip.y + offset.y + 16}px) translate(-50%, -50%) rotate(${scene.slip.rotation}deg)` }}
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
        </>
      )}
    </main>
  );
}
