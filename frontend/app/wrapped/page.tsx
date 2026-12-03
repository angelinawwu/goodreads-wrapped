'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import StoryViewer from '@/components/story/StoryViewer';
import { loadStats } from '@/lib/wrapped/store';

const subscribe = () => () => {};

export default function WrappedPage() {
  const router = useRouter();
  // The stats live in this browser only; the server render has nothing to show
  const stats = useSyncExternalStore(subscribe, loadStats, () => null);

  useEffect(() => {
    // Read storage directly: during hydration `stats` is still the server's null
    if (!loadStats()) router.replace('/make');
  }, [router]);

  return stats ? <StoryViewer stats={stats} /> : <div className="min-h-dvh bg-paper" />;
}
