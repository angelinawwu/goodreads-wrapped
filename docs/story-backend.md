# The 2026 story backend

Turns anyone's Goodreads library into the 2026 story: which beats they see, and
what each one says. It's built for Diorama Studio screens to bind to. It lives
in `frontend/lib/wrapped/story/`, is pure TypeScript with no React, and runs in
the browser, on a server, or in a script.

```
library (CSV export, or a profile via PirateReads)
  → buildWrapped()       lib/wrapped/process.ts   Open Library lookups, stats, other shelves,
                                                  the top author's quote and photo (lib/wrapped/author.ts)
  → storyAndTokens()     lib/wrapped/story        branched story + flat {token} map
  → Diorama screens      {tokens} in text, "show when", "fill from", cover slots
```

## Data sources

| Source | Status (2026-12-17) | Notes |
|---|---|---|
| **Library export (CSV)** | ✅ works for everyone | The richest source: real read dates, pages, rereads, custom shelves (faves, audiobooks), DNF. |
| PirateReads profile | ⛔ down | Every shelf returns 500, even public profiles: its server-side Goodreads cookie has stopped working. The app still tries it, and its errors now point to the export. |
| Goodreads RSS feeds | ✗ gone | `goodreads.com/review/list_rss/<id>?shelf=read` and `/user/updates_rss/<id>` return 404 for every user (re-tested 2026-12-17). Goodreads removed them, which is also why PirateReads stopped using them on 2026-11-14. Don't plan a "paste your profile" path on RSS. |
| [piloterr/goodreads-scraper](https://github.com/piloterr/goodreads-scraper) | ✗ can't be used | A paid API (key, 200 credits a call) with only book and search endpoints. It can't read a user's shelves. |
| [nesaku/BiblioReads](https://github.com/nesaku/BiblioReads) | ✗ can't be used | A Goodreads front-end for books, authors, quotes and lists, with no user or shelf pages. Its quote scraper would have been the author-quote source, but every public instance is now behind a bot wall (2026-12-20: biblioreads.vercel.app shows a Vercel Security Checkpoint, biblioreads.eu.org a Cloudflare challenge, bl.vern.cc has a broken certificate). Goodreads' own quote pages are behind the same kind of wall. |
| **[Wikiquote](https://en.wikiquote.org)** | ✅ author quotes | Free, open, CORS-enabled API. Has pages for most well-known authors (Le Guin, Tolkien, Márquez, King, bell hooks, John Green) and none for many newer ones (Becky Chambers, V.E. Schwab, Rebecca Yarros), so a miss is normal and falls back (below). |
| **Wikipedia, Open Library** | ✅ author photos | Wikipedia's portrait from its page summary (most authors), else Open Library's author photo (fewer, and some are odd). |

### The top author's quote and photo

`buildWrapped()` looks the top author up after the stats (`lib/wrapped/author.ts`),
in the browser, so there's no API route to allow in production. Only the
author's name leaves the browser. It waits at most 8 s; a slower lookup still
finishes and is cached (localStorage, 30 days) for next time.

- **Quote:** their Wikiquote page (the name as given, else a search result
  with the same name, so "J.R.R. Tolkien" finds "J. R. R. Tolkien"). A page is
  rejected when it's a disambiguation page or the person isn't a writer (a
  footballer with the same name), unless it names one of the reader's books.
  Quotes come from the page's own sections (never "Quotes about", "Disputed" or
  "Misattributed"), cleaned of wiki markup. A quote must be 40–240 characters,
  in English, not dialogue, and not sweary. A quote from a book the reader
  read this year wins; Wikiquote's bolded line in a long passage is preferred.
- **Fallbacks for the quote:** their words, else the reader's own strongest
  review line about one of their books, else none (`quoteKind` 2, 1, 0).
- **Photo:** Wikipedia's portrait (500 px), else Open Library's, else none. The
  Studio's portrait slot draws their initial, illuminated, in its place.
- **Ties** (two authors at the top) are never looked up: the story names
  everyone tied, so one face or quote would be wrong. "Unknown Author",
  "Anonymous" and blank names aren't looked up either.
- **Rate limits, timeouts, offline, garbage answers:** never an error. What
  couldn't be reached is left empty and not cached, so it's tried next time.

## What a story is

`storyAndTokens(stats)` returns:

- **`story.beats`**: every beat in storyboard order (`storyboard.ts`), each with
  `show` (does this reader see it) and its `lines`. Each line has its `text`
  and the `rule` that picked it, e.g. `{ text: 'down from 56 last year, but
  we're not counting. (we are.)', rule: 'down' }`.
- **`story.shown`**: just the beats this reader sees.
- **`tokens`**: one flat `{ id: string }` map, the same shape as the Studio's
  sample readers. Every token in `token-list.ts` is always present. A value the
  reader doesn't have is `''` for text or `'0'` for numbers, never
  `undefined`, `NaN` or a leftover `{token}`.

## Binding a Diorama screen

The Studio already resolves tokens from a map (`components/diorama/data.ts`):
`fillText`, `passes` (show when), `fillOf` (fill from) and `coverBook`. In the
Studio that map is a **sample reader**. Those samples are now generated by this
backend, so what you see while designing is exactly what a reader gets. To play
a real reader's story, hand those same functions `tokens` instead of
`sampleOf(project)`.

| You want | Use |
|---|---|
| A beat's copy | A text layer with `{booksLine}`, `{booksAside}`, … (group **Lines**) |
| A number in big type | `{books}`, `{height}` + `{heightUnit}`, `{avgRating}`, `{wantToRead}`, … |
| A layer only for readers who get the beat | Show when `showTopAuthor ≥ 1` (group **Show beat**) |
| A screen to skip for some readers | Skip the screen when its `show<Beat>` is `0`. A skipped beat's lines may be `''`. |
| "That many stars dangle" (beat 6) | Star *k* shows when `halfStars ≥ 2k`; a half star in its place when `halfStars ≥ 2k − 1` |
| Genre bar graph (beat 11) | Fill from `genre1Pct`…`genre5Pct`, max 100; names in `{genre1}`… |
| Wall of doors (beat 9) | Labels `{guess1}`…`{guess4}`; the right door is `guessAnswer` (1–4). After the pick, show `{guessRight}`, `{guessClose}`, `{guessWrong}` or `{guessSkip}`. The beat's `interaction` is `'choose'`. |
| Double doors (beat 16) | `interaction: 'hold'` |
| Covers | Slots `top1`…`top5` and `hotTake`. Real cover URLs are in `{top1Cover}`… and `{hotTakeCover}` (Open Library's, else Goodreads'). |
| Top author's photo (beat 8) | Insert → Cover → **Top author photo**: a cabinet card with their portrait in an oval (`{topAuthorPhoto}`), else their illuminated initial (`{topAuthorInitial}`). `hasTopAuthorPhoto` is 1 or 0. Credit is in `{topAuthorPhotoCredit}`. |
| Top author's quote (beat 8) | `{quoteIntro}` over `{quote}`, then `— {quoteBy}, {quoteFrom}`. Show when `quoteKind ≥ 1` (any quote) or `= 2` (only their own words). `{authorQuote}` is their words alone, `{topQuote}` the reader's alone. `{topAuthorAbout}` is Wikipedia's line on them ("American author (1929–2018)"). |
| Villain or soft spot (beat 14) | `isVillain` is 1 when they rated it lower, 0 when higher, so one screen can carry both looks. |

`storyboard` on each beat is its row in `storyboard.md`. **`dnf`** ("you
abandoned __ books") is a new beat between 13 and 14 with no row yet; skip it
until it has a screen.

## Every reader gets a story

The make page no longer turns anyone away. These are the edge cases and what
the backend does with each:

| Reader | What happens |
|---|---|
| 0 books this year | intro, books, pile, DNF, role, drumroll, **The Blank Page**, summary. Asides use last year's count or currently-reading. |
| Brand-new or empty library | The same, minus the dark chapter. The role line doesn't say "enough darkness". |
| Read books without dates | If any read book has a date read, only dated books count, as in Goodreads' Year in Books. If none does, each counts as finished the day it was added, except on days with 10+ added, which are an import. If that leaves nothing, the zero story says how many need dates. |
| Backfill (250 books "read" on one day) | Called out in the intro line, and left out of the Main Character score. |
| Never rates | Favourites come from their longest reviews, else their latest books. The rating and hot-take beats get "no evidence" lines. |
| All 5★, hater, one author, no repeat authors, ties | Each has its own branch (`lines.ts`). |
| Open Library knows nothing | Pages are estimated ("about"), and the genre beats are skipped. |
| Pile at the count cap | Shows as "7,680+". |
| Other profile shelves failed | Those beats are skipped. |
| Top author has no Wikiquote page, or no printable quote | `{quote}` is their own review line ("You said it best:"), else empty. |
| Top author has no photo anywhere, or it won't load | The portrait slot shows their initial. |
| Top author is a tie | No lookup, no quote (`quoteKind` 0), and the portrait slot hides itself. `topAuthorTied` is 1. |
| Top author is "Unknown Author" or blank | No lookup; the quote is the reader's own line if any, and the portrait shows an initial. |

## Sharing a story as a link

**Share link**, under the end cards' Share button, gives `/w#1…`, which plays the whole story for
anyone (`lib/wrapped/share/`). The link *is* the story: the tokens the book
shows, compressed after the `#`, which browsers never send to a server. So
there's no storage, no account and nothing to expire or delete, and "never
uploaded or saved" stays true. A link can only come out of a finished Wrapped:
there's no way in by link or username.

- About 350–600 characters. Review quotes are left out, and so is anything no
  screen shows.
- **Links last, so version 1 is frozen.** `FIELDS` may only grow at the end, and
  `dictionary-v1.json` must never change, even when the copy in `lines.ts` does
  (links carry their own words, so old ones keep the old copy). Anything else is
  a version 2. `story:check` opens a link made on day one, and fails when the
  book shows a token that links don't carry.
- Anyone can edit a link's text, so pictures only load from Open Library and
  Wikimedia, and a checksum turns away links cut short on the way.
- Vercel Analytics reports the full address, hash included.
  `components/SiteAnalytics.tsx` strips it; keep it that way.
- Every link has the same preview card, because no server sees whose it is. A
  link can't be revoked, either: whoever has it can watch it.

## Changing the copy

All copy is in `lib/wrapped/story/lines.ts`, as first-match tables:

```ts
booksAside: [
  { id: 'up', when: (r) => r.lastYear > 0 && r.n >= r.lastYear * 1.5, say: (r) => `up from ${fmt(r.lastYear)} last year. who hurt you? (in a good way.)` },
  …
  { id: 'few', when: always, say: 'small but mighty, like a good novella.' },
],
```

- Add a branch by inserting a rule above the one it should beat.
- `say` can be a list of variants. The reader's seed picks one, the same one
  every time.
- Every condition reads from `Reader` (`reader.ts`). Add a field there if a
  branch needs something new.
- Beat order and show rules are in `storyboard.ts`.
- A new line needs a token label in `token-list.ts`. The check fails until it
  has one.

## Checking it

```
npm run story:check --prefix frontend                   # 26 edge-case readers and the author lookup against a fake web; fails on anything broken
npm run story:check --prefix frontend -- --write        # also regenerate the Studio's sample readers
npm run story:check --prefix frontend -- --csv ~/goodreads_library_export.csv   # print your own story (nothing saved)
npm run story:check --prefix frontend -- --authors "Ursula K. Le Guin" "Becky Chambers"   # look real authors up live
```

The sample readers' author media is Le Guin's real quote and portrait
(`LE_GUIN` in `scripts/author-check.ts`), never made-up words for a real
author.

Run `--write` after changing copy, so the Studio's samples match. Diorama Studio lives in `../goodreads-wrapped-archive`; copy the new `lib/wrapped/story/samples.json` there too.
