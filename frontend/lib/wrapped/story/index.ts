/**
 * The 2026 story backend: stats in, a branched story and Diorama Studio tokens out.
 *
 *   const stats = await buildWrapped(library, 2026, onBook, shelves); // lib/wrapped/process.ts
 *   const { story, tokens } = storyAndTokens(stats);
 *   story.shown   // the beats this reader sees, in order, with their lines
 *   tokens        // { books: '14', booksLine: 'this year you finished 14 books.', showTopAuthor: '1', … }
 *
 * See docs/story-backend.md for how a Diorama Studio screen binds to it.
 */
import type { WrappedStats } from '../types';
import { storyFor } from './storyboard';
import { tokensFor } from './tokens';

export { storyFor, STORYBOARD, type BeatId, type Story, type StoryBeat, type StoryLine } from './storyboard';
export { tokensFor } from './tokens';
export { LINES, say, type LineId, type Rule } from './lines';
export { readerOf, type Reader, type Take, type GuessChoice } from './reader';
export { TOKENS, TOKEN_IDS, type Token } from './token-list';

export function storyAndTokens(stats: WrappedStats) {
  const story = storyFor(stats);
  return { story, tokens: tokensFor(story) };
}
