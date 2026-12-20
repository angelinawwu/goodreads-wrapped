# Goodreads Wrapped: a guide to the project

Start here if you're new to the repo.

| Doc | What it's for |
| --- | --- |
| [`story-backend.md`](story-backend.md) | How stats become the story's branched copy and tokens, and the data-source table. |
| [`storyboard.md`](storyboard.md), [`script.md`](script.md) | The 2026 story's order and copy, slide by slide. |
| [`storyboard-review.md`](storyboard-review.md) | What each beat can carry with real data. |
| [`../CLAUDE.md`](../CLAUDE.md) | House rules for commits, branches, PRs and animation. |

## What it is

Goodreads Wrapped turns a reader's Goodreads library export into a "Wrapped"-style
story of their 2026. It's a **Next.js 16 app** (App Router, React 19) in
[`frontend/`](../frontend), with no database and no accounts. Parsing runs in the
browser and the stats live in the reader's own `localStorage`.

```bash
npm install --prefix frontend
npm run dev          # http://localhost:3000
npm run lint
npm run build
npm run story:check  # the story backend over 36 made-up readers
```

## The routes

Everything here is public. [`frontend/proxy.ts`](../frontend/proxy.ts) is an
allowlist, so any route added later 404s in production until it's listed there.

| Route | What it is | Main file |
| --- | --- | --- |
| `/` | Home: the reader drops their library export. | `app/page.tsx`, `components/diorama/HomeBook.tsx` |
| `/wrapped` | The 2026 story. | `app/wrapped/page.tsx`, `components/diorama/BookStory.tsx` |
| `/make` | Old link; redirects to `/`. | `app/make/page.tsx` |
| `/api/goodreads-user` | Username → Goodreads id, for the profile path. | `app/api/goodreads-user/route.ts` |

In development, `/wrapped?reader=<id>` plays one of the story check's made-up
readers (`npm run story:check -- --dump public/dev-readers.json` writes them).

## From an export to a story

1. [`lib/wrapped/csv.ts`](../frontend/lib/wrapped/csv.ts) parses the export.
2. [`enrich.ts`](../frontend/lib/wrapped/enrich.ts) asks Open Library for covers,
   pages and subjects (titles, authors and ISBNs only); [`genres.ts`](../frontend/lib/wrapped/genres.ts)
   maps subjects to genres; [`process.ts`](../frontend/lib/wrapped/process.ts) runs both.
3. [`stats.ts`](../frontend/lib/wrapped/stats.ts) builds `WrappedStats`;
   [`store.ts`](../frontend/lib/wrapped/store.ts) saves them for `/wrapped`.
4. [`lib/wrapped/story/`](../frontend/lib/wrapped/story) turns stats into copy and
   tokens (see `story-backend.md`).
5. The **Diorama renderer** in [`components/diorama/`](../frontend/components/diorama)
   plays two books designed in Diorama Studio: `designs/diorama/p_home.json` (home)
   and `designs/diorama/p_9u4o5t4fpq.json` (the story), drawn with three.js.

## Where the studios went

Diorama Studio, Cutout Studio, Fold Studio, the concepts and the dev tools
(`/capture`, `/devices`, `/og`, `/figma-spec`) live in
[`../goodreads-wrapped-archive`](../../goodreads-wrapped-archive), a local
playground (`npm run dev` there, port 3100). To change a scene, edit it in Diorama
Studio there and run `npm run publish:diorama`: it copies the books and the images
they use into this repo, ready to commit.

The renderer exists in both repos. A renderer change made in one has to be ported
to the other by hand.
