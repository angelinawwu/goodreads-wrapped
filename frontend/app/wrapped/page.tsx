'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { standInForDevice } from '@/components/diorama/devDevice';
import { loadStats, saveStats } from '@/lib/wrapped/store';
import { storyAndTokens } from '@/lib/wrapped/story';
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
  const tokens = useMemo(() => shown && storyAndTokens(shown).tokens, [shown]);
  return (
    <>
      {/* Keeps Next's dev badge out of /capture's recordings */}
      {played && <style>{'nextjs-portal { display: none !important; }'}</style>}
      {tokens ? <BookStory tokens={tokens} /> : blank}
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

