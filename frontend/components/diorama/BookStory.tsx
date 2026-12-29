'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import book from '@/designs/diorama/p_9u4o5t4fpq.json';
import pins from '@/designs/responsive.json';
import { shareLink } from '@/lib/wrapped/share';
import type { Project } from './model';
import Player from './Player';
import { devFit } from './devDevice';
import type { Responsive } from './responsive';

/**
 * The 2026 story as Diorama Studio's book plays it: the book drawn with the
 * reader's tokens, from the story backend (/wrapped) or out of a link (/w). Full
 * screen, laid out for the phone's shape, once designs/responsive.json is
 * turned on (in /devices).
 */
export default function BookStory({ tokens, shared }: { tokens: Record<string, string>; /** Opened from someone's link, not made in this tab */ shared?: boolean }) {
  const router = useRouter();
  const link = useMemo(() => (shared ? undefined : shareLink(tokens)), [shared, tokens]);
  const [responsive] = useState(() => devFit(pins as Responsive));
  return <Player book={book as unknown as Project} tokens={tokens} responsive={responsive} link={link} shared={shared} onDone={() => router.push('/')} />;
}

