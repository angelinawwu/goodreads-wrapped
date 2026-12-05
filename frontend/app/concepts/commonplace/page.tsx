import type { Metadata } from 'next';
import Gallery from '@/components/commonplace/Gallery';

export const metadata: Metadata = {
  title: 'Commonplace · brand concept',
  robots: { index: false },
};

export default async function CommonplacePage({ searchParams }: { searchParams: Promise<{ s?: string; still?: string }> }) {
  const { s, still } = await searchParams;
  return <Gallery only={s} still={still !== undefined} />;
}
