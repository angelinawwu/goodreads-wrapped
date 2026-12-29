'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { track as trackEvent } from '@vercel/analytics';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Download, Link2, Share } from 'lucide-react';
import { copyText } from '@/lib/copyText';
import { sampleOf } from './data';
import { cardImage, download, drawCard, endKitOf, isSimpleCard, makeSimpleCard, SIMPLE_PAPERS } from './ends';
import type { EndCard, Project } from './model';
import s from './player.module.css';

/**
 * The end of a played story: the reader's fancy designed cards first (archetype,
 * top genre), followed by a simple textured-paper option with colors drawn from
 * the app's palette. A finger or mouse drags them 1:1 with flick support, a
 * trackpad swipes them, and ← → step through them. Each is drawn live and saved
 * as a full-resolution PNG. Used by both the story (Player) and StudioEnds.
 */

const GAP = 14;
const THROUGH = 0.18;
const FLICK = 0.45; // px per ms
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)'; // ease-out-quint
const SETTLE_S = 0.32;
const SETTLE = `transform ${SETTLE_S}s ${EASE}`;
/** A card off to the side: how much smaller and fainter than the one in front */
const SIDE_SCALE = 0.06;
const SIDE_FADE = 0.45;
/** A new paper colour fades over the old one (ms) */
const RECOLOUR = 240;

type Props = {
  project: Project;
  cards: EndCard[];
  onAgain: () => void;
  onDone?: () => void;
  /** What the done button says: "Start over" in the story */
  doneLabel?: string;
  /** ← on the first card: back to the story's last screen */
  onBack?: () => void;
  /** A link that plays this whole story, to share or keep */
  link: string;
  /** Played from someone's link: the way on is making one's own */
  shared?: boolean;
};

export default function PlayerEnds({ project, cards, onAgain, onDone, doneLabel = 'Start over', onBack, link, shared }: Props) {
  const W = project.frame.w, H = project.frame.h;
  const row = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [at, setAt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [paperIdx, setPaperIdx] = useState(0);
  const drag = useRef<{ id: number; x0: number; y0: number; dx: number; t: number; v: number; on: boolean } | null>(null);
  const moved = useRef(false);
  const wheel = useRef({ sum: 0, last: 0 });
  const cardEls = useRef<(HTMLElement | null)[]>([]);
  /** Each card's picture, made as it comes to the front, so saving it shares at once (a phone's share sheet needs the tap still fresh) */
  const images = useRef(new Map<string, Promise<Blob>>());
  const sample = sampleOf(project);

  // Fancy designed cards first, then the simple textured-paper option (with selectable app colors)
  const allCards = useMemo(() => {
    const kit = endKitOf(project);
    return [...cards, makeSimpleCard(kit, SIMPLE_PAPERS[paperIdx] ?? SIMPLE_PAPERS[0])];
  }, [project, cards, paperIdx]);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cardW = Math.floor(Math.min(box.h * (W / H), box.w * 0.78));
  const cardH = (cardW * H) / W;
  const pitch = cardW + GAP;
  const restX = (i: number) => box.w / 2 - cardW / 2 - i * pitch;

  /**
   * The row at x, and every card sized for how near the middle it is: one motion,
   * so a card grows as it slides in (1:1 under a finger) instead of after it lands
   */
  const place = (x: number, animate: boolean) => {
    const el = track.current;
    if (!el) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const moving = animate && !still;
    el.style.transition = moving ? SETTLE : 'none';
    el.style.transform = `translate3d(${x}px, 0, 0)`;
    const pos = pitch > 0 ? (box.w / 2 - cardW / 2 - x) / pitch : at;
    cardEls.current.forEach((card, i) => {
      if (!card) return;
      const off = Math.min(1, Math.abs(i - pos));
      card.style.transition = animate ? `transform ${SETTLE_S}s ${EASE}, opacity ${SETTLE_S}s ${EASE}` : 'none';
      card.style.transform = still ? 'none' : `scale(${1 - SIDE_SCALE * off})`;
      card.style.opacity = String(1 - SIDE_FADE * off);
    });
  };

  useEffect(() => {
    if (!drag.current?.on) place(restX(at), true);
  });

  const go = (i: number) => setAt(Math.max(0, Math.min(allCards.length - 1, i)));
  const step = (dir: 1 | -1) => {
    if (dir < 0 && at === 0) return onBack?.();
    go(at + dir);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  });

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || allCards.length < 2) return;
    moved.current = false;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, t: performance.now(), v: 0, on: false };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.on) {
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
      d.on = true;
      moved.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const now = performance.now();
    d.v = (dx - d.dx) / Math.max(1, now - d.t);
    d.dx = dx;
    d.t = now;
    const over = (at === 0 && dx > 0) || (at === allCards.length - 1 && dx < 0);
    place(restX(at) + (over ? dx * 0.3 : dx), false);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.on) return;
    const far = Math.abs(d.dx) > cardW * THROUGH, flick = Math.abs(d.v) > FLICK && Math.sign(d.v) === Math.sign(d.dx);
    const to = far || flick ? at - Math.sign(d.dx) : at;
    if (to === at || to < 0 || to >= allCards.length) place(restX(at), true);
    else go(to);
  };

  const onWheel = (e: React.WheelEvent) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const w = wheel.current, now = performance.now();
    if (now - w.last > 220) w.sum = 0;
    w.last = now;
    if (w.sum === Infinity) return;
    w.sum += e.deltaX;
    if (Math.abs(w.sum) > 40) {
      go(at + Math.sign(w.sum));
      w.sum = Infinity;
    }
  };

  const save = async () => {
    const card = allCards[at];
    if (!card || saving) return;
    setSaving(true);
    try {
      const blob = await imageOf(card);
      const name = `my-${sample.year || '2026'}-year-in-books.png`;
      const file = new File([blob], name, { type: 'image/png' });
      // A phone: its own share sheet, where "Save Image" puts it in Photos. Anything else: straight to Downloads.
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
        } catch (err) {
          // Closed without sharing is fine; a browser that won't share after all still gets the file
          if ((err as DOMException)?.name !== 'AbortError') download(blob, name);
        }
      } else download(blob, name);
    } finally {
      setSaving(false);
    }
  };

  // The link is ready before the tap: a share sheet (and Safari's clipboard) only opens straight from one
  const [sent, setSent] = useState<'copied' | 'failed' | null>(null);
  const sentTimer = useRef(0);
  useEffect(() => () => clearTimeout(sentTimer.current), []);
  // The export menu: closes on a tap elsewhere or Esc
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (!exporting) return;
    const down = (e: PointerEvent) => {
      if (!exportRef.current?.contains(e.target as Node)) setExporting(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the menu: Esc would otherwise leave the story too
      e.stopImmediatePropagation();
      setExporting(false);
      exportRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [exporting]);

  const share = async () => {
    if (matchMedia('(pointer: coarse)').matches && navigator.share) {
      try {
        await navigator.share({ title: `My ${sample.year || '2026'} in books`, url: link });
        trackEvent('Shared link', { how: 'sheet' });
        return;
      } catch (err) {
        // Closed without sharing is fine; a browser that won't share after all still copies it
        if ((err as DOMException)?.name === 'AbortError') return;
      }
    }
    const ok = await copyText(link);
    if (ok) trackEvent('Shared link', { how: 'copy' });
    setSent(ok ? 'copied' : 'failed');
    clearTimeout(sentTimer.current);
    sentTimer.current = window.setTimeout(() => setSent(null), 2400);
  };

  const imageOf = (card: EndCard) => {
    let p = images.current.get(card.id);
    if (!p) {
      p = cardImage(project, card);
      p.catch(() => images.current.delete(card.id));
      images.current.set(card.id, p);
    }
    return p;
  };
  // The card in front gets its picture made a moment after it settles
  const front = allCards[at];
  useEffect(() => {
    if (!front) return;
    const id = window.setTimeout(() => void imageOf(front).catch(() => {}), 400);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [front?.id]);

  const labelOf = (c: EndCard) => {
    if (isSimpleCard(c)) return SIMPLE_PAPERS[paperIdx].label;
    return c.kind === 'archetype' ? sample.archetype || c.name : c.kind === 'genre' ? sample.genre1 || c.name : 'Your year';
  };
  const kindOf = (c: EndCard) => {
    if (isSimpleCard(c)) return 'Paper';
    if (shared) return c.kind === 'archetype' ? 'Archetype' : c.kind === 'genre' ? 'Top genre' : 'Classic';
    return c.kind === 'archetype' ? 'Your archetype' : c.kind === 'genre' ? 'Your top genre' : 'Classic';
  };
  const cur = allCards[at];
  const showSwatches = !!cur && isSimpleCard(cur);

  return (
    <div className={s.ends} style={{ background: project.background }} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <h2 className={s.endsTitle}>{shared ? 'Their year in books' : allCards.length > 1 ? 'Keep a card' : 'Your card to keep'}</h2>
      <div
        ref={row}
        className={s.endsRow}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        role="group"
        aria-roledescription="carousel"
        aria-label="Your end cards"
      >
        <div ref={track} className={s.endsTrack} style={{ gap: GAP }}>
          {cardW > 0 &&
            allCards.map((c, i) => (
              <button
                // The paper card keeps its place as its colour changes, so it recolours instead of arriving again
                key={isSimpleCard(c) ? 'paper' : c.id}
                ref={(el) => {
                  cardEls.current[i] = el;
                }}
                type="button"
                className={s.endCard}
                style={{ width: cardW, height: cardH }}
                data-at={i === at}
                tabIndex={i === at ? 0 : -1}
                onClick={() => !moved.current && i !== at && go(i)}
                aria-roledescription="slide"
                aria-label={`${kindOf(c)}: ${labelOf(c)}, ${i + 1} of ${allCards.length}`}
              >
                <LiveCard project={project} card={c} width={cardW} live={i === at} />
              </button>
            ))}
        </div>
        {allCards.length > 1 && (
          <>
            <button type="button" className={`${s.endsArrow} ${s.endsPrev}`} onClick={() => step(-1)} disabled={at === 0 && !onBack} aria-label="Previous card">
              <ChevronLeft size={18} />
            </button>
            <button type="button" className={`${s.endsArrow} ${s.endsNext}`} onClick={() => step(1)} disabled={at === allCards.length - 1} aria-label="Next card">
              <ChevronRight size={18} />
            </button>
          </>
        )}
      </div>
      {showSwatches && (
        <div className={s.swatches} role="radiogroup" aria-label="Paper color">
          {SIMPLE_PAPERS.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={i === paperIdx}
              aria-label={p.label}
              title={p.label}
              className={s.swatch}
              data-on={i === paperIdx}
              style={{ background: p.backdrop }}
              onClick={() => setPaperIdx(i)}
            />
          ))}
        </div>
      )}
      {allCards.length > 1 && (
        <div className={s.dots}>
          {allCards.map((c, i) => (
            <button key={c.id} type="button" data-on={i === at} onClick={() => go(i)} aria-label={`Show ${labelOf(c)}`} />
          ))}
        </div>
      )}
      <div className={s.endsActions}>
        {shared && onDone && (
          <button
            type="button"
            className={s.primary}
            onClick={() => {
              trackEvent('Made own from link');
              onDone();
            }}
          >
            Make your own
          </button>
        )}
        <div ref={exportRef} className={s.export}>
          <button
            type="button"
            className={`${s.exportBtn} ${shared ? '' : s.primary}`}
            onClick={() => setExporting((o) => !o)}
            aria-expanded={exporting}
            aria-label="Export"
            title="Export"
          >
            <Share size={16} aria-hidden />
          </button>
          <AnimatePresence>
            {exporting && (
              <motion.div
                role="group"
                aria-label="Export"
                className={s.exportMenu}
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.96)' }}
                animate={reduceMotion ? { opacity: 1 } : { opacity: 1, transform: 'scale(1)' }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              >
                <button type="button" onClick={share}>
                  <Link2 size={15} aria-hidden />
                  <span aria-live="polite">{sent === 'copied' ? 'Link copied' : sent === 'failed' ? 'Couldn’t copy' : 'Share link'}</span>
                </button>
                <button type="button" onClick={save} disabled={saving}>
                  <Download size={15} aria-hidden />
                  {saving ? 'Saving…' : 'Save image'}
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <button type="button" onClick={onAgain}>
          Watch again
        </button>
        {onDone && !shared && (
          <button type="button" onClick={onDone}>
            {doneLabel}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A card at `width` px across: drawn every frame while it's the one in front
 * (`live`); off to the side it's drawn once, and again only when a picture it
 * waits on comes in, so sliding the row never waits on cards no one's looking at
 */
function LiveCard({ project, card, width, live }: { project: Project; card: EndCard; width: number; live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = project.frame.w, H = project.frame.h;
  /** The card it showed before this one, and when it changed: the new one fades in over it */
  const was = useRef<{ card: EndCard | null; at: number }>({ card: null, at: 0 });
  const shown = useRef<EndCard | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    if (shown.current && shown.current.id !== card.id) was.current = { card: shown.current, at: performance.now() };
    shown.current = card;
    let over: HTMLCanvasElement | null = null;
    let raf = 0;
    const again = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const onReady = () => again();
    const draw = (now: number) => {
      raf = 0;
      if (live || was.current.card) again();
      const px = (width / W) * Math.min(2, window.devicePixelRatio || 1);
      const bw = Math.round(W * px), bh = Math.round(H * px);
      if (c.width !== bw || c.height !== bh) {
        c.width = bw;
        c.height = bh;
      }
      const old = was.current.card;
      const u = old && !matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.min(1, (now - was.current.at) / RECOLOUR) : 1;
      if (u >= 1) {
        if (old) was.current = { card: null, at: 0 };
        drawCard(ctx, project, card, { px, time: now / 1000, onReady });
        return;
      }
      // Mid-change: the old paper, and the new one over it, coming up
      drawCard(ctx, project, old!, { px, time: now / 1000, onReady });
      if (!over || over.width !== bw || over.height !== bh) {
        over = document.createElement('canvas');
        over.width = bw;
        over.height = bh;
      }
      const octx = over.getContext('2d')!;
      octx.clearRect(0, 0, bw, bh);
      drawCard(octx, project, card, { px, time: now / 1000, onReady });
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = u * (2 - u);
      ctx.drawImage(over, 0, 0);
      ctx.restore();
    };
    again();
    // And a few more times early on, for type whose face was still loading
    const late = live ? [] : [300, 1000, 2500].map((ms) => window.setTimeout(again, ms));
    return () => {
      cancelAnimationFrame(raf);
      late.forEach((id) => window.clearTimeout(id));
    };
  }, [project, card, width, W, H, live]);
  return <canvas ref={ref} className={s.endCanvas} draggable={false} />;
}
