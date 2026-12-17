/**
 * Every {token} the story fills, for Diorama Studio's pickers (components/diorama/data.ts).
 * Kept free of imports so the Studio can load it without the story's machinery; the
 * story check (npm run story:check) fails if this list and tokensFor() ever disagree.
 *
 * Text tokens go in {braces} in a text layer. Numeric ones can also drive "show when"
 * and "fill from". Flags are 1 or 0: show a layer only for readers who get that beat.
 */
export type Token = { id: string; label: string; group: string; numeric?: boolean };

const BEATS = ['Intro', 'Books', 'Favourites', 'Height', 'Month', 'Rating', 'Authors', 'TopAuthor', 'Guess', 'Genre', 'Genres', 'Darker', 'Pile', 'Dnf', 'HotTake', 'Role', 'Drumroll', 'Archetype', 'Summary'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const TOKENS: Token[] = [
  { id: 'year', label: 'Year', group: 'Reading', numeric: true },
  { id: 'books', label: 'Books finished', group: 'Reading', numeric: true },
  { id: 'lastYear', label: 'Books finished last year', group: 'Reading', numeric: true },
  { id: 'audiobooks', label: 'Audiobooks', group: 'Reading', numeric: true },
  { id: 'pages', label: 'Pages', group: 'Reading', numeric: true },
  { id: 'heightCm', label: 'Stack height, cm', group: 'Reading', numeric: true },
  { id: 'height', label: 'Stack height (number)', group: 'Reading' },
  { id: 'heightUnit', label: 'Stack height unit', group: 'Reading' },
  { id: 'busiestMonth', label: 'Busiest month', group: 'Reading' },
  { id: 'busiestMonthBooks', label: 'Books that month', group: 'Reading', numeric: true },
  ...MONTHS.map((m, i) => ({ id: `month${i + 1}`, label: `Books in ${m}`, group: 'Months', numeric: true })),
  { id: 'avgRating', label: 'Average rating', group: 'Reading', numeric: true },
  { id: 'stars', label: 'Stars (average, rounded)', group: 'Reading', numeric: true },
  { id: 'authors', label: 'Authors', group: 'Authors', numeric: true },
  { id: 'topAuthor', label: 'Top author', group: 'Authors' },
  { id: 'topAuthorBooks', label: 'Books by them', group: 'Authors', numeric: true },
  { id: 'topQuote', label: 'Your line about them', group: 'Authors' },
  { id: 'topQuoteFrom', label: 'From your review of', group: 'Authors' },
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    { id: `genre${n}`, label: `Genre ${n}`, group: 'Genres' },
    { id: `genre${n}Pct`, label: `Genre ${n} share, %`, group: 'Genres', numeric: true },
  ]),
  { id: 'genres', label: 'Genres', group: 'Genres', numeric: true },
  ...[1, 2, 3, 4].map((n) => ({ id: `guess${n}`, label: `Door ${n}`, group: 'Genres' })),
  { id: 'guessAnswer', label: 'The right door (1–4)', group: 'Genres', numeric: true },
  { id: 'wantToRead', label: 'Want to read', group: 'The dark side', numeric: true },
  { id: 'wantToReadDoneBy', label: 'Pile done by (year)', group: 'The dark side', numeric: true },
  { id: 'dnf', label: 'Did not finish', group: 'The dark side', numeric: true },
  { id: 'currentlyReading', label: 'Currently reading', group: 'The dark side' },
  { id: 'hotTake', label: 'Hot take title', group: 'The dark side' },
  { id: 'hotTakeAuthor', label: 'Hot take author', group: 'The dark side' },
  { id: 'hotTakeRating', label: 'Your rating of it', group: 'The dark side', numeric: true },
  { id: 'hotTakeAvg', label: 'Everyone else’s', group: 'The dark side', numeric: true },
  { id: 'isVillain', label: 'Rated it lower (1) or higher (0)', group: 'The dark side', numeric: true },
  { id: 'archetype', label: 'Archetype', group: 'You' },
  { id: 'archetypeLine', label: 'Archetype subtitle', group: 'You' },
  { id: 'archetypeWhy', label: 'Why (the stats that won it)', group: 'You' },
  ...[1, 2, 3, 4, 5].flatMap((n) => [
    { id: `top${n}Title`, label: `Favourite ${n}`, group: 'Favourites' },
    { id: `top${n}Author`, label: `Favourite ${n} author`, group: 'Favourites' },
    { id: `top${n}Rating`, label: `Favourite ${n} stars`, group: 'Favourites', numeric: true },
    { id: `top${n}Cover`, label: `Favourite ${n} cover URL`, group: 'Favourites' },
  ]),
  { id: 'hotTakeCover', label: 'Hot take cover URL', group: 'The dark side' },

  // The copy, one token per line of lines.ts, already branched for this reader
  ...[
    ['introLine', '1 Intro'],
    ['booksLine', '2 Books'],
    ['booksAside', '2 Books, aside'],
    ['favouritesLine', '3 Favourites'],
    ['heightLine', '4 Height'],
    ['heightAside', '4 Height, aside'],
    ['monthLine', '5 Top month'],
    ['monthAside', '5 Top month, aside'],
    ['ratingLine', '6 Rating'],
    ['ratingAside', '6 Rating, aside'],
    ['authorsLine', '7 Authors'],
    ['authorsAside', '7 Authors, aside'],
    ['topAuthorLine', '8 Top author'],
    ['topAuthorAside', '8 Top author, aside'],
    ['guessLine', '9 Guess'],
    ['guessRight', '9 Guess: right door'],
    ['guessClose', '9 Guess: close'],
    ['guessWrong', '9 Guess: wrong'],
    ['guessSkip', '9 Guess: skipped'],
    ['genreLine', '10 Top genre'],
    ['genreAside', '10 Top genre, aside'],
    ['genresLine', '11 All genres'],
    ['darkerLine', '12 Darker turn'],
    ['pileLine', '13 Want to read'],
    ['pileAside', '13 Want to read, aside'],
    ['dnfLine', '13b Did not finish'],
    ['dnfAside', '13b Did not finish, aside'],
    ['hotTakeLine', '14 Hot take'],
    ['hotTakeAside', '14 Hot take, aside'],
    ['roleLine', '15 Real role'],
    ['drumrollLine', '16 Drumroll'],
    ['summaryLine', '18 Summary'],
  ].map(([id, label]) => ({ id, label, group: 'Lines' })),

  // 1 when this reader sees the beat
  ...BEATS.map((b) => ({ id: `show${b}`, label: `Shows: ${b}`, group: 'Show beat', numeric: true })),
];

export const TOKEN_IDS = new Set(TOKENS.map((t) => t.id));
