import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Newsreader } from 'next/font/google';
import './globals.css';
import { Analytics } from '@vercel/analytics/next';
import { DialRoot } from 'dialkit';
import 'dialkit/styles.css';

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-sans',
  axes: ['wdth', 'opsz'],
  display: 'swap',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  variable: '--font-serif',
  style: ['normal', 'italic'],
  axes: ['opsz'],
  display: 'swap',
});

const title = 'Goodreads Wrapped 2026';
const description =
  'Your year in books, from your Goodreads library export: books, pages, top authors, genres, hot takes and more.';

/**
 * The link preview. A JPEG under 300 KB so WhatsApp shows it too, at the
 * 1200x630 every platform crops to. A new file name gets crawlers that
 * cached the last one (Facebook, LinkedIn, Slack, iMessage) to fetch it again.
 */
const ogImage = {
  url: '/og-image-2026.jpg',
  width: 1200,
  height: 630,
  type: 'image/jpeg',
  alt: 'Goodreads Wrapped 2026, in white blackletter over botanical cutouts of leaves and a red flower',
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title: { default: title, template: `%s | ${title}` },
  description,
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  keywords: ['goodreads', 'goodreads wrapped', 'goodreads wrapped 2026', 'reading stats', 'year in books', 'reading wrapped'],
  openGraph: {
    title,
    description,
    url: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
    siteName: title,
    locale: 'en_US',
    type: 'website',
    images: [ogImage],
  },
  twitter: { card: 'summary_large_image', title, description, images: [ogImage] },
  alternates: { canonical: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000' },
};

export const viewport: Viewport = {
  themeColor: '#1b1915',
  viewportFit: 'cover',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${bricolage.variable} ${newsreader.variable} antialiased`}>
        {children}
        <DialRoot />
        <Analytics />
      </body>
    </html>
  );
}
