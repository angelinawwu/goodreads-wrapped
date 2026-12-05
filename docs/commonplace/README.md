# Brand concept 04 · Commonplace

![All nine screens](final/00-gallery.jpg)

**The idea.** A commonplace book is where readers once pasted the things they wanted to keep: slips, cuttings, lace, a pressed leaf. Commonplace keeps the year in reading the same way. Each stat is a piece of paper pasted onto bookcloth, and each screen is a composition of those pieces.

It takes Herbarium's structure (many small papers arranged into a composition) and builds it from the vocabulary of the Cutout Studio screens: numerals cut through card to the paper beneath, olive card over plum laid paper, glassine slips with navy ink, gilt debossed frames, lace. It deliberately leaves out what made Herbarium and Bindery theirs: Pinyon script, Fraktur Cook, bright greens and salmon, cream grounds.

Live at `/concepts/commonplace` (`?s=<screen>` for one screen, `&still` to skip the motion). Every piece renders through the Cutout Studio's own paper renderer (`SheetView`), so the textures, deckle edges, cuts and pressings match the Studio exactly.

## System

**Grounds:** one dark bookcloth per screen, rotating through three.
| Oxblood `#4a2230` | Umber `#2c1f16` | Loden `#3a4122` |
|---|---|---|

**Papers:** at most three on a screen besides glassine.
| Olive card `#7a8146` | Plum laid `#5c3542` | Ochre `#9a7a3a` | Kraft `#b08a55` | Parchment `#efe5cf` | Glassine `#dfe9ee` (translucent) | Lace `#ece3cf` | Rust `#a9502d` (one accent at most) |
|---|---|---|---|---|---|---|---|

**Inks:** charcoal `#1f1d1b` on light stock, bone `#f4efe4` on dark stock, wine `#4a2230` for display words, gilt `#c9a75e` for foil pressings only, and navy `#2b3a63` on glassine only.

**Type**
- **Aktura** for numerals. Always *cut* through the stock, never printed, so the number shows the paper under it.
- **Avestrava** for display words: month names, the genre, the book title, the persona.
- **Newsreader italic** for the voice: a dry archivist with a straight face ("Nine books in thirty-one days. The ink ran low.").
- **IBM Plex Mono**, caps, tracked 0.14–0.22em, for labels.

**Ornament.** Frames and fleurons from the Studio library, pressed (debossed) into card, gilt on the dark stocks. Fleurons are cut through, so what's beneath shows. Die-cut outlines carry the nouveau shapes: arch, gothic window, scallop rosette, a leaf cut to a fleuron, lace doilies.

**Color carries data.** On Months, ordinary months are parchment and kraft, months with six or more books are olive, a month with none is glassine, and the peak is ochre with a gilt frame. Each punched hole is one book.

## Motion: pasted down

Every piece arrives as if laid by hand, in reading order. It starts a hair above the page (−18px, 103.5%, 1.2° turned) and settles flat on a spring (0.45s, no bounce), with pieces 75ms apart. A whole screen settles in under a second. Three exceptions:
- **slide:** glassine and slips tuck in from the side they overhang.
- **press:** stamps, rosettes, the peak month and the YOU/CROWD tags land at 118% and bite.
- **rise:** the bookmark and the buttons come up from below.

Only transform and opacity animate. With `prefers-reduced-motion`, pieces just fade in.

## Screens

| | | |
|---|---|---|
| ![](final/01-cover.jpg) | ![](final/02-books-read.jpg) | ![](final/03-pages.jpg) |
| ![](final/04-months.jpg) | ![](final/05-genre.jpg) | ![](final/06-rating.jpg) |
| ![](final/07-book-of-the-year.jpg) | ![](final/08-persona.jpg) | ![](final/09-summary.jpg) |

Each screen went through two rounds of critique and edits. See [CRITIQUE.md](CRITIQUE.md), and compare [v0](rounds/v0.jpg) → [v1](rounds/v1.jpg) → [v2](rounds/v2.jpg) → final.
