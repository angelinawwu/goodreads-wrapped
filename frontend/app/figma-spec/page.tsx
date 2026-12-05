import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import FigmaSpec from './FigmaSpec';

export const metadata: Metadata = {
  title: 'Cutout Studio · Figma spec',
  robots: { index: false },
};

/** Dev-only: exports Studio geometry for the Figma rebuild. See docs/figma-handoff.md. */
export default function FigmaSpecPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <FigmaSpec />;
}
