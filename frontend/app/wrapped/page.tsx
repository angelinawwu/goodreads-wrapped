'use client';

import { useEffect, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { loadStats, saveStats } from '@/lib/wrapped/store';
import type { WrappedStats } from '@/lib/wrapped/types';

const blank = <div className="min-h-dvh bg-[#141210]" />;

// The book draws with WebGL and the browser's fonts: nothing to render on the server
const BookStory = dynamic(() => import('@/components/diorama/BookStory'), { ssr: false, loading: () => blank });

const subscribe = () => () => {};

export default function WrappedPage() {
  const router = useRouter();
  // The stats live in this browser only; the server render has nothing to show
  const stats = useSyncExternalStore(subscribe, loadStats, () => null);

  useEffect(() => {
    if (playTestReader()) return;
    // Read storage directly: during hydration `stats` is still the server's null
    if (!loadStats()) router.replace('/make');
  }, [router]);

  return stats ? <BookStory stats={stats} /> : blank;
}

/**
 * Dev only: /wrapped?reader=<id> plays one of the story check's made-up readers
 * (npm run story:check -- --dump public/dev-readers.json writes them; that file is
 * gitignored). Returns whether it took over.
 */
function playTestReader(): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  const id = new URLSearchParams(window.location.search).get('reader');
  if (!id) return false;
  fetch('/dev-readers.json')
    .then((r) => r.json() as Promise<Record<string, { stats: WrappedStats }>>)
    .then((all) => {
      if (!all[id]) throw new Error(`No test reader "${id}": try ${Object.keys(all).join(', ')}`);
      saveStats(all[id].stats);
      const url = new URL(window.location.href);
      url.searchParams.delete('reader');
      window.location.replace(url);
    })
    .catch((e) => console.error(e));
  return true;
}
