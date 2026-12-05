import type { Metadata } from 'next';
import Player from '@/components/cutout/Player';

export const metadata: Metadata = {
  title: 'Cutout Studio · Play',
  robots: { index: false },
};

export default function PlayPage() {
  return <Player />;
}
