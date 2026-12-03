'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Heart } from 'lucide-react';
import { track } from '@vercel/analytics';

export default function About() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="fixed top-4 right-4 z-30 sm:top-6 sm:right-6">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="About Goodreads Wrapped"
        className="press grid size-11 place-items-center rounded-full"
      >
        <Heart size={22} strokeWidth={2.25} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, transform: 'scale(0.96) translateY(-4px)' }}
            animate={{ opacity: 1, transform: 'scale(1) translateY(0px)' }}
            exit={{ opacity: 0, transform: 'scale(0.98) translateY(-2px)', transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.19, 1, 0.22, 1] }}
            className="absolute top-12 right-1 w-64 origin-top-right rounded-xl bg-ink p-4 text-[0.9375rem] leading-snug text-paper"
          >
            <p>
              Goodreads Wrapped is made with lots of love by{' '}
              <a
                href="https://angelinawwu.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-[3px]"
                onClick={() => track('Clicked Portfolio Link')}
              >
                Angelina Wu
              </a>
              . It isn&apos;t affiliated with Goodreads.
            </p>
            <p className="mt-3">Thanks for checking it out!</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
