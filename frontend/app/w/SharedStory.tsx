'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { standInForDevice } from '@/components/diorama/devDevice';
import { unpackStory } from '@/lib/wrapped/share';

const blank = <div className="min-h-dvh bg-[#141210]" />;
const BookStory = dynamic(() => import('@/components/diorama/BookStory'), { ssr: false, loading: () => blank });

const subscribe = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/** Plays the Wrapped packed into this page's own address (lib/wrapped/share) */
export default function SharedStory() {
  // null on the server, which never sees the hash
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => null);
  const tokens = useMemo(() => (hash === null ? null : unpackStory(hash)), [hash]);

  useEffect(() => standInForDevice(), []);

  if (hash === null) return blank;
  if (tokens) return <BookStory key={hash} tokens={tokens} shared />;
  return (
    <main className="grid min-h-dvh place-items-center bg-[#1b1915] px-6 text-center text-[#f4ecdc]">
      <div className="max-w-sm">
        <h1 className="font-serif text-2xl italic">This link is missing a piece</h1>
        <p className="mt-3 text-[15px] leading-relaxed opacity-75">
          It may have been cut short on the way. Ask for it again, and copy the whole thing.
        </p>
        <Link href="/" className="mt-6 inline-block rounded-full bg-[#f4ecdc] px-5 py-2.5 text-sm font-medium text-[#1b1915]">
          Make your own
        </Link>
      </div>
    </main>
  );
}
