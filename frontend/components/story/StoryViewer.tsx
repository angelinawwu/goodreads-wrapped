'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { track } from '@vercel/analytics';
import type { WrappedStats } from '@/lib/wrapped/types';
import { slidesFor } from './slides';

const HOLD_MS = 200;

export default function StoryViewer({ stats }: { stats: WrappedStats }) {
  const router = useRouter();
  const slides = useMemo(() => slidesFor(stats), [stats]);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holding = useRef(false);

  const slide = slides[index];
  const paused = held || userPaused || hidden;
  const last = index === slides.length - 1;

  const go = useCallback(
    (delta: number) => setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + delta))),
    [slides.length]
  );

  useEffect(() => {
    track('Viewed Slide', { slide: slide.id });
  }, [slide.id]);

  // Don't run the clock while the tab is in the background
  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('button, a') && (e.key === ' ' || e.key === 'Enter')) return;
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === ' ') {
        e.preventDefault();
        setUserPaused((p) => !p);
      } else if (e.key === 'Escape') router.push('/make');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, router]);

  // Tap the left third to go back, anywhere else to go forward; press and hold to pause
  const isControl = (e: PointerEvent) => (e.target as HTMLElement).closest('button, a, [data-no-tap]');
  const onPointerDown = (e: PointerEvent) => {
    if (isControl(e) || !e.isPrimary) return;
    holding.current = false;
    holdTimer.current = setTimeout(() => {
      holding.current = true;
      setHeld(true);
    }, HOLD_MS);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (isControl(e) || !e.isPrimary) return;
    clearTimeout(holdTimer.current);
    if (holding.current) {
      holding.current = false;
      setHeld(false);
      return;
    }
    const { left, width } = e.currentTarget.getBoundingClientRect();
    go(e.clientX - left < width / 3 ? -1 : 1);
  };
  const onPointerCancel = () => {
    clearTimeout(holdTimer.current);
    holding.current = false;
    setHeld(false);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="story-stage" data-surface={slide.surface}>
        <button type="button" onClick={() => go(-1)} disabled={index === 0} className="story-arrow press" aria-label="Previous">
          <ChevronLeft size={26} strokeWidth={2.25} />
        </button>

        <div
          className="story-card story-frame"
          data-surface={slide.surface}
          data-held={held || undefined}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerCancel}
          onContextMenu={(e) => e.preventDefault()}
        >
          <AnimatePresence initial={false}>
            <motion.section
              key={slide.id}
              data-surface={slide.surface}
              className="absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.18, ease: 'easeOut' } }}
              exit={{ opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } }}
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${slides.length}`}
            >
              <slide.Component stats={stats} />
            </motion.section>
          </AnimatePresence>

          <div className="story-chrome absolute inset-x-0 top-0 z-10 px-[4cqw] pt-[4cqw]">
            <div className="flex gap-[1cqw]">
              {slides.map((s, i) => (
                <div key={s.id} className="story-segment">
                  <div
                    key={i === index ? `active-${index}` : 'idle'}
                    className="story-segment-fill"
                    data-state={i < index || (i === index && !Number.isFinite(s.ms)) ? 'done' : i === index ? 'active' : 'todo'}
                    data-paused={paused || undefined}
                    style={{ '--duration': `${s.ms}ms` } as CSSProperties}
                    onAnimationEnd={i === index && !last ? () => go(1) : undefined}
                  />
                </div>
              ))}
            </div>
            <div className="mt-[2.5cqw] flex items-center justify-end gap-[1cqw]">
              {!last && (
                <button
                  type="button"
                  onClick={() => setUserPaused((p) => !p)}
                  className="story-control press"
                  aria-label={paused ? 'Play' : 'Pause'}
                >
                  {paused ? <Play size={18} strokeWidth={2.5} /> : <Pause size={18} strokeWidth={2.5} />}
                </button>
              )}
              <button type="button" onClick={() => router.push('/make')} className="story-control press" aria-label="Close">
                <X size={20} strokeWidth={2.5} />
              </button>
            </div>
          </div>
        </div>

        <button type="button" onClick={() => go(1)} disabled={last} className="story-arrow press" aria-label="Next">
          <ChevronRight size={26} strokeWidth={2.25} />
        </button>
      </div>
    </MotionConfig>
  );
}
