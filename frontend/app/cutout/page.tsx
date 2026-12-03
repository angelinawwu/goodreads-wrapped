import type { Metadata } from 'next';
import CutoutStudio from '@/components/cutout/CutoutStudio';

export const metadata: Metadata = {
  title: 'Cutout Studio',
  robots: { index: false },
};

export default function CutoutPage() {
  return <CutoutStudio />;
}
