import type { Metadata } from 'next';
import SharedStory from './SharedStory';

const title = 'Someone shared their Goodreads Wrapped 2026';
const description = 'Watch their year in books, then make your own.';
const images = [{ url: '/og-image-2026.jpg', width: 1200, height: 630, type: 'image/jpeg' }];

// The same preview for every link: the story is after the #, which no server sees
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  robots: { index: false },
  alternates: { canonical: '/w' },
  openGraph: { title, description, url: '/w', type: 'website', images },
  twitter: { card: 'summary_large_image', title, description, images },
};

export default function SharedPage() {
  return <SharedStory />;
}
