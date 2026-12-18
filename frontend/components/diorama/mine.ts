'use client';

import { toast } from 'sonner';
import { parseLibrary } from '@/lib/wrapped/csv';
import { buildWrapped } from '@/lib/wrapped/process';
import { storyAndTokens } from '@/lib/wrapped/story';
import { myReader, setMyReader } from './data';
import { useStudio } from './store';

/**
 * Playing the book as yourself: your Goodreads export, run through the same
 * story backend a real reader gets, becomes the studio's sample reader. It
 * stays in this browser (data.ts, myReader) and never goes into the book.
 */

const YEAR = 2026;

/** Redraws everything that shows the sample, without an edit (nothing in the book changed) */
function redraw() {
  useStudio.setState((s) => ({ project: { ...s.project } }));
}

/** Sets sample values: on your own reader while it's on, else on the book's sample (one undo step per tag) */
export function writeSample(patch: Record<string, string>, tag?: string) {
  const me = myReader();
  if (me) {
    setMyReader({ ...me, values: { ...me.values, ...patch } });
    redraw();
    return;
  }
  useStudio.getState().edit((p) => ({ ...p, sample: { ...p.sample, ...patch } }), tag);
}

export function forgetMyReader() {
  setMyReader(null);
  redraw();
}

/** Reads a Goodreads library export, looks its books up and makes it the sample reader */
export async function loadMyLibrary(file: File) {
  const id = toast.loading('Reading your library…');
  try {
    const library = parseLibrary(await file.text());
    const stats = await buildWrapped(library, YEAR, (_, done, total) => toast.loading(`Looking up your ${YEAR} books… ${done} of ${total}`, { id }));
    const { story, tokens } = storyAndTokens(stats);
    setMyReader({ values: tokens, label: `${stats.books.length} books in ${YEAR}` });
    redraw();
    toast.success('You’re the sample reader now', { id, description: `${story.shown.length} beats, ${tokens.archetype || 'no archetype'}. Kept in this browser only.` });
  } catch (err) {
    toast.error('Couldn’t read that export', { id, description: err instanceof Error ? err.message : undefined });
  }
}
