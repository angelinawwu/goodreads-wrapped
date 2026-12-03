import type { Metadata } from 'next';
import FoldStudio from '@/components/fold/FoldStudio';

export const metadata: Metadata = {
  title: 'Fold Studio',
  robots: { index: false },
};

export default function StudioPage() {
  return <FoldStudio />;
}
