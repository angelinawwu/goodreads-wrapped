import type { CSSProperties, ReactNode } from 'react';
import { inkOn, inkVar, type Surface } from '@/lib/wrapped/inks';
import styles from './bookshelf.module.css';

export interface BookProps {
  /** Cover width, height and spine thickness, in world pixels */
  width: number;
  height: number;
  depth: number;
  ink: Surface;
  /** Face-out shows the cover; spine-out turns the book a quarter so only the spine shows */
  facing?: 'cover' | 'spine';
  /** Swing the front cover open on its spine to show the first page */
  open?: boolean;
  cover?: ReactNode;
  spine?: ReactNode;
  page?: ReactNode;
  /** Makes the book pressable */
  onClick?: () => void;
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * A book as a real box: front cover, spine, back cover and page block, each a flat
 * plane. Its slot takes the space the book occupies on the shelf.
 */
export default function Book({
  width,
  height,
  depth,
  ink,
  facing = 'cover',
  open = false,
  cover,
  spine,
  page,
  onClick,
  label,
  className = '',
  style,
}: BookProps) {
  const Slot = onClick ? 'button' : 'div';
  return (
    <Slot
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={label}
      aria-expanded={onClick && page ? open : undefined}
      className={`${styles.slot} ${className}`}
      style={{ width: facing === 'cover' ? width : depth, height, ...style }}
    >
      <div
        className={styles.book}
        data-facing={facing}
        data-open={open || undefined}
        style={
          {
            '--w': `${width}px`,
            '--h': `${height}px`,
            '--d': `${depth}px`,
            '--book-ink': inkVar(ink),
            '--book-on': inkOn(ink),
          } as CSSProperties
        }
      >
        <div className={`${styles.face} ${styles.back}`} />
        <div className={`${styles.face} ${styles.spine}`}>{spine}</div>
        <div className={`${styles.face} ${styles.foreEdge}`} />
        <div className={`${styles.face} ${styles.topEdge}`} />
        <div className={`${styles.face} ${styles.page}`} aria-hidden={!open} inert={!open}>
          {page}
        </div>
        <div className={styles.cover}>
          <div className={`${styles.face} ${styles.coverFront}`}>{cover}</div>
          <div className={`${styles.face} ${styles.coverInside}`} />
        </div>
      </div>
    </Slot>
  );
}
