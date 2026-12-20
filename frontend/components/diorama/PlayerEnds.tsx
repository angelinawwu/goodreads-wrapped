'use client';

import { useEffect, useRef, useState } from 'react';
import { cardImage, download, drawCard } from './ends';
import type { EndCard, Project } from './model';
import s from './player.module.css';

/**
 * The end of a played story: the end cards this reader gets (ends.ts
 * cardsFor), side by side to swipe through, as Wrapped's are. Each is drawn
 * live, so its idle loops keep moving, and saved as a full-resolution image.
 */

/** Room between two cards, px */
const GAP = 14;

export default function PlayerEnds({ project, cards, onAgain, onDone }: { project: Project; cards: EndCard[]; onAgain: () => void; onDone?: () => void }) {
  const W = project.frame.w, H = project.frame.h;
  const row = useRef<HTMLDivElement>(null);
  const [cardW, setCardW] = useState(0);
  const [at, setAt] = useState(0);
  const [saving, setSaving] = useState(false);

  // As tall as the row lets it be, and never so wide that the next card can't peek in
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCardW(Math.floor(Math.min(el.clientHeight * (W / H), el.clientWidth * 0.8))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  const go = (i: number) => {
    const el = row.current;
    if (!el || !cardW) return;
    const to = Math.max(0, Math.min(cards.length - 1, i));
    el.scrollTo({ left: to * (cardW + GAP), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  // ← → move between the cards
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key === 'ArrowLeft') go(at - 1);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  });

  const save = async () => {
    const card = cards[at];
    if (!card || saving) return;
    setSaving(true);
    try {
      const blob = await cardImage(project, card);
      const name = `my-2026-in-books-${card.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'card'}.png`;
      const file = new File([blob], name, { type: 'image/png' });
      // On a phone, the share sheet saves it to the photos; elsewhere it downloads
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ files: [file] }).catch(() => {});
      } else download(blob, name);
    } finally {
      setSaving(false);
    }
  };

  const pad = cardW ? `calc(50% - ${cardW / 2}px)` : undefined;

  return (
    <div className={s.ends} style={{ background: project.background }} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <h2 className={s.endsTitle}>Keep a card</h2>
      <div
        ref={row}
        className={s.endsRow}
        style={{ gap: GAP, paddingInline: pad, scrollPaddingInline: pad }}
        onScroll={(e) => cardW && setAt(Math.round(e.currentTarget.scrollLeft / (cardW + GAP)))}
        role="group"
        aria-roledescription="carousel"
        aria-label="Your end cards"
      >
        {cardW > 0 &&
          cards.map((c, i) => (
            <button
              key={c.id}
              type="button"
              className={s.endCard}
              style={{ width: cardW, height: (cardW * H) / W }}
              data-at={i === at}
              onClick={() => (i === at ? save() : go(i))}
              aria-label={i === at ? `${c.name}: save this card` : `Show ${c.name}`}
            >
              <LiveCard project={project} card={c} width={cardW} />
            </button>
          ))}
      </div>
      {cards.length > 1 && (
        <div className={s.dots} aria-hidden>
          {cards.map((c, i) => (
            <span key={c.id} data-on={i === at} />
          ))}
        </div>
      )}
      <div className={s.endsActions}>
        <button type="button" className={s.primary} onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save image'}
        </button>
        <button type="button" onClick={onAgain}>
          Watch again
        </button>
        {onDone && (
          <button type="button" onClick={onDone}>
            Start over
          </button>
        )}
      </div>
    </div>
  );
}

/** A card drawn every frame at `width` px across */
function LiveCard({ project, card, width }: { project: Project; card: EndCard; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = project.frame.w, H = project.frame.h;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const px = (width / W) * Math.min(2, window.devicePixelRatio || 1);
      const bw = Math.round(W * px), bh = Math.round(H * px);
      if (c.width !== bw || c.height !== bh) {
        c.width = bw;
        c.height = bh;
      }
      drawCard(ctx, project, card, { px, time: now / 1000 });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [project, card, width, W, H]);
  return <canvas ref={ref} className={s.endCanvas} />;
}
