# Goodreads Wrapped 2026: script

Slide-by-slide copy for the 2026 story. Built from the ideas in
`script-ideas.md`. Nothing here is built yet.

## How to read this

- `{curly}` = a computed value. *Italics* = a book title.
- **Data** says where a value comes from:
  - **have**: already computed in `frontend/lib/wrapped/stats.ts`
  - **CSV**: in the Goodreads export but not read yet (`Average Rating`, `Binding`)
  - **new**: computable from data we have, needs new code
  - **Hardcover**: needs the Hardcover API (genres, moods)
- **Show when** is the condition for showing a slide. If it fails, skip the
  slide or use the listed fallback.
- Tiers: the first line whose condition matches wins.

## Voice rules

- Dry, wry, neutral narrator. Talks to "you". Never "I", never the shelf.
- One joke per slide. The number is the setup, the caption is the punchline.
- Tease, never insult. Low numbers get affection, not pity.
- Short. A caption fits in about 12 words; nothing over two lines.
- No exclamation marks. Deadpan is funnier.

## Running gag: the to-read pile

The want-to-read pile is a quiet villain. It appears twice: on Pile Math and in the last line of the Summary.
At most three appearances or it gets old.

---

## 1. Hook

**Surface:** paper · **Duration:** ~5s · **Data:** have

> **{year}.**
> You read. We noticed.

Small, after the shelf drops in:

> Let's see what you've been up to.

Alternates (pick one, or rotate at random):

- "Another year, another pile of books you swore you'd get to."
- "We went through your shelves. No judgment. Some judgment."

---

## 2. Books read

**Surface:** pink · **Duration:** ~6s · **Data:** have

> This year you finished
> **{N}**
> books.

| Condition | Caption |
|---|---|
| N < 6 | "Small but mighty, like a good novella." |
| N < 25 | "Very civilized." |
| N < 52 | "About one a week. Your bookmark is exhausted." |
| N ≥ 52 | "More than one a week. Do you… sleep?" |

---

## 3. Pages

**Surface:** yellow · **Duration:** ~6s · **Data:** have (`pages`)
**Show when:** pages > 0.

> That's **{pages}** pages.

Stacked up, the books would stand **{height}** tall (≈ pages × 0.1 mm).

| Height | Caption |
|---|---|
| < 1 m | "About one corgi standing on its back legs." |
| < 2 m | "Taller than most people. Ominous." |
| < 6 m | "Taller than a giraffe." |
| ≥ 6 m | "Roughly a two-story house. Do not climb it." |

Small: "Around {pagesPerDay} pages a day, if you were consistent. You weren't."

---

## 4. Months

**Surface:** paper · **Duration:** ~7s · **Data:** have (`months`, `busiestMonth`)
**Show when:** N ≥ 3.

> Your busiest month was **{busiestMonth}**.
> {count} books. Something happened and we respect it.

Bar chart of books per month, busiest bar in the accent color (as now).

Add-on, if a quiet stretch of 2+ months exists:

> Then {A} to {B}: radio silence. We assume you went outside.

Add-on, if every month has at least one book:

> Not a single empty month. Freakishly consistent.

---

## 5. Length

**Surface:** yellow · **Duration:** ~7s · **Data:** have (`longest`, `shortest`)
**Show when:** longest and shortest are different books.

> The long and short of it.

Two covers drawn to scale:

> **Longest:** *{longest}*, {p} pages. A doorstop.
> **Shortest:** *{shortest}*, {p} pages. Practically a pamphlet. Still counts.

Caption, by the ratio of longest to shortest:

| Condition | Caption |
|---|---|
| ratio ≥ 5 | "One of these is a pamphlet. One is a weapon." |
| ratio < 5 | "Pretty consistent. You like your books a certain size." |

---

## 6. Ratings

**Surface:** blue · **Duration:** ~7s · **Data:** have (`averageRating`, `ratingCounts`)
**Show when:** 2+ rated books.

> On average, you gave
> **{avg}**
> stars.

| Condition | Caption |
|---|---|
| avg ≥ 4.3 | "You're either great at picking books or a total pushover." |
| avg ≥ 3.8 | "Mostly bangers, a few duds." |
| avg ≥ 3 | "Discerning. Some would say picky." |
| avg < 3 | "Rough year. Your books would like to apologize." |

Star histogram below (as now).

Add-on, if 5-star ratings are ≥ 50% of rated books:

> Half your books got five stars. The bar is on the floor and we love that for you.

---

## 7. Top author

**Surface:** lilac · **Duration:** ~7s · **Data:** have (`authorCount`, `topAuthor`)

> You read **{authorCount}** different authors.

If one author has 2+ books:

> **{topAuthor}** was your most-read, with {k} books.
> At this point they should know your name.

List their titles beside the author photo (as now).

**Fallback** (no author repeated):

> Not a single repeat. You play the field.

---

## 8. Quiz: guess your top genre

The first interaction. Stops the tap-tap-tap rhythm.

**Surface:** lilac · **Duration:** waits for an answer · **Data:** Hardcover (or current genres)
**Show when:** at least 2 genres with 2+ books each.

> Quick question.
> What was your top genre this year?

Four buttons: the real top genre, your #2 and #3, and one wildcard you read
little or none of (pick a funny one: "Cookbooks", "Sports memoirs",
"Victorian poetry", "Tax law").

On answer (show for ~1.5s, then go to the next slide):

| Answer | Response |
|---|---|
| Correct | "Correct. Obviously." |
| Picked #2 or #3 | "Close. But your heart says otherwise." |
| Picked the wildcard | "Wrong, which is honestly concerning." |

Skip button, small: "I'd rather not know."
If skipped: "Coward. Fine."

---

## 9. Genre reveal

The genre slide, earlier and bigger than before.

**Surface:** paper · **Duration:** ~8s · **Data:** Hardcover (or current genres)

> **{topGenre}**
> took up {share}% of your year.

Caption, by share:

| Condition | Caption |
|---|---|
| share ≥ 50% | "We're not saying it's a phase, but…" |
| share ≥ 30% | "A clear favorite. Others were invited." |
| share < 30% | "Spread across {genreCount} genres. You contain multitudes." |

Below: the ranked list of the top 5 genres with counts (as now).

Seasonal line, if a genre clearly peaks in one month (**new**):

> {GenreA} in {MonthA}. {GenreB} in {MonthB}. Classic.

Examples: "Horror in October. Romance in February. Classic."

---

## 10. Quirk slides

Two of these per story. Pick the two with the strongest numbers for this
reader, so different readers see different slides. Never show two that tease
the same thing (e.g. Pile Math and Series Commitment both say "you don't
finish things").

### 10a. Title words

**Surface:** yellow · **Data:** new
**Show when:** one non-trivial word appears in 3+ titles this year.
Ignore stopwords (the, of, a, and, book, novel…) and the series name.

> **{count}** titles with "{Word}" in them.

| Word type | Caption |
|---|---|
| Court / Throne / Crown / Blood / Fae / Thorns | "We know what you're doing." |
| Murder / Death / Dead / Kill | "Should someone check on you?" |
| Love / Heart / Kiss | "Subtle." |
| anything else | "Coincidence? Probably not." |

### 10b. Pile math

**Surface:** paper · **Data:** new (count of `to-read` shelf) + have (books per year)
**Show when:** to-read pile ≥ 20.

> Your want-to-read pile has **{pile}** books in it.
> At this pace you'll finish it in **{finishYear}**.

`finishYear = year + ceil(pile / N)`

| Condition | Caption |
|---|---|
| finishYear ≤ year + 2 | "Honestly? Doable." |
| finishYear ≤ year + 10 | "Assuming you stop adding to it. You won't." |
| finishYear > year + 10 | "Your descendants will be thrilled." |

Small: "You added {shelvedThisYear} this year and read {readFromThisYear} of them.
The pile is winning."

### 10c. Finishing day

**Surface:** blue · **Data:** new (weekday of `dateRead`)
**Show when:** one weekday has ≥ 30% of finishes and N ≥ 8.

> You finish most of your books on **{Weekday}s**.

| Weekday | Caption |
|---|---|
| Sunday | "The Sunday reset, but make it literary." |
| Saturday | "Plans? You had a book." |
| Monday | "Starting the week strong. Or avoiding it." |
| Friday | "Friday night and you chose this. Respect." |
| Tue / Wed / Thu | "A midweek finisher. Rare. Mysterious." |

### 10d. Binge

**Surface:** orange · **Data:** new (max books with `dateRead` in any 7-day window)
**Show when:** 4+ books in a single 7-day window.

> **{binge}** books in one week,
> **{startDate}** to **{endDate}**.

Caption: "Were you okay? Genuinely asking."

Add-on if two or more books share a finish date:

> Including two on {date}. Impressive, or a fib.

### 10e. Format

**Surface:** pink · **Data:** CSV (`Binding`) + have (`audio` shelves)
**Show when:** one format is ≥ 60% of books with a known binding.

> **{share}%** of your books were **{format}**.

| Format | Caption |
|---|---|
| Kindle / ebook | "Your shelves are lonely." |
| Paperback | "A tactile reader. Spine creases and all." |
| Hardcover | "Your arms must be incredible." |
| Audiobook | "Reading with your ears counts. We checked." |

### 10f. Crowd agreement

**Surface:** lilac · **Data:** CSV (`Average Rating`)
**Show when:** 5+ rated books with a Goodreads average.

Mean absolute gap between your rating and the Goodreads average.

> On average, you landed **{gap}** stars away from everyone else.

| Gap | Caption |
|---|---|
| < 0.4 | "You and the crowd are basically the same person." |
| < 0.8 | "Independent thinker. Within reason." |
| ≥ 0.8 | "Contrarian. Goodreads fears you." |

### 10g. Series commitment

**Surface:** paper · **Data:** have (`series` parsed from titles)
**Show when:** 3+ series touched this year.

> You started **{started}** series and finished **{finished}**.

| Condition | Caption |
|---|---|
| finished = 0 | "Commitment issues? In this economy?" |
| finished < started | "The rest are on a break. Not over." |
| finished = started | "Every single one. Who raised you?" |

### 10h. Time span

**Surface:** lilac · **Data:** have
**Show when:** newest − oldest ≥ 50 years.

> From **{oldestYear}** to **{newestYear}**.
> You time-traveled {gap} years and never once left the couch.

---

## 11. Spicy: higher or lower + hot take

The second interaction, leading straight into the reveal.

**Surface:** orange · **Data:** CSV (`Average Rating`), have (`rating`, `harshestReview`)
**Show when:** a book where your rating is ≥ 1 star below the Goodreads average.
**Fallback:** the current `lowest` slide.

**Step 1, the question:**

> *{book}*.
> Did you rate it higher or lower than everyone else?

Buttons: **Higher** · **Lower**

| Answer | Response |
|---|---|
| Lower (correct) | "You know exactly what you did." |
| Higher (wrong) | "Lower. Much lower. Did you forget?" |

**Step 2, the reveal:**

> Everyone gave it **{avg}**.
> You gave it **{rating}**.
> Bold. Brave. Possibly unhinged.

If there's a review, add under "In your own words:":

> "{harshestReview excerpt}"

---

## 12. Sweet: soft spot

**Surface:** pink · **Data:** CSV (`Average Rating`), have (`rating`, `warmestReview`)
**Show when:** a book you rated ≥ 0.75 stars above the Goodreads average.
**Fallback:** skip; slide 13 covers the sweet beat.

> You loved *{book}* more than almost anyone.
> Everyone else: **{avg}**. You: **{rating}**.

Caption: "We won't ask."

If there's a review: "{warmestReview excerpt}"

---

## 13. Book of the year

**Surface:** paper · **Data:** have (`topBooks`)
**Show when:** 2+ books rated 5 stars (or the top two highest-rated).
**Fallback** (only one top book): show it alone with "No contest."

> Okay, final round.
> Your book of the year?

Two covers side by side, tap one. The winner goes on the summary.

On pick:

> *{winner}*. The people have spoken. (The people is you.)

---

## 14. Title reveal

The payoff. Daylist-style.

**Surface:** ink · **Duration:** waits for a press-and-hold · **Data:** see the title rules below

**Step 1, the build-up:**

> Based on everything you read this year…

Small: "Press and hold."

**Step 2, the reveal** (on release, the title types or fades in):

> you are a
> **{title}**

Caption under it, one line explaining the strongest ingredient:

> ({top genre} + {quirk}, mostly.)

Example:

> you are a
> **sunday-night unhinged romantasy binger**
> (49% romantasy and a 6-book week in March, mostly.)

---

## 15. Summary

**Surface:** paper · **Data:** everything above

Top of card: the title from slide 14, large.

> Goodreads Wrapped {year}
> **{title}**

Then the facts grid (as now):

- **Books:** {N}
- **Pages:** {pages}
- **Top genre:** {topGenre}
- **Book of the year:** *{winner}*
- **Quirk:** one line from the strongest quirk slide (e.g. "4 titles with 'Court'")

Closing line (not on the exported image):

> That's your year. Go add three more books to a pile you won't read.
> The want-to-read pile says hi.

Buttons: Save image · Start over

---

## Title rules

Format: **[attitude] [genre or mood] [habit]**, all lowercase, like Spotify's
daylists. Each part comes from a real stat. When a part has no data, leave it
out. Two parts are still a title.

### Attitude (pick the first that matches)

| Condition | Word |
|---|---|
| crowd gap ≥ 0.8 | "contrarian" |
| average rating ≥ 4.3 | "easily delighted" |
| average rating < 3.3 | "picky little" |
| busiest-month share ≥ 40% | "seasonal" |
| finishing day exists | "{weekday}-night" |
| top mood (Hardcover) | "{mood}" e.g. "emotionally devastated", "cozy", "unhinged" |
| otherwise | "chronically online" |

### Genre or mood

Top genre, shortened for the title:

| Genre | Title word |
|---|---|
| Romance (with Fantasy) | "romantasy" |
| Fantasy | "fantasy" |
| Literary Fiction | "literary fiction" |
| Classics | "classics" |
| Mystery / Thriller | "whodunit" |
| Horror | "horror" |
| Memoir / Biography | "memoir" |
| Science / History / Essays | "nonfiction" |
| anything else | lowercase genre name |

### Habit (pick the first that matches)

| Condition | Noun |
|---|---|
| binge ≥ 6 in a week | "binger" |
| average pages ≥ 450 | "doorstop enjoyer" |
| average pages < 220 | "novella sprinter" |
| series finished = 0, started ≥ 3 | "mid-series wanderer" |
| pile finish year > year + 10 | "hoarder" |
| rereads ≥ 2 | "comfort re-reader" |
| top genre = Classics | "goblin" |
| otherwise | "era" |

### Examples

- *sunday-night romantasy binger*
- *picky little classics goblin*
- *emotionally devastated literary fiction era*
- *contrarian fantasy mid-series wanderer*
- *easily delighted whodunit hoarder*

---

## Slide order at a glance

| # | Slide | Type | Interaction |
|---|---|---|---|
| 1 | Hook | intro | — |
| 2 | Books read | numbers | — |
| 3 | Pages | numbers | — |
| 4 | Months | numbers | — |
| 5 | Length | numbers | — |
| 6 | Ratings | numbers | — |
| 7 | Top author | numbers | — |
| 8 | Guess your genre | quiz | 4-choice tap |
| 9 | Genre reveal | reveal | — |
| 10 | Quirk A + Quirk B | quirk (2 slides) | — |
| 11 | Hot take | spicy | higher / lower |
| 12 | Soft spot | sweet | — |
| 13 | Book of the year | sweet | pick one of two |
| 14 | Title reveal | payoff | press and hold |
| 15 | Summary | share | save image |

Mood curve: easy numbers, then curious (quiz), then fun (quirks), then spicy, then
warm, then the payoff. Never two "you didn't read enough" slides in a row.

## Open questions

- Hardcover API: confirm free-tier limits and how well titles match. Fall
  back to the current Open Library genres if a lookup fails.
- About 16 slides is long. If it drags, cut "Book of the year" first, then
  merge Length into Pages.
- Quiz wildcard genres: keep a list of 10–15 funny options and pick at random.
- Stack-height constant (0.1 mm per page): check against a few real books.
