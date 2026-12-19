'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import book from '@/designs/diorama/p_9u4o5t4fpq.json';
import { storyAndTokens } from '@/lib/wrapped/story';
import type { WrappedStats } from '@/lib/wrapped/types';
import type { Project } from './model';
import Player from './Player';

/**
 * The 2026 story as Diorama Studio's book plays it: the reader's stats run
 * through the story backend into tokens, and the book drawn with them.
 */
export default function BookStory({ stats }: { stats: WrappedStats }) {
  const router = useRouter();
  const tokens = useMemo(() => storyAndTokens(stats).tokens, [stats]);
  return <Player book={book as unknown as Project} tokens={tokens} onDone={() => router.push('/make')} />;
}
