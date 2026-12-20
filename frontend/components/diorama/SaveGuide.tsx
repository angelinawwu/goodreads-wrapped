'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import g from './saveGuide.module.css';

/**
 * On a phone, Goodreads' export opens in a viewer and the file picker can't
 * see it until it's saved to Files, which is easy to miss. This sheet walks
 * through it with pictures (public/guide, cropped from an iPhone, with the
 * part to tap ringed).
 */

const STEPS: { src: string; w: number; h: number; say: string; alt: string }[] = [
  { src: '/guide/save-export-1.webp', w: 470, h: 140, say: 'Tap “Your export from…” once it shows up under Export Library.', alt: 'Goodreads’ Import/Export page, with the “Your export from…” link ringed' },
  { src: '/guide/save-export-2.webp', w: 720, h: 102, say: 'When the download finishes, tap Open in…', alt: 'The browser’s Download complete bar, with Open in… ringed' },
  { src: '/guide/save-export-3.webp', w: 720, h: 694, say: 'In the share sheet, tap View More.', alt: 'The share sheet for the export file, with View More ringed' },
  { src: '/guide/save-export-4.webp', w: 720, h: 111, say: 'Tap Save to Files.', alt: 'The share sheet’s Save to Files row, ringed' },
  { src: '/guide/save-export-5.webp', w: 720, h: 106, say: 'Pick a folder (On My iPhone is fine) and tap Save.', alt: 'The Files picker’s top bar, with Save ringed' },
];

/** ease-out-quint */
const EASE = [0.23, 1, 0.32, 1] as const;

export default function SaveGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const still = useReducedMotion();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    closeRef.current?.focus();
    return () => window.removeEventListener('keydown', key);
  }, [open, onClose]);

  if (typeof document === 'undefined') return null;
  // On the page, not in the import slot: the slot is scaled, and a fixed sheet inside it would be too
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className={g.root}>
          <motion.div
            className={g.scrim}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          />
          <motion.section
            className={g.sheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-guide-title"
            // Up from the bottom edge, where the link that opened it sits below
            initial={still ? { opacity: 0 } : { transform: 'translateY(100%)' }}
            animate={still ? { opacity: 1 } : { transform: 'translateY(0%)' }}
            exit={still ? { opacity: 0 } : { transform: 'translateY(100%)' }}
            transition={{ duration: still ? 0.2 : 0.32, ease: EASE }}
          >
            <header className={g.head}>
              <h2 id="save-guide-title">Saving your export to Files</h2>
              <button ref={closeRef} type="button" className={g.close} onClick={onClose} aria-label="Close">
                <X size={18} aria-hidden />
              </button>
            </header>
            <p className={g.lede}>Goodreads opens the file instead of saving it, so your phone can’t find it yet. After you tap Export Library:</p>
            <ol className={g.steps}>
              {STEPS.map((s) => (
                <li key={s.src}>
                  <p>{s.say}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small fixed pictures, no optimising needed */}
                  <img src={s.src} width={s.w} height={s.h} alt={s.alt} loading="lazy" decoding="async" />
                </li>
              ))}
            </ol>
            <p className={g.lede}>Then come back here and tap Select file. These are from Chrome on an iPhone: other browsers look a little different, but it’s the same idea.</p>
            <button type="button" className={g.done} onClick={onClose}>
              Got it
            </button>
          </motion.section>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
