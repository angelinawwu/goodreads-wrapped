'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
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
  // Dev only (/capture): a test reader played as it is, never saved over the session's own story
  const [played, setPlayed] = useState<WrappedStats | null>(null);

  useEffect(() => {
    standInForDevice();
    if (playTestReader(setPlayed)) return;
    // Read storage directly: during hydration `stats` is still the server's null
    if (!loadStats()) router.replace('/');
  }, [router]);

  const shown = played ?? stats;
  return (
    <>
      {/* Keeps Next's dev badge out of /capture's recordings */}
      {played && <style>{'nextjs-portal { display: none !important; }'}</style>}
      {shown ? <BookStory stats={shown} /> : blank}
    </>
  );
}

/**
 * Dev only: /wrapped?reader=<id> plays one of the story check's made-up readers
 * (npm run story:check -- --dump public/dev-readers.json writes them; that file is
 * gitignored), saved as this session's story. /wrapped?play=<id> plays one without
 * saving it, as /capture embeds it. Returns whether it took over.
 */
function playTestReader(play: (stats: WrappedStats) => void): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  const q = new URLSearchParams(window.location.search);
  const id = q.get('play') ?? q.get('reader');
  if (!id) return false;
  fetch('/dev-readers.json')
    .then((r) => r.json() as Promise<Record<string, { stats: WrappedStats }>>)
    .then((all) => {
      if (!all[id]) throw new Error(`No test reader "${id}": try ${Object.keys(all).join(', ')}`);
      if (q.has('play')) return play(all[id].stats);
      saveStats(all[id].stats);
      const url = new URL(window.location.href);
      url.searchParams.delete('reader');
      window.location.replace(url);
    })
    .catch((e) => console.error(e));
  return true;
}

/**
 * Dev only: /wrapped?device=<id>&safe=<top>,<bottom>,<sides> plays as that phone would
 * show it (as /devices embeds it): no desktop phone shell, and the phone's safe-area
 * insets in CSS px standing in for env(), which a frame doesn't have.
 */
function standInForDevice() {
  if (process.env.NODE_ENV === 'production') return;
  const q = new URLSearchParams(window.location.search);
  const device = q.get('device');
  if (!device) return;
  const root = document.documentElement;
  root.dataset.device = device;
  const [top = 0, bottom = 0, x = 0] = (q.get('safe') ?? '').split(',').map((n) => Number(n) || 0);
  root.style.setProperty('--safe-top', `${top}px`);
  root.style.setProperty('--safe-bottom', `${bottom}px`);
  root.style.setProperty('--safe-x', `${x}px`);
}
