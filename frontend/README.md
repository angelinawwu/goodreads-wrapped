# Goodreads Wrapped 2026

Your reading year as a tappable story, made from your Goodreads library export.

## How it works

Goodreads no longer offers public RSS feeds or shelves, so Wrapped reads the
library export instead (Goodreads › My Books › Import and export › Export Library).

Everything runs in the browser:

1. `lib/wrapped/csv.ts` parses the export: ratings, pages, read and added dates,
   shelves, reviews.
2. `lib/wrapped/enrich.ts` looks each book from the chosen year up on
   [Open Library](https://openlibrary.org/developers/api) for its cover, genres and
   community rating. Only titles, authors and ISBNs are sent. Results are cached
   in `localStorage`.
3. `lib/wrapped/genres.ts` maps Open Library's free-form subjects onto readable genres.
4. `lib/wrapped/stats.ts` computes everything the story shows.

There's no backend and no API key.

## Design

A risograph zine: flat ink on paper, fluoro surfaces, no shadows. Bricolage
Grotesque for everything, Newsreader italic for book titles. Each book read is a
spine on a shelf, its width set by page count and its color by genre family
(`lib/wrapped/inks.ts`).

Slides live in `components/story/slides.tsx`. Each declares its surface, how long
it stays up, and when it has enough data to show. Slide type is sized with
container query units, so the saved recap image matches the screen exactly.

## Development

```bash
npm install
npm run dev
```

Set `NEXT_PUBLIC_SITE_URL` in production for metadata. `NEXT_PUBLIC_API_URL` is
no longer used.
