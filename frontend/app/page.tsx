import type { Viewport } from 'next';
import StillWriting from '@/components/still-writing/StillWriting';

export const viewport: Viewport = {
  themeColor: '#4a2230',
  viewportFit: 'cover',
};

export default function Home() {
  return <StillWriting />;
}
