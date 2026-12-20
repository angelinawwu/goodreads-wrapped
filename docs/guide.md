# Goodreads Wrapped: a guide to the project

Start here if you're new to the repo. This guide covers:

- what the app is;
- how a reader's Goodreads shelves become a story;
- where the designs live and how they reach the screen;
- how to change things without breaking the pipeline between them.

The other docs go deeper on one thing each:

| Doc | What it's for |
| --- | --- |
| [`script.md`](script.md) | The 2026 story's copy, slide by slide, with the caption tiers and when each slide shows. |
| [`script-ideas.md`](script-ideas.md) | The ideas the script came from. |
| [`figma-handoff.md`](figma-handoff.md) | Rebuilding Cutout Studio screens in Figma, and bringing Figma designs back into code. |
| [`../CLAUDE.md`](../CLAUDE.md) | House rules for commits, branches, PRs and animation. They apply to people too. |

## What it is

Goodreads Wrapped turns a reader's Goodreads year into a "Wrapped"-style story: about fifteen slides that cover what they read, when, how they rated it and what that says about them. A few slides ask the reader to guess before the answer is shown.

- It's a **Next.js 16 app** (App Router, React 19) in [`frontend/`](../frontend). There is no database and no account system.
- **Parsing runs in the browser.** The reader's stats live in their own `localStorage` and nowhere else.
- **It's always the 2026 edition**, whatever else the library holds.
- **Visually, everything is paper.** Every slide is a collage of cut, debossed, torn and laced paper, drawn in our own tool, **Cutout Studio**. It's not HTML styled with CSS.

## Running it

```bash
npm install --prefix frontend   # also turns on the git hooks (see "Designs and git" below)
npm run dev                     # http://localhost:3000
npm run lint
npm run build
```

Run all of these from the repo root.

`/make`, `/wrapped`, `/cutout`, `/diorama`, `/studio` and `/concepts` only work in development. [`frontend/proxy.ts`](../frontend/proxy.ts) returns a 404 for them in production. Until launch, the public site is only the "still being written" home page (`/`).

The proxy is an **allowlist**: only `/`, `/api/notify`, `/robots.txt` and `/sitemap.xml` get through in production. A new page or API route is private until someone adds it there, so merging tools to `main` doesn't publish them. Files in `public/` (fonts, the Diorama plates and uploads) skip the proxy and are reachable by direct URL, so don't put anything private there.

To try the full flow, open `/make` and enter any public Goodreads profile link or username. A profile with books marked read in 2026 gets a story.

## The routes

| Route | What it is | Main file |
| --- | --- | --- |
| `/` | The public "still being written" home page: a Studio screen with an email sign-up. | `components/still-writing/StillWriting.tsx` |
| `/make` | Start: the reader enters their Goodreads profile (or drops a CSV export). | `app/make/page.tsx` → `components/wrapped26/Start26.tsx` |
| `/wrapped` | The 2026 story itself. | `components/wrapped26/Story26.tsx` |
| `/cutout` | **Cutout Studio**, the design tool every screen is drawn in. | `components/cutout/CutoutStudio.tsx` |
| `/cutout/play` | Plays Studio screens as a story, for previewing motion. | `components/cutout/Player.tsx` |
| `/diorama` | **Diorama Studio**: picture-book scenes you fly *into*, cut from old illustrations. See below. | `components/diorama/Studio.tsx` |
| `/figma-spec` | Dev-only export of Studio geometry for the Figma rebuild. | see `figma-handoff.md` |
| `/studio`, `/concepts/*` | Older experiments (a 3D fold studio, a "commonplace book" concept). Not part of the product. | |

`components/story/` and `components/Shelf.tsx` belong to the earlier, pre-2026 version of the story and start page. Nothing in the 2026 flow uses them.

## From a Goodreads profile to a story

```
/make                                                         /wrapped
 profile link ─► PirateReads ─► LibraryBook[] ─► Open Library ─► WrappedStats ─► facts ─► beats ─► Stage
 (or CSV)        piratereads.ts   (csv.ts)        enrich.ts      stats.ts        facts.ts  beats.ts  Player.tsx
                                                  process.ts     store.ts (localStorage)
```

Everything in this pipeline lives under `frontend/`.

1. **Reading the shelves.** All in [`lib/wrapped/piratereads.ts`](../frontend/lib/wrapped/piratereads.ts):
   - The reader pastes a profile link or a username.
   - A username is turned into a numeric Goodreads id by [`app/api/goodreads-user`](../frontend/app/api/goodreads-user/route.ts). Browsers can't follow Goodreads' redirect themselves.
   - The shelves are fetched from [PirateReads](https://www.piratereads.com), a free, keyless API that reads public Goodreads shelves.
   - PirateReads is slow (2–4s a page) and has no read dates, so the review date stands in for the date read.
   - **The CSV fallback:** a reader with a private profile can drop their Goodreads library export instead. It's parsed by [`csv.ts`](../frontend/lib/wrapped/csv.ts).
2. **Filling in the books.**
   - [`enrich.ts`](../frontend/lib/wrapped/enrich.ts) asks Open Library for covers, page counts and subjects. It sends titles, authors and ISBNs, nothing else.
   - [`genres.ts`](../frontend/lib/wrapped/genres.ts) maps subjects to genres.
   - [`process.ts`](../frontend/lib/wrapped/process.ts) runs both and reports each book as it's done. `/make` shows "Shelving 12 of 43" from those reports.
3. **The numbers.** [`stats.ts`](../frontend/lib/wrapped/stats.ts) builds `WrappedStats`: books, pages, months, ratings, genres, authors and the want-to-read pile. [`store.ts`](../frontend/lib/wrapped/store.ts) saves them to `localStorage` and `/wrapped` reads them back.
4. **What the story says.**
   - [`story26/facts.ts`](../frontend/lib/wrapped/story26/facts.ts) works out every sentence's numbers and picks each caption's tier, following `script.md`.
   - [`archetype.ts`](../frontend/lib/wrapped/archetype.ts) picks the reader's title ("The Narrator", "The Villain"…).
   - All of this is pure code, so you can check the copy without a browser.
5. **Which slides, with what on them.** [`story26/beats.ts`](../frontend/lib/wrapped/story26/beats.ts) turns the facts into **beats**. A beat is one slide: a Studio screen with this reader's text set into it. It does this by finding marks by id (`g26-…`) and replacing their text. Some beats also reshape the drawing:
   - ribbon lengths;
   - how many stars are cut;
   - which bookmark ribbon is left hanging after the quiz.

   A beat that asks a question (`wait`) has a second screen for after it's answered.
6. **Playing it.** [`Story26.tsx`](../frontend/components/wrapped26/Story26.tsx) handles:
   - the beats in order and the progress threads at the top;
   - tap left / tap right, press-and-hold to pause, and the arrow keys;
   - the four interactive moments;
   - saving the summary as an image.

   The paper itself is drawn and moved by `Stage` (below).

## Cutout Studio, and how designs reach the app

**Cutout Studio (`/cutout`) is where every slide is designed**, and its saved file is the source of truth for what the story looks like.

### The model

The model lives in [`components/cutout/model.ts`](../frontend/components/cutout/model.ts).

- A **Screen** is one slide. It has a background colour and a stack of sheets.
- A **Sheet** is a piece of paper: position, size, rotation and colour, plus:
  - **stock:** texture, grain, thickness and edge (deckle, torn, straight);
  - **outline:** an optional die-cut shape, such as `gw-bookmark` for the ribbons;
  - **motion:** how it enters and exits (`top`, `left`, `stay`…), an `idle` loop (`sway`, `float`…) and a delay.
- A **Mark** is something printed on, pressed into or cut through a sheet: text, or a shape from the shape library. Its `mode` is `ink`, `deboss`, `emboss` or `cut`. A `cut` mark shows the sheet below through it.
- Screens are grouped into **slides**, and each slide has **takes**: alternative designs of the same slide. The 2026 story is the take named `2026`. Its screens have ids starting `gw26-`.

### The files

All of these are in `frontend/designs/`.

| File | What writes it | What reads it |
| --- | --- | --- |
| `cutout-studio.json` | The Studio, on every save (through `app/api/cutout`, dev only). **The source of truth.** | The Studio. |
| `story-2026.json` | Mirrored out of `cutout-studio.json`: just the `2026` take. | `/make` and `/wrapped`. |
| `home.json` | Mirrored out: just the "Home" screen. | `/`. |
| `archive.json` | The Studio's archive of old screens. | The Studio. |

Never edit `story-2026.json` or `home.json` by hand. They're regenerated by [`scripts/sync-designs.mjs`](../frontend/scripts/sync-designs.mjs) before every `dev` and `build`, and by the Studio on save.

### Designs and git

`npm install` points git at the hooks in [`.githooks/`](../.githooks):

- **After each commit:** if a design file changed, the hook commits it on its own as **"Save the latest Cutout Studio designs"**. Don't be surprised by that commit after yours. It's how Studio edits get into history.
- **Before each push:** the same check runs.

### Generating the 2026 screens

The 2026 screens were first generated by [`scripts/story-2026.ts`](../frontend/scripts/story-2026.ts). Some were drawn from the Figma file, the rest were drawn in the same hand. Run it from `frontend/`:

```bash
node scripts/story-2026.ts                           # adds any 2026 screen the Studio doesn't have yet
node scripts/story-2026.ts --only gw26-quiz,gw26-genre  # rebuilds just those (your Studio edits to others are kept)
node scripts/story-2026.ts --force                   # rebuilds all of them: loses Studio edits to 2026 screens
node scripts/sync-designs.mjs                        # then mirror story-2026.json
```

**Edit in the Studio, or in the script, but know which one wins.**

- An edit in the Studio sticks until someone runs the script with `--force`, or with `--only` naming that screen.
- The script is better for structural changes the story depends on.
- The Studio is better for look and feel.

### The one rule for editing a 2026 screen

The story finds things by id. **Keep the `g26-…` ids on sheets and marks** when you restyle a screen. You can move them, recolour them, resize them, change their font or put a different shape behind them. If you delete or rename one, the reader's numbers have nowhere to go.

The sheets that controls are laid over are also found by id:

- the quiz ribbons, `g26-quiz-ribbon-0…3`;
- the doors, `g26-title-door-L` and `-R`;
- the profile slip on `/make`, `g26-start-slip`.

### Fonts

The Studio's fonts are in [`components/cutout/fonts.ts`](../frontend/components/cutout/fonts.ts): Aktura, Newsreader, Playfair, a blackletter and IBM Plex Mono. **Text is measured, not laid out by the browser.** Fitting a number into a cut or wrapping a title (`markSize`, `wrap`, `fit`) only works once the fonts have loaded. That's why both 2026 pages wait for `useFaces()` before they render anything.

## The Stage: how paper moves

`Stage` in [`components/cutout/Player.tsx`](../frontend/components/cutout/Player.tsx) draws one screen and animates the step from the previous one. The Studio's player, `/make` and `/wrapped` all use it, so motion is defined once.

- **Laying out for the device.** [`adapt.ts`](../frontend/components/cutout/adapt.ts) reflows a 1080×1920 design for whatever frame it's in:
  - Ground (full-bleed sheets) stretches.
  - Clusters of paper keep their relationships and grow to fill the frame.
  - Text can rewrap.
  - A screen with **`reflow.hang`** on keeps paper that hangs off an edge pinned to it on any phone. The quiz's ribbons and the month ribbons use this.
- **Arriving and leaving.** Sheets slide in from their `enter` edge and out to their `exit` edge, staggered back to front:
  - arrive: 0.85s, ease-out-quart;
  - leave: 0.7s, ease-out-cubic.

  These are longer than UI motion on purpose: big sheets of paper crossing a whole screen.
- **Carrying.** A sheet with `enter: 'stay'` whose **name** matches a sheet on the previous screen is carried across. It eases from where it was to where it is now (0.8s, ease-in-out-cubic). This is how the picked quiz ribbon becomes the genre slide's ribbon.
- **Idle loops** are CSS keyframes in `player.module.css`. They're read off the clock, so a carried sheet keeps its sway instead of restarting it. Paper hung from the top edge swings from the edge.
- **Poses** (`poses` prop) move a sheet live, on top of where the story put it. The controls use them:
  - a ribbon gives under the pointer;
  - an answer card presses in;
  - the doors are pulled ajar while they're held.
- **Reduced motion:** idles and poses are switched off, and Framer Motion is set to `reducedMotion="user"`.
- **Overlays.** `overlay` draws live HTML (buttons, the profile form) over the laid-out screen. It's in the table's own design px (1080 across), so it lines up with the paper on any device.

## The interactive moments

| Slide | Control | How it works |
| --- | --- | --- |
| Quiz | Four bookmark ribbons | Pick one: it tugs down, the right one stays, the rest are drawn back up. The right ribbon carries into the genre slide. "I'd rather not know" skips. |
| Hot take | Higher / Lower cards | Press feedback on the card; the answer reveals the average. |
| Book of the year | Two bookplates | Pick one; it's the book of the year on the summary. |
| Title | Double doors | Press and hold (or hold Space/Enter): the doors ease ajar at a steady pace for 1.1s, then swing open on the archetype card. Let go early and they settle shut. |

They're all clear `<button>`s laid over the paper, with an `aria-label`, keyboard support and a visible focus ring.

## Diorama Studio

**Diorama Studio (`/diorama`) is a second, separate design tool**, for picture-book scenes that the camera travels into. It doesn't share a model with Cutout Studio, and nothing in the 2026 story reads its files yet. It's dev-only, like the other tools.

### The idea

A **book** is one 3D world and one continuous camera move.

- **Layers** are flat pieces of paper standing in the world at different depths: a piece cut from an illustration, a whole plate, a paper card in a shape (with holes cut through it), set type, or one of the reader's book covers.
- **Screens** are moments on the timeline where the camera rests. Moving between them is a **travel** down the camera path (`glide` along a curve, or `zoom` straight into the next focal plane), so every layer gets parallax for free. A deeper screen can sit behind a hole cut in the one before it.
- Units: a world unit is one CSS px on the phone frame when a plane sits exactly `focal` in front of the camera. The camera looks down −z.

The model, with comments on every field, is [`components/diorama/model.ts`](../frontend/components/diorama/model.ts).

### Where things live

| Thing | Where |
| --- | --- |
| The editor | [`components/diorama/`](../frontend/components/diorama): `Studio.tsx` (shell and shortcuts), `Stage.tsx` (the WebGL world), `Timeline.tsx`, `Inspector.tsx`, `LayersPanel.tsx`, `Library.tsx`, `Adjust.tsx` |
| Camera path and timeline math | `world.ts`, `anim.ts` |
| Text, shaped paper and covers | `make.ts` draws them; `MakeFields.tsx` edits them; `Insert.tsx` is the top bar's Text / Shape / Cover menus |
| The reader's data (tokens, sample readers, show-when, fill) | `data.ts` |
| End cards (the summaries the reader picks from and saves) | `ends.ts` (model, matching, copying from scenes, drawing, export); `EndCards.tsx` is the tool; `PlayerEnds.tsx` shows them at the end of the story |
| Editor state and undo | `store.ts` (zustand) |
| The cutting table | `cut/CutTable.tsx`, with object selection in `cut/segment.worker.ts` and the magnetic lasso in `cut/livewire.ts` |
| Plates to cut from | `public/diorama/plates/` (`<n>.webp`, `thumbs/<n>.webp`, `manifest.json`): 110 illustrations from the "Images" section of the Figma file |
| Saved books | `designs/diorama/<book id>.json` |
| Dropped or pasted images | `public/diorama/uploads/<hash>.<ext>` |
| Save / upload APIs (dev only) | `app/api/diorama/route.ts`, `app/api/diorama/upload/route.ts` |

### Saving, and getting your work into git

- Every edit saves to the browser's **IndexedDB** at once. In development it's also written to **`designs/diorama/<id>.json`**. On load, the newer copy of each book wins ([`persist.ts`](../frontend/components/diorama/persist.ts)).
- A book stores only each cut's **mask** (a PNG data URL at the plate's resolution), not the cut image. The piece is rebuilt from plate + mask, which is why book files can still be a few hundred KB.
- Images you drop or paste (⌘V takes images, files and image links) are saved to `public/diorama/uploads/`, named by a hash of their contents. The book refers to them by that path.
- **Unlike Cutout Studio, nothing commits Diorama files for you.** The `.githooks` only cover Cutout designs. After a session, commit the book and any new uploads yourself:

  ```bash
  git status                 # look for designs/diorama/ and public/diorama/uploads/
  git add frontend/designs/diorama/<id>.json frontend/public/diorama/uploads/<new files>
  git commit -m "Save the latest Diorama Studio book"
  ```

  Commit the uploads in the same commit as the book that uses them, or the book will show missing images. Uploads end up in `public/`, so they're public by direct URL once deployed: only paste images you're happy to publish.

### Using it

- **Views:** `1` screen (what the phone sees), `2` split, `3` an orbiting 3D view of the whole world. Switching views refits the phone frame.
- **Moving around the screen view:** `Space`-drag (or middle-drag) pans, pinch or `⌘`-scroll zooms, and double-clicking empty space refits. Plain drags and scrolls on empty space don't move anything.
- **Library:** pick a plate or an upload to place it. Double-click a plate layer to open it on the **cutting table**. Saving the cut swaps the layer for the piece, keeping the art where it was.
- **Cutting table:** object select, magic wand, magnetic lasso, edge-aware brush and eraser (`X` swaps), paper knock-out and ink-only. `[` `]` brush size, `Q` cycles overlay / piece / plate, `F` fits, `Enter` applies, `⌘Enter` saves, `Esc` leaves.
  - **Object select** (`S`) runs Segment Anything 2.1 (small) in the browser through transformers.js. The model downloads once from Hugging Face (about 100 MB, no key) and is cached. WebGPU is tried first; a software GPU, a GPU error, or an encode that stalls for 25 s drops to the CPU (WASM, a 4-bit encoder, about ten seconds a plate). Hover shows the object under the pointer, click takes it, `⇧`-click refines it. Drag a box (or, with the Lasso shape, draw loosely) across several things to take every object inside the drag: a grid of point prompts is decoded one by one, and each confident, stable mask that stays inside the drag is kept, so the sea or sky a drag passes over drops out. Results are refined with a guided filter against the plate, so cut edges follow the drawn lines rather than SAM's 256² outline. The ONNX export ignores `input_boxes`, so boxes go in as two corner points labelled 2 and 3.
  - **Magnetic lasso** (`L`) is intelligent scissors: a cost map from a lightly blurred Lab colour gradient (so hatching doesn't outshout outlines) and its ridge line, searched lazily from each anchor. Click once, then trace with the button up or down; the line clings to the strongest edge within **Width** of the pointer and drops anchors as it goes (**Anchor every**). Click pins an anchor, `⌫` takes one back, double-click, `↵` or the start point closes. With Magnetic off it's a freehand / polygon lasso.
- **Timeline:** `Space` plays (on release, so holding it to drag-pan doesn't); `,` `.` step a frame; `⌥←` `⌥→` hop between screens (plain arrows too, with nothing selected). `⌘`-scroll zooms the timeline. `M` marks a screen where the camera is, `N` adds one after this one. `K` keys a layer's position, depth, scale and rotation; `R` records every change as a key.
  - **Rows** run in story order (the book's grade, then each layer by the screen it belongs to) and never reorder when you select something; the selected layer's rows are tinted. A thin line between two keys marks where a value is changing.
  - **Clicks:** the ruler and the Story row scrub the playhead. On a keyframe row, a click on empty space picks that layer and leaves the playhead where it is. A click on a key jumps the playhead to it.
  - **Several keys:** `⇧`- or `⌘`-click a key to add it to the selection (or take it out), or drag a box from empty space on the keyframe rows to pick every key it touches (`⇧` keeps what was picked). Layer and colour keys mix. The inspector then sets one curve on all of them, and `Delete` removes them all, each in a single undo step. Dragging any picked key moves them all, keeping their spacing; a click on one of them picks just it. With a key picked, `Delete` takes the key, not its layer.
  - **Dragging keys** snaps (within 6px) to screen edges, other keys and the playhead; `⇧` snaps to tenths of a second instead. Dropped on a screen's start, a key holds for that screen's rest; anywhere else it stays exactly where you let go.
  - **Easing:** every key (position, colour, grade, and the entrance presets) defaults to **Match screen travel**: it eases with the curve of the travel it plays during, and follows that curve if you change it. Pick a curve in the key's **Easing into this key**, or drag a handle, to give it its own. **Bounce** (overshoots the target by about 9%, then settles back smoothly; its handles drag like any curve) is one of the curves, for keys and travels alike. Books from before this switched their keys that had the old defaults (out-quart for layer keys, in-out-cubic) to Match, once.
- **Selecting several layers:** on the screen view, drag a box from empty space to pick every layer on this screen it touches (`⇧` keeps what was picked). A screen covered in plates has no empty space, so `⌘`-drag starts a box anywhere, and `⌘`-click adds a layer to the selection or takes it out (as `⇧`-click does). A box doesn't pick a backdrop it sits entirely inside, or layers from other screens seen in the distance (like `⌘A`, it keeps to the screen you're resting on). With several picked, a dashed box goes round them all: drag a corner to scale them together, or its knob to turn them together (`⇧` snaps to 15°), about the box's centre. Each keeps its depth, so the group looks the same from here and its parallax is unchanged. One drag is one undo step. The rule is `quadTouchesBox` and the `marquee` / `group` drags in [`Stage.tsx`](../frontend/components/diorama/Stage.tsx).
- **Layers:** arrows nudge (`Shift` ×10); `]` `[` move up or down one place in the screen's stack (`⌘]` `⌘[` all the way to the front or back), slotting between the new neighbours in depth while keeping the size on screen; `H` hides; `Delete` removes.
  - **Copies:** `⌥`-drag a layer on the screen view to drag out a copy, leaving the original where it was (one undo step). `⌘D` duplicates in place, a step down and to the right. `⌘C` / `⌘X` / `⌘V` copy, cut and paste the selected layers, keys and colour included. A paste keeps each layer's place in the frame, so pasting on another screen puts it on that screen. A paste on the same view lands a step off (a cut lands back where it was), and each repeated paste steps further. Copied layers go through the system clipboard with the pieces and images they show, so they paste into another book too. There, any keys pinned to screens that book doesn't have are dropped.
- **Colour:** every layer has a **Colour** folder in the inspector (brightness, contrast, highlights, shadows, fade, saturation, warmth, tint, hue), and the book has a **Colour grade** folder when nothing's selected. `C` opens or closes it. It's a folder, not a mode: closed, it still shows what's set ("2 keys, always on"). Two kinds of colour add together:
  - **Keyframes:** whole looks at moments on the timeline. Moving a slider keys the look at the playhead (held on the screen you're resting on, or pinned to the moment mid-travel). `◀ ◆ ▶` steps between keys and keys or un-keys the playhead. Keys ease into each other (matching the travel by default) and show as a **Colour** row under the layer, or a **Grade** row for the book. Click a key to jump there and edit its look and easing; drag it to retime.
  - **Always:** applied everywhere, on top of whatever the keys give (values add, then clamp to each slider's range). Books from before colour keys keep their adjustments here, so they look the same.
  - Hold `\` (or the eye in the folder's header) to compare with no colour at all. Layers also have soft shadows, with a Softness slider.
- **Paper:** the inspector's **Paper** section has a **Die-cut margin** (a paper border around the piece, in its colour), a **Soft edge** that fades the piece out inward from its outline like a blurred vignette (0 is a crisp cut; the value is roughly how many source pixels the fade runs, and it softens the margin too), and the drop **Shadow** with its **Softness**. Margin and soft edge are baked into the layer's texture, so they show in every view.
- **Turns:** a travel's path can be **Dive**, **Glide** or **Turn**. A turn swaps scenery like a theatre's sun-and-moon wheel: the screen keeps the framing of the one before it (choosing Turn copies that camera), and the layers you mark **Out** in the travel's list swing clockwise away while the ones marked **In** swing clockwise up into place. **Swing** is how far each turns (180° takes a frame-sized sky right round below the pivot), and **Pivot X / Y** is the point on the frame they turn about (default: centred, 92% down). Each layer turns about the spot that point covers at its own depth, so it reads as one flat turn. The swing is applied only when drawing, so the Inspector and keys still show a layer's own pose. **Key a night grade** holds the book's grade on the screen before and eases it darker, punchier and richer (brightness −30, contrast +24, saturation +20) in step with the swing; tweak the key afterwards like any other.
- **Page turns:** a travel's path can also be **Page**. The screen before becomes an old printed sheet: one corner lifts and rolls over, and the sheet turns away face down, showing this screen underneath. The camera cuts straight to this screen, hidden by the page.
  - **Options:** the **corner** that lifts first (↘ by default), **Roll size** (100% is the default; bigger rolls looser), the **paper** colour, and **Wipe** (on by default). The travel's **Ease** sets the pace.
  - **The look:** the roll is conical (tight at the lifting corner, looser away from it), tight as the corner lifts and loosest mid-turn, and its fold wavers rather than staying ruler-straight. The paper has grain, fibres, cockling, browned edges and a few foxing spots; its back shows the print faintly bleeding through, its lifted edge is slightly ragged with a dark line for its thickness, and it casts a soft, faint, paper-coloured shadow that fades out smoothly from under the roll. Light comes from the top left whichever corner lifts. On the leaving page, keys hold where they were when the turn began, but idle loops (sway, float, drift…) keep moving through the turn. It's drawn in `World.renderPageTurn` ([`world.ts`](../frontend/components/diorama/world.ts)).
  - **Wipe:** from the moment the turn starts, layers from the screens before it (and layers on no screen) stop being drawn, in both views, and the backdrop becomes blank paper in the turn's colour. Nothing is deleted: scrub back before the turn and it's all there, and undo works as usual. Layers from later screens that stand deeper in the world can still show through, as on any screen. Turn **Wipe** off to keep the old scenery under the page. The rule is `wipedAt` in [`anim.ts`](../frontend/components/diorama/anim.ts).
- **Adding text, shapes and covers:** the top bar's **Text**, **Shape** and **Cover** menus (or `T`, `O`, `B`) put one on the page you're looking at. `?` lists every shortcut.
  - **Text** is set in the Studio's own faces (`components/cutout/fonts.ts`). Double-click it on the screen to edit. **Wrap** is the line width (0 keeps lines as typed). **Finish** prints it as ink, **pressed** into the paper (the gravestone) or **raised**. **Initial** gives it a drop cap or an **illuminated** one: a gilded box with the letter in blackletter, for the top author. Die-cut margin and shadow work on text like on any piece.
  - **On its screens:** text shows only on the screens it belongs to. Its Motion section sets them: **Starts on** (the screen it was made on, to begin with) and **Lasts** (how many screens, its own included). It comes in over the last 0.6s of the travel to its first screen, landing as the camera does, and goes over 0.3s once the camera leaves its last (at once under a page turn, which carries it off on the sheet). **Comes in** picks rise (from 26px below, fading up), fade or cut, and **Over** how long; **Goes** picks fade or cut. Text lasting more than one screen holds its place on the frame while the camera moves on, unless **Hold on the frame** is off, which leaves it standing in the scene. Its keys still move it while it shows (say, nudging a line up on its second screen to make room). All of this is applied only when drawing, so keys and the Inspector show its own pose. **Only on its screens** off leaves it in the scene the whole book, for text you animate entirely yourself. The rule is `cueOf` / `cuePose` in [`anim.ts`](../frontend/components/diorama/anim.ts). Books from before this was explicit had their keys decide (any key on another screen, or an opacity key, turned it off); `explicitTextCues` in `model.ts` writes that down once on load, so they look as they did.
  - **Shapes:** card, rounded, arch, circle, star, waves, hill and cloud, with a **clean**, **deckle** or **torn** edge. **Holes** cut right through: add doors (arches), windows and **tears**, or **Row** to lay them out evenly. Each hole has its own edge: **Cut** (clean, the default), **Deckle**, or **Torn**, a ragged gap with a band of paler, fibrous paper round it where the top skin ripped back further than the rest (`tearHole` in [`make.ts`](../frontend/components/diorama/make.ts)). With the card selected, drag a hole's dashed outline on the screen to move it, or one of its corners to resize it about its centre (`⇧` keeps its proportions). **Wall of doors** in the Shape menu is a frame-wide card with four arches cut through, for "take a guess".
  - **Holes in the page:** a screen reached by a **Page** turn has **Tear a hole in the page** in its travel settings. It lays a sheet exactly over the frame, in the turn's paper and browned at the edges like the blank page, a hair behind everything already on the screen, with a torn hole in it. Press it again (or **Tear** in the sheet's Holes) for more holes, each in a new spot. The sheet is an ordinary paper layer called **Page**: change each hole's shape, edge and size like any card's, and the sheet follows the turn's paper colour. Whatever stands deeper shows through the holes: push layers back with `⌥`-scroll, or use a hole's door button to add the next screen through it. With nothing behind, a hole shows the blank page underneath.
  - **Through a hole:** the door button beside a hole adds the next screen just past the card, centred on that hole. The travel dives through it, and anything you add on the new screen lands behind the wall.
  - **Covers** stand in for the reader's books (Favourites 1–5, the hot take). The studio draws a sample cover from the sample reader. Pressing `B` again adds the next favourite the screen doesn't have yet.
  - **Thread** (in Paper) hangs a piece from a thread drawn up from its top, and hinges it at the top so a sway swings it. For stars dangling from the sky.
- **Genre bars** (Shape menu) put the reader's top five genres on the screen you're resting on, as horizontal bars torn through the page, each as long as its genre's share and showing that genre's window scene (the top three are the quiz windows' own scenes), with the line and each genre's name and share above its bar ([`bars.ts`](../frontend/components/diorama/bars.ts)). Rest on the screen right after the top genre's (the one a **Window** travel stepped into) and it zooms back out: the screen takes the top genre's framing and a **Window** travel, and across it the camera pulls out of that scene until it is the top bar of the chart. Bars on a screen with layers of its own don't move it; set its path to **Window** by hand.
- **End cards** (the top bar's **End cards**) are the summaries at the end of the story. Every reader gets three, a **classic** card, one for their **archetype** and one for their **top genre**, and picks which to save, as Spotify Wrapped does. Each card is two things drawn one over the other ([`ends.ts`](../frontend/components/diorama/ends.ts)):
  - **Its scene:** a full-frame diorama built exactly like an archetype scene: backdrop, colour grade, and layers standing at depths. **+ From scenes** and **+ From windows** make a card for each archetype scene or genre window, copying the scene in. **Copy from** copies a whole scene, or one layer at a time, onto the card you're on. Copies land exactly where they were: an archetype scene at rest (or as it starts), a genre window as seen once you've stepped inside the top one. Each layer keeps its depth and is moved and sized so it's drawn on the card where the scene drew it, with any move it made inside folded in (`bakeLayer`).
  - **Its layout:** the words and books, which sit in the same place on every card using that layout, always on top, whatever the scene does. Layouts are edited on the **Layouts** tab, over any card (**Over**). Positions are frame px from the card's middle. A card can leave one of its layout's layers out (the eye in its Layout list) and print every word in its own **Ink**, for a dark scene. **G** shows the guides: the margins, the middle (layout layers dragged near it snap to it) and, on the Cards tab, a box round each layout layer so the scene can be dressed round the words. `⌘C` / `⌘X` / `⌘V` copy, cut and paste the selected layer. Pasted back where it came from it lands a step off; pasted into another layout, or onto a card, it keeps its exact place. On the Cards tab a layout's layer pastes into the card's layout, anything else into its scene. A scene layer pasted into a layout keeps its size and place on the card. `⇧`- or `⌘`-click (on the stage or in a list) picks several layers: drag any of them to move them all, and arrows, `⌘C`, `⌘D` and `Delete` act on them all. **Align** (above the layer inspector) lines them up with **each other**, the guides' **margins** or the **card**'s edges, by their left, centre or right, top, middle or bottom, or spaces three or more evenly across or down, the outermost staying put (`alignShifts` in `ends.ts`). The keys are Figma's: `⌥A` `⌥H` `⌥D`, `⌥W` `⌥V` `⌥S`, and `⌥⇧H` / `⌥⇧V` to space out. A single layer lines up with the margins or the card. It measures what's drawn, so a layer swaying on an idle loop lines up where it is at that moment.
  - **Which cards a reader gets** is matched as the scenes are: an archetype card by its archetype id, a genre card by the reader's top genre (kindred genres too), each kind with an optional card for anyone else. Readers get the first classic card. The **Reader's pick** tab shows the three this sample reader gets, as the reader will: tap one to leave it out, then **Save images**. Cards save as PNGs at a phone's full resolution (1170 × 2532), still, without guides.
  - **In the story** (`/wrapped`, [`PlayerEnds.tsx`](../frontend/components/diorama/PlayerEnds.tsx)), a tap on from the last screen brings up the cards this reader gets, picked from their own archetype and top genre: swipe between them, and **Save image** saves the one in front (the share sheet on a phone, a download elsewhere). A last screen that moves on by itself goes on to them once it has rested. **Watch again** and **Start over** sit under them.
  - **Long names stay on one line:** a layout text layer with a width that shows `{topAuthor}`, `{genre}` or `{genre1}` is cut with an ellipsis where it runs past its width, instead of wrapping (the text's `oneLine`).
- **The reader's data:** text can hold `{tokens}` (Insert data… lists them). They're named after `WrappedStats`, flattened: `{books}`, `{heightCm}`, `{avgRating}`, `{topAuthor}`, `{genre1}` and `{genre1Pct}`, `{wantToRead}`, `{archetype}` and so on.
  - **Sample reader** (the book's inspector, with nothing selected) is who the studio shows. **Typical**, **Light** (4 books, 2 genres) and **Avid** (163 books, long names) test a screen at the edges. Any value can be typed over. It's saved with the book as `sample`.
  - **Show when** (a layer's **Data** section) draws a layer only while a value passes, such as the fourth star when `avgRating` is at least 3.5. A cover with no book behind it (Favourite 4 for a light reader) hides itself.
  - **Fill from** sets a layer's reveal from a value: `genre2Pct` "full at" 50 shows a bar 22/50 of the way. Bars, towers, progress.
- **Reveal** is a property like opacity (keyable, in Place): how much of the layer shows, wiped in from its **hinge** side (left, right, base, top, or out from the middle).
- **Idle loops** add **Bob** (riding a swell: rises and rocks a beat behind, for the ship and the books above the waves) and **Flicker** (at full amount it's dark with the odd double flash: lightning; a little is candlelight).
- **Presets** add **Pop**, **Drop** (falls in from above with a little overshoot) and **Grow** (reveal 0 → 1). Select several layers and the Motion presets **stagger**: they play one after another, left to right and top to bottom, **Stagger** seconds apart, during the screen's rest.
- **Moving on:** a screen's **Moves on** is **Tap** (the default), **Hold** (press and hold to travel on; let go early and it runs back; for the double doors) or **Auto** (plays straight on after its rest). The timeline marks hold and auto screens, and Present in **Tap** mode follows them, with a ring that fills while you hold.
- **Inspector sections fold:** click a section's title. Folds stay as you select other things.
- **Camera:** `F` flies the camera freely; `M` while exploring adds a new screen there. `P` presents the book full-screen. The **Play / Tap** switch beside the Present button picks how it runs (and is remembered): **Play** (the default) plays every screen straight through like the timeline and rests on the last one; → or a click jumps to the next screen and ← to the one before without stopping, Space pauses. **Tap** plays each screen's length once, then waits on it until you tap, press → or Space; a tap starts the next transition straight away, even if the screen's length hasn't finished (← goes back, `A` autoplays). Whenever Present is resting, idle loops (sway, float…) keep moving. `Esc` leaves. Leaving puts the studio back as it was: view, pan and zoom, playhead, selection and the timeline's zoom and scroll.
- **Reframing a screen:** each screen's framing is locked. To change it, select the screen and press **Reframe** in the inspector. Only then do its camera fields, "Use this view", its arrows in 3D, the dashed "Next" frame on the screen before it, and `M` from Explore act on it. **Done reframing**, `Esc`, or selecting something else locks it again.

## Where to make common changes

| I want to… | Change |
| --- | --- |
| Restyle a 2026 slide | Open `/cutout`, pick the slide, go to the `2026` take. Keep the `g26-` ids. |
| Change a caption or tier | `lib/wrapped/story26/facts.ts` (and `docs/script.md`, so they agree). |
| Change which marks get which text | `lib/wrapped/story26/beats.ts`. |
| Add a slide | Draw it in the Studio (or add it to `scripts/story-2026.ts`), then add a beat in `beats.ts`. |
| Change a control (ribbons, doors…) | `Controls` in `components/wrapped26/Story26.tsx`. |
| Change the start page | `components/wrapped26/Start26.tsx` (the paper is the `gw26-start` screen). The fetching logic is in `app/make/page.tsx`. |
| Change how paper moves | `components/cutout/Player.tsx`. It affects every story and the Studio player too. Read the comments on the timing constants first. |
| Work on a Diorama Studio book | Open `/diorama` in dev. Commit `designs/diorama/` and any new `public/diorama/uploads/` files yourself afterwards. |
| Make a new route public | Add it to `PUBLIC` in `proxy.ts`. Only do this at launch, or for something meant for everyone. |
| Change how screens reflow on phones | `components/cutout/adapt.ts`. This also affects every screen, so check a few in `/cutout/play` at phone and desktop sizes. |

## Conventions

- **Commits:**
  - Commit subjects are plain imperative: "Hang the quiz ribbons from the top edge". No `feat:` prefixes.
  - One concern per commit.
  - Run `npm run lint`, plus `npm run build` for bigger changes, before committing.
- **Branches and PRs:** branch off `main` and open PRs against it.
- **Never commit reading data.** That means `goodreads_library_export*.csv` or anyone's stats.
- **Motion** follows the animation rules in `CLAUDE.md`:
  - ease-out for things arriving;
  - about 200ms for UI responses;
  - only `transform` and `opacity` animate;
  - hovers are gated to real mouse pointers;
  - everything has a reduced-motion version.
- **Copy** follows the voice rules at the top of `script.md`: a dry, wry narrator who talks to "you".
