'use client';

import { useEffect, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { loadStats } from '@/lib/wrapped/store';

const blank = <div className="min-h-dvh bg-[#141210]" />;

// The book draws with WebGL and the browser's fonts: nothing to render on the server
const BookStory = dynamic(() => import('@/components/diorama/BookStory'), { ssr: false, loading: () => blank });

const subscribe = () => () => {};

export default function WrappedPage() {
  const router = useRouter();
  // The stats live in this browser only; the server render has nothing to show
  const stats = useSyncExternalStore(subscribe, loadStats, () => null);

  useEffect(() => {
    // Read storage directly: during hydration `stats` is still the server's null
    if (!loadStats()) router.replace('/make');
  }, [router]);

  return stats ? <BookStory stats={stats} /> : blank;
}
