import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { TOKENS } from '../story/token-list';
import dictionary from './dictionary-v1.json';

/**
 * A finished Wrapped as a link. The link *is* the Wrapped: the words, numbers and
 * cover addresses its screens show, packed after the #, which browsers never send
 * to a server. So nothing is stored anywhere, nothing expires, and there's nothing
 * to look up: a link can only come from a Wrapped someone made.
 *
 *   /w#1<packed story><checksum>
 *
 * Links live for as long as people keep them, so version 1 is frozen:
 * - FIELDS may only grow at the end, never lose or reorder an entry;
 * - dictionary-v1.json must never change (it's what makes links short).
 * Anything else is a new version. The story check decodes a link made on day one.
 */
const VERSION = '1';

/** Everything the story's screens and end cards read. Left out on purpose: review quotes, and anything no screen shows. */
export const FIELDS = [
  'year', 'books', 'pages', 'height', 'heightUnit', 'avgRating', 'halfStars', 'hasAverage', 'genres',
  'cardAuthor', 'cardGenre', 'topAuthor', 'topAuthorTied', 'topAuthorInitial', 'hasTopAuthorPhoto', 'topAuthorPhoto',
  'top1Title', 'top1Author', 'top1Cover', 'top2Title', 'top2Author', 'top2Cover', 'top3Title', 'top3Author', 'top3Cover',
  'top4Title', 'top4Author', 'top4Cover', 'top5Title', 'top5Author', 'top5Cover',
  'genre1', 'genre1Pct', 'genre2', 'genre2Pct', 'genre3', 'genre3Pct', 'genre4', 'genre4Pct', 'genre5', 'genre5Pct',
  'door1', 'door2', 'door3', 'doorOrder',
  'wantToRead', 'wantToReadDoneBy', 'dnf',
  'hotTake', 'hotTakeAuthor', 'hotTakeCover', 'hotTakeRating', 'hotTakeStars', 'hotTakeAvg', 'isVillain',
  'archetype', 'archetypeId', 'archetypeLine',
  'booksLine', 'booksAside', 'favouritesLine', 'heightAside', 'ratingAside', 'authorsSay', 'topAuthorWas', 'topAuthorAside',
  'guessPrompt', 'guessRight', 'guessClose', 'darkerLine', 'pileLine', 'pileAside', 'pileQuip', 'dnfLine', 'dnfAside',
  'hotTakeLine', 'hotTakeAside', 'roleLine', 'drumrollLine',
  'showFavourites', 'showHeight', 'showRating', 'showTopAuthor', 'showGuess', 'showGenre', 'showGenres',
  'showDarker', 'showPile', 'showDnf', 'showHotTake',
] as const;

/** Filled in by the player as the reader picks a window, so never in a link */
export const PLAYED = new Set(['guessVerdict', 'guessLocked']);

const SEP = '\n';
const DICTIONARY = strToU8(dictionary.join(SEP));
/** Far past any real story (they run to about 500 characters) */
const MAX_LINK = 8000;
const MAX_VALUE = 800;

/** The only places a story's pictures come from. A link is anyone's to edit, so nothing else is loaded. */
const IMAGE_HOST = /^(covers\.openlibrary|(upload|thumb)\.wikimedia)\.org$/;
const IMAGES = new Set<string>(['top1Cover', 'top2Cover', 'top3Cover', 'top4Cover', 'top5Cover', 'hotTakeCover', 'topAuthorPhoto']);

function safeImage(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && IMAGE_HOST.test(u.host) ? url : '';
  } catch {
    return '';
  }
}

/** Four letters or digits: catches a link cut short in a message, and ends it on a character no app trims off */
function checksum(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return ((h >>> 0) % 36 ** 4).toString(36).padStart(4, '0');
}

const toBase64Url = (bytes: Uint8Array) => btoa(strFromU8(bytes, true)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (s: string) => strToU8(atob(s.replace(/-/g, '+').replace(/_/g, '/')), true);

/** A story's tokens, packed for after the # of a link */
export function packStory(tokens: Record<string, string>): string {
  const values = FIELDS.map((id) => (tokens[id] ?? '').replace(/\s+/g, ' '));
  const body = VERSION + toBase64Url(deflateSync(strToU8(values.join(SEP)), { level: 9, mem: 12, dictionary: DICTIONARY }));
  return body + checksum(body);
}

/** The tokens in a link's hash, every one present, or null when it isn't a whole link */
export function unpackStory(hash: string): Record<string, string> | null {
  const packed = hash.replace(/^#/, '');
  if (packed.length > MAX_LINK || !/^1[\w-]+$/.test(packed)) return null;
  const body = packed.slice(0, -4);
  if (checksum(body) !== packed.slice(-4)) return null;
  try {
    const values = strFromU8(inflateSync(fromBase64Url(body.slice(1)), { dictionary: DICTIONARY })).split(SEP);
    // What a link leaves out is blank: the book would otherwise fall back on its sample reader
    const tokens = Object.fromEntries(TOKENS.map((t) => [t.id, t.numeric ? '0' : '']));
    FIELDS.forEach((id, i) => {
      const v = (values[i] ?? '').slice(0, MAX_VALUE);
      if (v) tokens[id] = IMAGES.has(id) ? safeImage(v) : v;
    });
    if (!tokens.topAuthorPhoto) tokens.hasTopAuthorPhoto = '0';
    return tokens;
  } catch {
    return null;
  }
}

export const SHARE_PATH = '/w';
export const shareLink = (tokens: Record<string, string>) => `${window.location.origin}${SHARE_PATH}#${packStory(tokens)}`;
