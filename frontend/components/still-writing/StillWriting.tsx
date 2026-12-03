'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { track } from '@vercel/analytics';
import { SheetView } from '@/components/cutout/SheetView';
import { fontVariables } from '@/components/cutout/fonts';
import { markSize, setFontRoot } from '@/components/cutout/geometry';
import { makeSheet, makeShapeMark, makeTextMark, type Sheet } from '@/components/cutout/model';
import { loadLibrary } from '@/components/cutout/shapes';
import styles from './still-writing.module.css';

/**
 * The standing page until Wrapped 2026 is ready: a Cutout Studio screen built
 * live at the viewport's size, so the framed card always fills the device.
 * Colors and stock come from the Average rating screen (oxblood board, olive
 * card, debossed Frame 4·08, parchment slip).
 */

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

const LEADING = 1.02;
const TRACKING = -0.02;
const SLIP_H = 132;

type Status = 'idle' | 'sending' | 'done' | 'error';

const LABEL: Record<Status, string> = {
  idle: 'EMAIL ME WHEN IT DROPS',
  sending: 'EMAIL ME WHEN IT DROPS',
  done: 'YOU’RE ON THE LIST',
  error: 'HMM, TRY THAT AGAIN',
};

const measure = (text: string, size: number) =>
  markSize(makeTextMark(text, { font: 'blackletter', weight: 400, size, tracking: TRACKING, leading: LEADING }));

/** The biggest headline that fits the box, and how its lines break. */
function fitHeadline(width: number, height: number, narrow: boolean) {
  let best = { lines: LAYOUTS[0], size: 0 };
  for (const lines of narrow ? LAYOUTS : LAYOUTS.slice(0, -1)) {
    const widest = Math.max(...lines.map((l) => measure(l, 100).w));
    const size = Math.min((width / widest) * 100, height / (lines.length * LEADING), 230);
    if (size > best.size) best = { lines, size };
  }
  return best;
}

function compose(W: number, H: number, label: string) {
  const short = Math.min(W, H);
  const margin = Math.round(Math.min(24, Math.max(10, short * 0.025)));
  const inset = Math.round(Math.min(28, Math.max(10, short * 0.03)));
  const cardW = W - margin * 2;
  const cardH = H - margin * 2;
  const frameW = cardW - inset * 2;
  const frameH = cardH - inset * 2;

  // Keep clear of the frame's corner ornaments, which scale with its shorter fit
  const ornament = Math.min(frameW / 469, frameH / 667) * 90;
  const gap = Math.max(28, short * 0.05);
  const textW = Math.min(frameW - ornament * 2, 1180) * 0.92;
  const textH = (frameH - ornament * 2) * 0.92 - SLIP_H - gap;
  const { lines, size } = fitHeadline(textW, textH, W < 600);
  const blockH = lines.length * size * LEADING;
  const total = blockH + gap + SLIP_H;
  const headlineY = -total / 2 + blockH / 2;
  const slipY = total / 2 - SLIP_H / 2;
  const slipW = Math.round(Math.min(460, Math.max(280, textW * 0.62), W - margin * 2 - 24));
  const labelSize = W < 480 ? 12 : 13;

  const sheets: Sheet[] = [
    makeSheet({
      id: 'sw-board',
      name: 'Board',
      x: W / 2,
      y: H / 2,
      w: W,
      h: H,
      color: '#4a2230',
      texture: 'coarse',
      grain: 0.49,
      grainScale: 0.8,
      thickness: 0,
      edge: 'clean',
      locked: true,
    }),
    makeSheet({
      id: 'sw-card',
      name: 'Card',
      x: W / 2,
      y: H / 2,
      w: cardW,
      h: cardH,
      color: '#8c8c54',
      texture: 'fine',
      grain: 0.55,
      thickness: 0.4,
      edge: 'clean',
      marks: [
        makeShapeMark('frame-4-08', { id: 'sw-frame', mode: 'deboss', w: frameW, h: frameH, spread: 1.5, depth: 0.6, inkOpacity: 0 }),
        makeTextMark(lines.join('\n'), {
          id: 'sw-headline',
          mode: 'cut',
          font: 'blackletter',
          weight: 400,
          size,
          tracking: TRACKING,
          leading: LEADING,
          y: headlineY,
        }),
      ],
    }),
    makeSheet({
      id: 'sw-slip',
      name: 'Slip',
      x: W / 2,
      y: H / 2 + slipY,
      w: slipW,
      h: SLIP_H,
      rotation: -2,
      color: '#d2cab6',
      texture: 'coarse',
      grain: 0.22,
      thickness: 0.79,
      opacity: 0.9,
      blur: 0.65,
      edge: 'deckle',
      radius: 14,
      rough: 4,
      wave: 2.2,
      fray: 0.4,
      seed: 6,
      marks: [
        makeTextMark(label, {
          id: 'sw-label',
          mode: 'print',
          font: 'mono',
          weight: 400,
          size: labelSize,
          tracking: 0.18,
          leading: 1.2,
          ink: '#1f1d1b',
          inkOpacity: 0.9,
          y: -SLIP_H / 2 + 34,
        }),
      ],
    }),
  ];

  return { sheets, slip: { x: W / 2, y: H / 2 + slipY, w: slipW } };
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
    <main ref={rootRef} className={`${styles.root} ${fontVariables}`}>
      <h1 className="sr-only">Goodreads Wrapped 2026 is still being written…</h1>
      {scene && (
        <>
          {scene.sheets.map((s, i) => (
            <SheetView key={s.id} sheet={s} custom={[]} layer={i} />
          ))}
          <form
            className={styles.form}
            data-status={status}
            onSubmit={submit}
            style={{ width: scene.slip.w - 48, transform: `translate(${scene.slip.x}px, ${scene.slip.y + 16}px) translate(-50%, -50%) rotate(-2deg)` }}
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
