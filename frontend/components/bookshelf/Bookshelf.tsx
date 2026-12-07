'use client';

import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import styles from './bookshelf.module.css';

/** Shelf measurements, in world pixels. */
export const SHELF = {
  cellWidth: 520,
  cellHeight: 380,
  plank: 18,
  depth: 170,
};

/** Must match `perspective` on the viewport. */
const PERSPECTIVE = 1400;
/** The plane the camera frames: the shelf's front edge, so a whole section fits in view. */
const FOCAL_Z = SHELF.depth;

/** A rectangle on the shelf's front plane, in world pixels: what the camera frames. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The inside of section `index`, counting across rows of `cols`. */
export function cellFrame(index: number, cols: number): Frame {
  const { cellWidth, cellHeight, plank } = SHELF;
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: plank + col * (cellWidth + plank),
    y: plank + row * (cellHeight + plank),
    width: cellWidth,
    height: cellHeight,
  };
}

interface BookshelfProps {
  cols: number;
  /** What stands in each section, in reading order */
  sections: ReactNode[];
  /** The rectangle to frame; null pulls back to show the whole shelf */
  frame: Frame | null;
  /** Breathing room around the frame, as a fraction of its size */
  padding?: number;
  className?: string;
  style?: CSSProperties;
}

export default function Bookshelf({ cols, sections, frame, padding = 0.2, className = '', style }: BookshelfProps) {
  const { cellWidth, cellHeight, plank, depth } = SHELF;
  const rows = Math.ceil(sections.length / cols);
  const worldWidth = cols * (cellWidth + plank) + plank;
  const worldHeight = rows * (cellHeight + plank) + plank;

  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  // Hold the camera still for the first placement, then let it travel
  const [live, setLive] = useState(false);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setLive(true)));
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  const target = frame ?? { x: 0, y: 0, width: worldWidth, height: worldHeight };
  const scale = size
    ? Math.min(size.width / (target.width * (1 + padding)), size.height / (target.height * (1 + padding)))
    : 1;
  const cx = target.x + target.width / 2;
  const cy = target.y + target.height / 2;
  // Dolly rather than scale: move the world toward the eye until the focal plane
  // shows at `scale`, so nearer things grow faster and depth stays honest
  const dolly = PERSPECTIVE * (1 - 1 / scale) - FOCAL_Z;

  const planks = Array.from({ length: rows + 1 }, (_, r) => r * (cellHeight + plank));
  const uprights = Array.from({ length: cols + 1 }, (_, c) => c * (cellWidth + plank));

  return (
    <div ref={viewport} className={`${styles.viewport} ${className}`} style={style}>
      <div
        className={styles.camera}
        data-live={live || undefined}
        style={{
          visibility: size ? undefined : 'hidden',
          transform: `translate3d(${-cx}px, ${-cy}px, ${dolly}px)`,
        }}
      >
        <div className={styles.world} style={{ width: worldWidth, height: worldHeight }}>
          {/* Fragments, not wrappers: a plain div would flatten its faces onto the wall */}
          {/* Shelves: a front edge, the top books stand on, and the underside */}
          {planks.map((y) => (
            <Fragment key={`plank-${y}`}>
              <div
                className={styles.board}
                style={{ left: 0, top: y, width: worldWidth, height: plank, transform: `translateZ(${depth}px)` }}
              />
              <div
                className={styles.board}
                data-face="top"
                style={{
                  left: 0,
                  top: y - depth / 2,
                  width: worldWidth,
                  height: depth,
                  transform: `translateZ(${depth / 2}px) rotateX(90deg)`,
                }}
              />
              <div
                className={styles.board}
                data-face="bottom"
                style={{
                  left: 0,
                  top: y + plank - depth / 2,
                  width: worldWidth,
                  height: depth,
                  transform: `translateZ(${depth / 2}px) rotateX(-90deg)`,
                }}
              />
            </Fragment>
          ))}

          {/* Uprights: a front edge and the two sides that wall each section */}
          {uprights.map((x) => (
            <Fragment key={`upright-${x}`}>
              <div
                className={styles.board}
                style={{ left: x, top: 0, width: plank, height: worldHeight, transform: `translateZ(${depth}px)` }}
              />
              <div
                className={styles.board}
                data-face="side"
                style={{
                  left: x - depth / 2,
                  top: 0,
                  width: depth,
                  height: worldHeight,
                  transform: `translateZ(${depth / 2}px) rotateY(-90deg)`,
                }}
              />
              <div
                className={styles.board}
                data-face="side"
                style={{
                  left: x + plank - depth / 2,
                  top: 0,
                  width: depth,
                  height: worldHeight,
                  transform: `translateZ(${depth / 2}px) rotateY(90deg)`,
                }}
              />
            </Fragment>
          ))}

          {sections.map((content, i) => {
            const cell = cellFrame(i, cols);
            return (
              <div
                key={i}
                className={styles.section}
                style={{ left: cell.x, top: cell.y, width: cell.width, height: cell.height }}
              >
                <div className={styles.row} style={{ transform: `translateZ(${depth / 2}px)` }}>
                  {content}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
