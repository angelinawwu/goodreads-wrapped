import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Capture from './Capture';

export const metadata: Metadata = { title: 'Capture', robots: { index: false } };

/** Dev-only: every test reader's end cards as large PNGs, and their story recorded as video. */
export default function CapturePage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Capture />;
}
