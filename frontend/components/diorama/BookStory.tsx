'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import book from '@/designs/diorama/p_9u4o5t4fpq.json';
import pins from '@/designs/responsive.json';
import { storyAndTokens } from '@/lib/wrapped/story';
import type { WrappedStats } from '@/lib/wrapped/types';
import type { Project } from './model';
import Player from './Player';
import type { Responsive } from './responsive';

/**
 * The 2026 story as Diorama Studio's book plays it: the reader's stats run
 * through the story backend into tokens, and the book drawn with them. Full
 * screen, laid out for the phone's shape, once designs/responsive.json is
 * turned on (in /devices).
 */
export default function BookStory({ stats }: { stats: WrappedStats }) {
  const router = useRouter();
  const tokens = useMemo(() => storyAndTokens(stats).tokens, [stats]);
  const [responsive] = useState(() => devFit(pins as Responsive));
  return <Player book={book as unknown as Project} tokens={tokens} responsive={responsive} onDone={() => router.push('/')} />;
}

/** Dev only: ?fit=device plays full screen with the saved pins, ?fit=design letterboxed, whichever is saved */
function devFit(saved: Responsive): Responsive {
  if (process.env.NODE_ENV === 'production') return saved;
  const fit = new URLSearchParams(window.location.search).get('fit');
  return fit ? { ...saved, enabled: fit === 'device' } : saved;
}
