'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, MotionConfig, useReducedMotion, type Transition } from 'framer-motion';
import { SheetView } from '@/components/cutout/SheetView';
import { fontVariables } from '@/components/cutout/fonts';
import { setFontRoot } from '@/components/cutout/geometry';
import { loadLibrary } from '@/components/cutout/shapes';
import type { Screen, Sheet } from '@/components/cutout/model';
import { PAGES, type Cue, type Page } from './screens';
import styles from './commonplace.module.css';

/**
 * How each piece arrives. Every piece is pasted down: it comes in a hair
 * above the page and settles flat, so the motion reads as hands arranging
 * paper rather than UI sliding about. Springs only, no bounce.
 */
const SETTLE: Transition = { type: 'spring', duration: 0.45, bounce: 0 };

function cueFrom(cue: Cue, s: Sheet) {
  switch (cue) {
    case 'slide':
      // Glassine and slips are tucked in from the side they overhang
      return `translate(${s.x < 540 ? -60 : 60}px, 0px) rotate(${s.x < 540 ? -2 : 2}deg)`;
    case 'press':
      // Stamps and seals land straight down, a little large, and bite
      return 'translate(0px, 0px) scale(1.18) rotate(0deg)';
    case 'rise':
      // A tag lifted up from below the fold of the page
      return 'translate(0px, 90px) rotate(0deg)';
    case 'lay':
    default:
      return 'translate(0px, -18px) scale(1.035) rotate(1.2deg)';
  }
}

function Piece({ sheet, layer, delay, cue, still }: { sheet: Sheet; layer: number; delay: number; cue: Cue; still: boolean }) {
  const reduce = useReducedMotion();
  if (still || cue === 'none') return <SheetView sheet={sheet} custom={[]} layer={layer} />;
  return (
    <motion.div
      className={styles.piece}
      style={{ transformOrigin: `${sheet.x}px ${sheet.y}px` }}
      initial={reduce ? { opacity: 0 } : { opacity: 0, transform: cueFrom(cue, sheet) }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, transform: 'translate(0px, 0px) scale(1) rotate(0deg)' }}
      transition={{
        ...SETTLE,
        delay,
        opacity: { duration: cue === 'press' ? 0.12 : 0.22, ease: [0.215, 0.61, 0.355, 1], delay },
      }}
    >
      <SheetView sheet={sheet} custom={[]} layer={layer} />
    </motion.div>
  );
}

export function Artboard({ page, scale, still, run = 0 }: { page: Page; scale: number; still: boolean; run?: number }) {
  const { screen, cues = {}, order } = page;
  // Pieces go down in the order they're listed, unless the page sets its own
  const seq = order ?? screen.sheets.map((s) => s.name);
  return (
    <div className={styles.frame} style={{ width: screen.width * scale, height: screen.height * scale }}>
      <div
        key={run}
        className={styles.board}
        style={{ width: screen.width, height: screen.height, background: screen.background, transform: `scale(${scale})` }}
      >
        {screen.sheets.map((s, i) => {
          const step = Math.max(0, seq.indexOf(s.name));
          const cue = s.name === 'Ground' ? 'none' : (cues[s.name] ?? 'lay');
          return <Piece key={s.id} sheet={s} layer={i} delay={0.12 + step * 0.075} cue={cue} still={still} />;
        })}
      </div>
    </div>
  );
}

export default function Gallery({ only, still, pages = PAGES }: { only?: string; still?: boolean; pages?: Page[] }) {
  const rootRef = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  const [runs, setRuns] = useState<Record<string, number>>({});

  useLayoutEffect(() => {
    setFontRoot(rootRef.current);
  }, []);
  useEffect(() => {
    Promise.all([document.fonts.ready, loadLibrary()]).then(() => {
      setFontRoot(rootRef.current);
      setReady(true);
    });
  }, []);

  const shown = only ? pages.filter((p) => p.screen.id === only) : pages;

  return (
    <main ref={rootRef} className={`${styles.root} ${fontVariables}`} data-ready={ready || undefined}>
      <MotionConfig reducedMotion="user">
        {only ? (
          ready && shown[0] && <Fit page={shown[0]} still={!!still} />
        ) : (
          <>
            <header className={styles.head}>
              <p className={styles.kicker}>Goodreads Wrapped · brand concept 04</p>
              <h1 className={styles.title}>Commonplace</h1>
              <p className={styles.lede}>
                A reader&rsquo;s commonplace book: the year kept the way readers once kept one, with slips, tags, lace and cuttings pasted
                down onto bookcloth. Tap a page to paste it down again.
              </p>
            </header>
            <div className={styles.strip}>
              {ready &&
                shown.map((p) => (
                  <button
                    key={p.screen.id}
                    type="button"
                    className={styles.card}
                    onClick={() => setRuns((r) => ({ ...r, [p.screen.id]: (r[p.screen.id] ?? 0) + 1 }))}
                  >
                    <Artboard page={p} scale={0.3} still={!!still} run={runs[p.screen.id] ?? 0} />
                    <span className={styles.caption}>{p.screen.name}</span>
                  </button>
                ))}
            </div>
          </>
        )}
      </MotionConfig>
    </main>
  );
}

/** One page, as large as the window allows. */
function Fit({ page, still }: { page: Page; still: boolean }) {
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / page.screen.width, window.innerHeight / page.screen.height));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [page.screen.width, page.screen.height]);
  if (!scale) return null;
  return (
    <div className={styles.fit}>
      <Artboard page={page} scale={scale} still={still} />
    </div>
  );
}

export type { Screen };
