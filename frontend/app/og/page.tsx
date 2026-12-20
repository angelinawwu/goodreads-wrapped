import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import OgShot from './OgShot';

export const metadata: Metadata = { title: 'Open Graph image', robots: { index: false } };

/** Dev-only: draws the home diorama's backdrop at 1200×630 for public/og-image.png. */
export default function OgPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <OgShot />;
}
