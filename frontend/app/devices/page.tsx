import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import DevicesClient from './DevicesClient';

export const metadata: Metadata = {
  title: 'Devices · Goodreads Wrapped',
  robots: { index: false },
};

/** Dev only: the story on common phones side by side, and the pins that lay it out for each. */
export default function DevicesPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <DevicesClient />;
}
