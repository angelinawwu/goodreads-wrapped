import type { Metadata } from 'next';
import Studio from '@/components/diorama/Studio';

export const metadata: Metadata = {
  title: 'Diorama Studio',
  robots: { index: false },
};

export default function DioramaPage() {
  return <Studio />;
}
