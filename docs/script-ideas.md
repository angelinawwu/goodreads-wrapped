# Wrapped 2026: script and structure ideas

Brainstorm notes for the story copy, structure and new stats. Nothing here is
built yet. The current slides live in `frontend/components/story/slides.tsx`.

## Voice

A dry, wry, neutral narrator talking to "you". Not the bookshelf. (A
shelf-as-narrator draft came first. It was dropped in favor of a neutral
voice with the same tone.)

Sample lines (`{}` = computed stat):

- **Hook:** "2026. You read. We noticed."
- **Warm-up:** "{N} books, {p} pages, and a suspicious spike in {Month}."
- **To-read pile:** "You added {n} books to your want-to-read pile and read {k}. The pile is winning."
- **Hot take:** "Everyone gave *{book}* {avg}. You gave it {r}. Bold. Brave. Possibly unhinged."
- **Soft spot:** "You loved *{book}* more than almost anyone. We won't ask."
- **Summary:** "That's your year. Go add three more books you won't read."

Lines from the shelf draft that still work in a neutral voice:

- Books read tiers: <6 "Small but mighty, like a good novella." · <25 "Very civilized." · <52 "About one a week. Your bookmark is exhausted." · 52+ "More than one a week. Do you… sleep?"
- Busiest month: "Something happened in {Month} and we respect it." Quiet stretch: "Then {A} to {B}, radio silence. We assume you went outside."
- Length: longest "A doorstop." Shortest "Practically a pamphlet. Still counts."
- Ratings: ≥4.3 "You're either great at picking books or a total pushover." · ≥3.8 "Mostly bangers, a few duds." · ≥3 "Discerning. Some would say picky." · lower "Rough year. Your books would like to apologize."
- Top author: "At this point they should know your name."
- Top genre: "We're not saying it's a phase, but…"
- Time span: "From {oldest} to {newest}. You've time-traveled {gap} years and never once left the couch."
- Follow-through: <25% "The to-read pile grows stronger. It feeds on hope." · 75%+ "The to-read pile has filed a complaint."
- Review words: "a strongly worded letter" (<500) · "a short story" (<5k) · "a novella" (<20k) · "basically a novel. Have you thought about publishing?"

Running gag option: the to-read pile as a recurring villain ("The to-read pile says hi." on the recap).

## Problems with the current structure

- **Every slide works the same way.** 14 slides, each a big number plus a caption. Nothing builds, and the summary ends on a table of contents.
- **Genres are buried** at slide 8 and the data is thin. `frontend/lib/wrapped/genres.ts` guesses from Open Library subject tags, so many books land as just "Fiction" or nothing.
- **The mood dips in the middle.** "Waiting" and "Follow-through" both say you didn't read enough, back to back.
- **No interaction**, only tapping.
- **The ending says nothing about who you are.** Spotify Wrapped works because it ends with an identity.

## Proposed structure (~10 slides)

1. **Hook.** Year plus one line.
2. **Warm-up.** Books, pages and busiest month on one slide.
3. **Quiz:** guess your top genre.
4. **Genre reveal.** Top genres plus how they shifted across the year ("Horror in October. Romance in February. Classic.").
5. **Two quirk slides.** Rotate new stats each year so returning users see something fresh.
6. **Spicy.** Your hottest take.
7. **Sweet.** Favorite book or soft spot.
8. **Title reveal**, daylist-style.
9. **Summary.** Title goes on the shareable image.

## Genre data

- **Scraping Goodreads:** `Book Id` maps to `goodreads.com/book/show/{id}`, which has reader-voted genres. Needs a server route, fragile, rate-limited, likely against ToS. Don't ship.
- **Hardcover API (preferred):** free GraphQL API with genre tags and **mood tags** ("dark", "funny", "emotional"), ideal for the title. Needs a token, so calls go through a server route. Send only titles and authors.
- **Fix the current pipeline regardless:** collapse leftover "Fiction" tags and fill gaps from the reader's custom shelves (`romantasy`, `cozy`, …).

## New stats

**Free from the CSV**

- **Average Rating** column (Goodreads crowd score) is in the export but `frontend/lib/wrapped/csv.ts` ignores it. Makes hot-take and soft-spot fire for almost everyone.
- **Binding:** Kindle vs paperback vs hardcover vs audio. "You're 70% Kindle. Your shelves are lonely."

**Quirk stats**

- Repeated words in titles: "4 titles with 'Court' in them. We know what you're doing."
- To-read pile math: "At this pace, you'll finish your want-to-read pile in 2041."
- Finishing day: "You finish most books on Sundays."
- Binges and droughts: most books in 7 days, longest gap.
- Same-day finishes: "Two books on March 3rd. Impressive, or a fib."
- Stacked height of all pages: "taller than a giraffe."
- Agreement with the crowd: "basic" vs "contrarian".
- Popularity: mainstream vs obscure.
- Series follow-through: "3 series started, 0 finished. Commitment issues?"
- Cover color of the year (check Open Library covers allow canvas sampling).

## Daylist-style title

Rule-based so it's always grounded: **[attitude] + [genre or mood] + [habit]**.

- attitude from average rating ("Generous", "Picky")
- genre/mood from top genre or a Hardcover mood
- habit from a quirk stat (Sunday finisher, binger, doorstop reader)

Examples: *sunday-night unhinged romantasy binger*, *picky little classics goblin*,
*emotionally devastated literary fiction era*, *chronically mid-series fantasy enjoyer*.

Reveal with a build-up ("Based on all of this, you are…"), then put it at the top of the summary image.

## Interaction (two at most)

- **Guess your top genre.** Four choices. Right: "Correct. Obviously." Wrong: "Wrong, which is honestly concerning."
- **Higher or lower.** "Did you rate *{book}* higher or lower than everyone else?" Leads into the hot-take reveal.
- Smaller: pick between your top two books for "Book of the Year"; press and hold to reveal your title.

## Suggested order of work

1. CSV wins: Average Rating, Binding, title-word stat (no new APIs).
2. Hardcover genres plus the title reveal (bigger feature).
3. Quiz and higher/lower interactions.
