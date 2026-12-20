import { explicitTextCues, fullShadows, matchTravelEases, upgradeLayers, type Layer, type Project, type ShowWhen } from './model';

/**
 * Ties the 2026 book to the reader's data, once, where it was drawn with
 * stand-ins: the favourites were five pasted covers, the stars a fixed four
 * and a half, the height always in centimeters, the hot take always a
 * villain's. After this every screen shows the reader's own, and screens
 * whose beat a reader doesn't get are skipped for them (Screen.when).
 *
 * It runs when the book loads, in the Studio and in the player, so the
 * change is in whichever copy of the book is newest. Every step checks the
 * layer is still what it was drawn as, and leaves it be if it isn't. Once
 * done the book says so (readerLinked), so whatever you change afterwards
 * in the Studio stays changed.
 */

const BOOK = 'p_9u4o5t4fpq';

const at = (token: string, value: number): ShowWhen => ({ token, op: '>=', value });
const under = (token: string, value: number): ShowWhen => ({ token, op: '<', value });
const exactly = (token: string, value: number): ShowWhen => ({ token, op: '=', value });

/** Screens that only play for readers who get their beat */
const PLAYS_WHEN: Record<string, ShowWhen> = {
  s_umo0yg821z: at('showFavourites', 1), // top 5 books
  s_diuvu3vqiu: at('showHeight', 1), // how tall
  // The stars need an average to hang: two ratings or more (the rating beat also talks to readers who never rate)
  s_u3mmgzq1o6: at('halfStars', 1), // night, turning to the stars
  s_wrlojwx7wl: at('halfStars', 1), // stars
  s_8nnf21mta6: at('showTopAuthor', 1), // "…you've got one to thank"
  s_snxqr7x4nd: at('showTopAuthor', 1), // their name
  s_rhnhh4jfta: at('showGenre', 1), // genre doorways
  s_1c4j0g4cen: at('showGenre', 1), // top genre
  s_8xjnzxlogt: at('showGenres', 1), // genre bars
  s_myg95dc63l: at('showDarker', 1), // the darker turn
  s_se08no9x0s: at('showPile', 1), // want-to-read pile
  s_69jwkvp69o: at('showPile', 1), // at your pace
  // The hot take needs a book to talk about: a villain's or a soft spot's
  s_u27zeoljbo: at('hotTakeRating', 1),
  s_0dtqtv3s7r: at('hotTakeRating', 1),
  s_lgkljc61b0: at('hotTakeRating', 1),
};

/** Copy that only said the usual case, and the token that says every case (its default reads exactly the same) */
const RETEXT: [id: string, was: string, now: string][] = [
  ['l_1nq9qcl11b', 'This year you finished {books} books.', '{booksLine}'],
  ['l_gxqlwm5y9n', '{heightCm}', '{height}'],
  ['l_f26ddl55fy', 'centimeters tall.', '{heightUnit} tall.'],
  ['l_lvarmpge2d', 'You gave {hotTake} {hotTakeRating} stars, compared to the average of {hotTakeAvg}.', 'You gave {hotTake} {hotTakeStars}, compared to the average of {hotTakeAvg}.'],
];

/** The five pasted covers, left to right, and the favourite each becomes */
const FAVOURITES = ['l_dk202d2ca7', 'l_ksb3gvcs8d', 'l_otnsbb4qpx', 'l_emqk4olh9t', 'l_yo145zr0uc'];

/** The four whole stars, left to right, and the half star after them */
const STARS = ['l_5kutmep6cy', 'l_m9b4orn2v4', 'l_rulki306th', 'l_jtxvp88jiq'];
const HALF = 'l_lq1dbena0l';
const STAR_PIECE = 'c_6fsb1afogh';
const HALF_PIECE = 'c_0ek40qa0ff';

const VILLAIN = 'l_t7as3r708c';
const PACE = ['l_urt2irau87', 'l_1u2jqe9ght'];

const textOf = (l: Layer | undefined) => (l?.source.kind === 'text' ? l.source.text : null);

/** Moves a layer and its x/y keys by (dx, dy) */
function shifted(l: Layer, dx: number, dy: number, dz = 0): Layer {
  const tracks = { ...l.tracks };
  if (tracks.x) tracks.x = tracks.x.map((k) => ({ ...k, v: k.v + dx }));
  if (tracks.y) tracks.y = tracks.y.map((k) => ({ ...k, v: k.v + dy }));
  if (tracks.z) tracks.z = tracks.z.map((k) => ({ ...k, v: k.v + dz }));
  return { ...l, x: l.x + dx, y: l.y + dy, z: l.z + dz, tracks };
}

export function linkReaderData(p: Project): Project {
  if (p.id !== BOOK || p.readerLinked) return p;
  let layers = [...p.layers];
  const find = (id: string) => layers.find((l) => l.id === id);
  const put = (l: Layer) => (layers = layers.map((x) => (x.id === l.id ? l : x)));
  const insert = (l: Layer, beside: string, after: boolean) => {
    if (find(l.id)) return;
    const i = layers.findIndex((x) => x.id === beside);
    layers.splice(after ? i + 1 : i, 0, l);
  };

  // Screens a reader may not get
  const screens = p.screens.map((sc) => (PLAYS_WHEN[sc.id] && !sc.when ? { ...sc, when: PLAYS_WHEN[sc.id] } : sc));

  // Lines that say every case, not just the usual one
  for (const [id, was, now] of RETEXT) {
    const l = find(id);
    if (l?.source.kind === 'text' && l.source.text === was) put({ ...l, source: { ...l.source, text: now } });
  }

  // The favourites: the reader's own five covers where the pasted ones were, the same width
  FAVOURITES.forEach((id, i) => {
    const l = find(id);
    if (l?.source.kind !== 'asset') return;
    const assetId = l.source.id;
    const asset = p.assets.find((a) => a.id === assetId);
    if (!asset) return;
    put({ ...l, name: `Favourite ${i + 1}`, source: { kind: 'cover', slot: `top${i + 1}` }, scale: (l.scale * asset.w) / 200 });
  });

  // The stars: as many as the reader's average, to the nearest half. Each place has a whole
  // star and a half one, the half showing only for a ½. The half was cut from the whole
  // star's left side, so it sits that far left of the star's centre, turned with it.
  const star = p.cutouts.find((c) => c.id === STAR_PIECE)?.bbox;
  const half = p.cutouts.find((c) => c.id === HALF_PIECE)?.bbox;
  const halfLayer = find(HALF);
  if (star && half && halfLayer?.source.kind === 'cutout' && halfLayer.source.id === HALF_PIECE) {
    // From the whole star's centre to the half's, in piece px (y down)
    const off = { x: half.x + half.w / 2 - (star.x + star.w / 2), y: half.y + half.h / 2 - (star.y + star.h / 2) };
    /** Where the half's centre is from a star's, in world units, for a star at this scale and roll */
    const toHalf = (scale: number, rotation: number) => {
      const r = (rotation * Math.PI) / 180, x = off.x * scale, y = -off.y * scale;
      return { x: x * Math.cos(r) - y * Math.sin(r), y: x * Math.sin(r) + y * Math.cos(r) };
    };
    STARS.forEach((id, i) => {
      const l = find(id);
      if (l?.source.kind !== 'cutout' || l.source.id !== STAR_PIECE) return;
      put({ ...l, when: at('halfStars', 2 * (i + 1)) });
      const d = toHalf(l.scale, l.rotation);
      // Just behind the whole star, so the whole one covers it
      insert({ ...shifted(l, d.x, d.y, -1), id: `${id}h`, name: `${l.name} · half`, source: { kind: 'cutout', id: HALF_PIECE }, when: exactly('halfStars', 2 * (i + 1) - 1) }, id, false);
    });
    put({ ...halfLayer, when: exactly('halfStars', 9) });
    const d = toHalf(halfLayer.scale, halfLayer.rotation);
    insert({ ...shifted(halfLayer, -d.x, -d.y, 1), id: `${HALF}w`, name: `${halfLayer.name} · whole`, source: { kind: 'cutout', id: STAR_PIECE }, when: at('halfStars', 10) }, HALF, true);
  }

  // The hot take: a villain's line for a villain, a soft spot's for the rest
  const villain = find(VILLAIN);
  if (textOf(villain) === 'You were a bit of a supervillain at times.' && villain?.source.kind === 'text') {
    put({ ...villain, when: at('isVillain', 1) });
    insert({ ...villain, id: `${VILLAIN}s`, name: 'Caption · soft spot', source: { ...villain.source, text: 'No villain arc here. Just a soft spot or two.' }, when: under('isVillain', 1) }, VILLAIN, true);
  }

  // At your pace: only with a pace to go by. Without one, the line that knows why (an empty pile, or no pace)
  const pace = find(PACE[0]);
  if (textOf(pace) === "At your pace, you'll finish in {wantToReadDoneBy}." && pace?.source.kind === 'text') {
    for (const id of PACE) {
      const l = find(id);
      if (l) put({ ...l, when: at('wantToReadDoneBy', 1) });
    }
    insert({ ...pace, id: `${PACE[0]}a`, name: 'Caption · no pace', source: { ...pace.source, text: '{pileAside}' }, when: under('wantToReadDoneBy', 1) }, PACE[0], true);
  }

  return { ...p, screens, layers, readerLinked: true };
}

/** The night sky's screen, between the height and the stars */
const NIGHT = 's_u3mmgzq1o6';

/**
 * Hangs the 2026 book's stars, once, on a book that was linked before this:
 * - The night sky isn't a stop of its own, only the first half of a two-step move
 *   from the height to the stars: it turns in, then the stars drop, without a tap between.
 * - One star a place: a half only shows for the reader's ½, never under a whole one
 *   (the two pieces were cut apart, so the half peeked out round the whole one's edges).
 * - Every star hangs on a string from the top of the frame, straight up whatever its turn.
 */
export function hangStars(p: Project): Project {
  if (p.id !== BOOK || p.starsHung || !p.readerLinked) return p;
  const halves = new Map<string, number>(STARS.map((id, i) => [`${id}h`, 2 * (i + 1) - 1]));
  halves.set(HALF, 9);
  const stars = new Set([...STARS, ...halves.keys(), `${HALF}w`]);
  const layers = p.layers.map((l) => {
    if (!stars.has(l.id)) return l;
    const half = halves.get(l.id);
    // Only a half still shown from its count up is changed, not one you've since set yourself
    const when = half !== undefined && l.when?.token === 'halfStars' && l.when.op === '>=' && l.when.value === half ? exactly('halfStars', half) : l.when;
    return { ...l, when, hang: true };
  });
  const screens = p.screens.map((sc) => (sc.id === NIGHT && !sc.advance ? { ...sc, advance: 'auto' as const } : sc));
  return { ...p, screens, layers, starsHung: true };
}

/** Brings a book saved by any older Studio up to date, as the Studio and the player both load it */
export const upgradeBook = (p: Project) => hangStars(linkReaderData(upgradeLayers(explicitTextCues(fullShadows(matchTravelEases(p))))));
