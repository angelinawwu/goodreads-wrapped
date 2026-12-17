# Storyboard review: what PirateReads can carry

A check of every beat in `storyboard.md` against what the profile path
(PirateReads → Open Library → `computeStats` → `factsFor`) actually produces,
run on 18 edge-case accounts. Tested 2026-12-16.

> **Status, 2026-12-17:** most of §2–§4 is now built: see
> [`story-backend.md`](story-backend.md). Every branch in §3 is in
> `frontend/lib/wrapped/story/lines.ts`, and the edge cases in §2 are
> handled. PirateReads is still down, and the alternatives can't read shelves,
> so the export is the main source. Still open: the upstream PirateReads PR,
> and moving the Cutout story onto the new backend.

## 0. The API is down right now

Every PirateReads shelf call returns `500 failed to fetch books` in about
0.25 s, including the maintainer's own public profile (`140474195`). Swagger
answers, so the server is up but can't reach Goodreads.

PirateReads changed on 2026-11-14 ("stop using rss feeds"). It now:

- scrapes `goodreads.com/review/list/<id>?view=table&sort=date_updated` with a
  **server-side Goodreads cookie** (`GOODREADS_COOKIE`). When the cookie
  expires or Goodreads challenges the server, every user fails. Goodreads also
  answers 202 (a bot challenge) to plain requests from here.
- makes **one extra Goodreads request per book** (`/review/show/<id>`) to get
  `review_published_on`, behind a **global limit of 4 at a time, shared by
  every user**, with a 10 s timeout. A dated 30-book page costs 31 Goodreads
  hits. On launch day, all Wrapped users queue behind those same 4 slots.
- leaves `review_published_on` out when that lookup fails. The book then has no
  date and **quietly drops out of the year**.

Meanwhile our error says "Check that it's public", so today every user is told
their profile is private.

**Do now:**
1. When page 1 fails with a 500, say PirateReads may be down, and point to CSV
   upload in the same message.
2. Make CSV upload a first-class path, not a fallback. It is the only source
   with true `Date Read`, pages, rereads and shelves.
3. Consider self-hosting PirateReads (it ships a Docker image) with our own
   cookie, or ask the maintainer about December load.

## 1. Beat by beat

| # | Beat | Possible? | Notes |
|---|---|---|---|
| 1 | Intro | ✅ | |
| 2 | # of books | ✅ with caveats | The date is the **review page's date**, not Goodreads' "date read" (PirateReads doesn't parse that column). Backfills inflate it (see §2). |
| 3 | Favourites | ⚠️ | Needs ratings. A reader who never rates gets none. PirateReads sends Goodreads covers (`book_cover_large`) but `toLibraryBook` throws them away, so only Open Library covers are used. |
| 4 | Height | ⚠️ | PirateReads has **no page counts**; they all come from Open Library. Books it can't find count as 0, so the tower comes out short. Non-English libraries get no height at all. |
| 5 | Top month | ✅ | Ties always pick the earliest month: 12 books, one a month, comes out as "your busiest month was January". |
| 6 | Avg rating | ✅ | Whole stars only (the scraper counts full stars). Skipped under 2 rated books. |
| 7 | Authors | ✅ | Wrong copy for n=1 ("Not a single repeat. You play the field.") and for one-author years. |
| 8 | Top author | ⚠️ | Name, count, titles and photo work. **"Their top quote" isn't possible**: no source here has author quotes. Use the reader's own review line instead (see §3). |
| 9 | Take a guess | ✅ | Needs 2+ genres with 2+ books each. Open Library genres only. |
| 10 | Top genre | ✅ | A book can carry up to 4 genres, so shares add up past 100%. Say "showed up in __% of your books", not "__% of your year". One scene per genre is ~39 scenes; group them into ~8 scene families with a fallback. |
| 11 | All genres | ✅ | Needs a one-genre branch. |
| 12 | Darker turn | ⚠️ | Must be gated. Many readers have **neither** a hot take nor a pile of 20+, and "now let's look at the darker parts…" then leads to nothing. |
| 13 | Want-to-read | ✅ | `countToRead` works. It tops out at 7,680, which shows as a real count ("done by 2794"). |
| 14 | Hot take | ⚠️ | Uses Goodreads' average (good). Only fires at a gap of 0.75+, which **fired for only 3 of 15 test readers** (synthetic data, so a warning sign rather than a real rate). "Lower than anyone else" can't be proven, only "lower than the average". |
| 15–17 | Archetype | ✅ | Sidekick's rereads and anything from custom shelves (favourites, audiobooks) never fire for profile users: PirateReads has no read count and no shelves. |
| 18 | Summary | ✅ | Shows "—" for top book when nothing is rated. |

## 2. Edge-case accounts

The real pipeline (`fetchLibrary` → `computeStats` → `factsFor` → archetype),
run on mocked PirateReads responses in the API's exact JSON shape.

| Account | Before | Now / suggested |
|---|---|---|
| 3+ books, no author read twice | 💥 **whole story crashed** (`sidekick()` read `topAuthor.books` on null) | **Fixed** (aea1da7) |
| Review with `<3` or `->` | Text between `<` and `>` deleted | **Fixed** (6e0626b) |
| Zero books in 2026 | Stops with "nothing dated 2026" | Fine. The hint to "rate or review" is out of date: PirateReads now dates every read book. |
| 1 book | Runs; skips month, rating, author, quiz, pile, hot take | ~8 slides. Needs the n=1 branches below. |
| Never rates | No favourites, rating or hot take; summary "—" | Fall back to "the ones you reviewed" or the most recent. |
| All 5 stars | "Half got five stars" | Wrong: they *all* did. Add an "every single one" branch. Archetype comes out Everyman. Consider a generous archetype. |
| Hater (avg 1.8) | Villain ✅, but slide 3 calls 2★ books "favourites" | Branch the favourites copy. |
| One author, 12 books | Sidekick ✅, "busiest month: January" (all tied) | Tie branch. |
| **Backfill dump** (250 books marked read on one day) | 258 books, Main Character, "February: 250 books" | Detect 10+ books on one date: leave them out of month and archetype, or own the joke. |
| Heavy (400 this year, 1,500 total) | Works; 50 API calls, hits the 1,200-book cap | Stop paging after 2 pages in a row with nothing from 2026 (the API sorts by last update). On the real server, every page skipped also saves 30 Goodreads lookups. |
| 40% of dates missing (API timeouts) | Quietly 18 books instead of 30 | Count undated books and say so ("12 books came back without dates"). |
| Open Library knows nothing (non-English) | No height, genre, quiz or all-genres; Everyman | Use `book_cover_large`; estimate missing pages from the average or ~300 and say "about". |
| Pile of 9,000 | Shows "7680", "done by 2794" | Show "7,680+". |
| Ties (top month, top author) | First one wins silently | Name both. |
| Private profile / API down | Same message for both | See §0. |
| API dies on page 2 | Clear error | Fine. |

The test script is at
`/tmp/claude-0/s/954919202895/scratchpad/harness.ts` (session scratch, not
committed). Run it with `npx tsx`.

## 3. Branching dialogue

Each beat picks the **first** line whose condition holds. Conditions use
fields that already exist on `WrappedStats` and `Facts`, unless marked
*(new)*. They're cheap to add, because the full library is already in memory.

### 1 · Intro
| When | Line |
|---|---|
| backfill *(new: 10+ books on one date)* | goodreads says you finished __ books on __. we've decided to believe you. |
| n ≥ 100 | okay. we need to talk about how much you read this year. |
| n ≥ 20 | you read a lot this year. let's open up your 2026 wrapped. |
| n ≥ 5 | you read some books this year. let's see what they say about you. |
| else | you read a small, carefully curated handful this year. let's make it count. |

### 2 · Number of books
*(new: `lastYear`, the 2025 count from the same library)*
| When | Line |
|---|---|
| n = 1 | this year you finished one book. one. singular. we hope it was good. |
| n ≥ 365 | __ books. more than one a day. we have questions. |
| n ≥ 52 | __ books. that's more than one a week. do you sleep? |
| lastYear and n ≥ 1.5 × lastYear | __ books, up from __ last year. who hurt you (in a good way)? |
| lastYear and n < lastYear | __ books. fewer than last year's __, but we're not counting. (we are.) |
| else | this year you finished __ books. |

### 3 · Favourites
| When | Line |
|---|---|
| ratedCount = 0 | you didn't rate a single book. no paper trail. so these are the ones you wrote the most about. |
| n = 1 | your favourite book was ___. it beat a field of zero. |
| top book ≤ 3★ | these were your favourites. "favourites" is doing a lot of work here. |
| ratingCounts[4] > 5 | you gave __ books five stars, so we had to make cuts. these made the final five. |
| 3+ of the top 5 share an author | these were your favourites. __ shows up __ times. noted. |
| else | these were some of your favourites. |

### 4 · Height
Say "about" when more than a quarter of the books had no page count.
| When (cm) | Line |
|---|---|
| < 15 | stacked up, that's __ cm. a short stack. rapunzel would need a step stool. |
| < 60 | __ cm. about as tall as a corgi. a very literary corgi. |
| < 170 | __ cm. roughly the height of a person. maybe you. |
| < 600 | __ m. taller than a giraffe. rapunzel could actually use this. |
| < 9,300 | __ m. that's a building. you read a building. |
| else | __ m. taller than the statue of liberty. please put some books down. |

### 5 · Top month
| When | Line |
|---|---|
| every month has the same non-zero count | exactly __ a month, every month. are you a robot? blink twice. |
| two or more months tie | __ and __ tied for your busiest month. |
| all books in one month | you read entirely in __. a seasonal reader. |
| busiest = December | december. cramming for the reading challenge like it's finals week. |
| busiest = January, and `quiet` starts after it | january: new year, new you. by __, old you was back. |
| months[busiest] ≥ 40% of n | your busiest month was __. __ books. what happened? (we don't need to know.) |
| `quiet` exists | your busiest month was __. then __ to __: nothing. we've all been there. |
| else | your busiest month was __. |

### 6 · Average rating
| When | Line |
|---|---|
| every rated book is 5★ | every single book got five stars. you're not a critic, you're a fan club. |
| avg ≥ 4.3 | __ stars on average. great at picking books, or a total pushover. |
| avg ≥ 3.8 | __ stars. mostly bangers, a few duds. |
| avg ≥ 3 | __ stars. discerning. some would say picky. |
| else | __ stars. your books would like to apologize. |
| *(add after)* 1★ count ≥ 2 | you also handed out __ one-star ratings. we'll come back to those. *(sets up the villain chapter)* |

### 7–8 · Authors
| When | Line |
|---|---|
| n = 1 | one book, one author. monogamous. |
| authorCount = 1 | __ books and one author. we know who you're thanking. |
| no topAuthor | __ books, __ authors. not a single repeat. commitment issues? *(skip 8)* |
| top author tie *(new)* | __ and __ tied at __ books each. we refuse to choose. |
| top author share ≥ 50% | __ books by __. that's not a favourite author, that's a parasocial relationship. |
| their books average ≤ 3★ | __ books by __, averaging __ stars. why do you keep going back? |
| count = 2 | __ was your top author. a whopping two books. low bar, but they cleared it. |
| else | ___ was your top author. you read __ books from them. superfan much? |

**Instead of "their top quote":** show the reader's own strongest review
sentence about that author's books (the `strongestSentence` logic in
`stats.ts`). If they wrote none, list the titles. It's more personal, and it's
data we already have.

### 10 · Top genre (one line per family)
| Genre | Line |
|---|---|
| Romance | ___ showed up in __% of your books. who's your book boyfriend? don't answer. |
| Fantasy | you spent more time in other worlds than in this one. |
| Mystery / Thriller | you solved more murders this year than most detectives. |
| Horror | __%. do you sleep with the lights on? |
| Science Fiction | you left the planet __ times this year. |
| Literary Fiction | you like books where nothing happens, beautifully. |
| Classics | dead authors are your favourite authors. |
| Young Adult | the teens are alright. |
| History / Biography / Science | you read for fun. fun *facts*, specifically. |
| Psychology (self-help) | are you okay? you seem to be working on yourself. |
| share ≥ 50% (any genre) | add: we're not saying it's a phase, but… |

### 12–14 · The darker chapter
Show beat 12 only if at least one of 13 or 14 will show.

**13, want-to-read**
| When | Line |
|---|---|
| pile = 0 | here lies your want-to-read pile. it's empty. either you have discipline, or you haven't found booktok. |
| pile ≥ 7,680 | here lies your want-to-read pile: 7,680+. we stopped counting. so should you. |
| pile ≥ 10 × n | here lies your want-to-read pile. for every book you read, you added __ more. |
| finishYear ≤ year + 2 | __ books. at your pace, done by __. honestly? doable. |
| else | __ books. done by __, if you stop adding to it. you won't. |

**14, hot take** (falls through to a softer villain)
| When | Line |
|---|---|
| hotTake, gap ≥ 3 | you gave ___ __ star(s). everyone else gave it __. this is the stuff of legends. |
| hotTake | you rated ___ __ star(s). everyone else gave it __. villain behaviour. *(quote their harshest review line if it's this book)* |
| softSpot only | no villain arc here. you gave ___ five stars when everyone else gave it __. less villain, more henchman with a heart of gold. |
| ratings but neither | we looked for a hot take. you agreed with everyone on everything. a lovely, well-read sheep. |
| ratedCount = 0 | no hot takes, because you never rate anything. smart. no evidence. |

**Possible addition: DNF.** PirateReads has `GET /{id}/dnf`, so "you
abandoned __ books" would fit the graveyard. It only reads a shelf named
exactly `did-not-finish`, and many readers call theirs `dnf`.

### 17 · Archetype subtitle
Keep `because`, and add a callback to a moment from earlier in the story:
- Villain + hotTake: "you are the villain. ___ knows what you did."
- Sidekick + topAuthor: "you are the sidekick. ___ should be paying you."
- Main Character + backfill: "you are the main character. 250 books in one day will do that."
- Everyman + every author unique: "you are the everyman. a little of everything, a lot of nobody twice."

## 4. Suggested code changes, in order

1. ~~Sidekick crash~~ and ~~review `<3` stripping~~: done.
2. Error copy for when PirateReads is down; promote CSV upload (§0).
3. Use `book_cover_large` as a cover fallback (skip URLs containing `nophoto`).
4. Detect backfills (10+ books on one `dateRead`).
5. Count undated books and say how many were left out.
6. Estimate missing pages; say "about".
7. Tie handling for top month and top author.
8. Show the pile as "7,680+" at the cap.
9. Stop paging after 2 pages with nothing from 2026.
10. Gate the darker turn; add the soft-spot and sheep fallbacks.
11. Move all copy into one `lines.ts` (condition → line tables like the ones
    above), so branches can be added without touching `beats.ts`.

**Upstream:** Goodreads' table view already has `date_read`, `date_added`,
`num_pages`, `read_count` and `shelves` columns. A small PirateReads PR to
parse them would give real read dates and page counts, enable rereads and
favourites, and remove the 30 extra Goodreads requests per page. This depends
on those columns being in the HTML even when the owner hides them; that
couldn't be checked from here, because Goodreads blocks this environment.
