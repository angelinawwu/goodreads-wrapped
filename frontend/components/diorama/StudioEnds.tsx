'use client';

import { useMemo } from 'react';
import { create } from 'zustand';
import { sampleOf } from './data';
import { cardsFor, endKitOf } from './ends';
import type { EndCard, Project } from './model';
import PlayerEnds from './PlayerEnds';
import { useStudio } from './store';

/**
 * The end cards in the Studio's Present: after the last screen, the cards the
 * sample reader gets, as the story shows them (PlayerEnds). Switch the sample
 * reader (the book's inspector) to see another reader's.
 */

const useEnds = create<{ open: boolean }>(() => ({ open: false }));

export const endsOpen = () => useEnds.getState().open;
export const closeEnds = () => useEnds.setState({ open: false });

/** The cards the sample reader gets, in the order the story shows them */
export function sampleCards(p: Project): EndCard[] {
  const picks = cardsFor(endKitOf(p), sampleOf(p));
  return [picks.classic, picks.archetype, picks.genre].filter((c) => !!c);
}

/** Opens the end cards, if the sample reader gets any. True when it did. */
export function openEnds() {
  if (!sampleCards(useStudio.getState().project).length) return false;
  useEnds.setState({ open: true });
  return true;
}

export default function StudioEnds({ onAgain, onDone }: { onAgain: () => void; onDone: () => void }) {
  const open = useEnds((st) => st.open);
  const project = useStudio((st) => st.project);
  const cards = useMemo(() => sampleCards(project), [project]);
  if (!open || !cards.length) return null;
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
      <div style={{ position: 'relative', height: '100%', aspectRatio: `${project.frame.w} / ${project.frame.h}`, maxWidth: '100%' }}>
        <PlayerEnds project={project} cards={cards} onAgain={onAgain} onDone={onDone} doneLabel="Stop presenting" onBack={closeEnds} />
      </div>
    </div>
  );
}
