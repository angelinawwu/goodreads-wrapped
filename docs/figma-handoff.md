# Cutout Studio ⇄ Figma handoff

How Cutout Studio screens get rebuilt in Figma, how the Figma design system maps back to the Studio, and what to change in code when designs come back. Written for the next agent: follow it top to bottom and you can redo the whole rebuild, or a single screen, without rediscovering anything.

- **Figma file:** `2026 GW brand visualization`, key `kjzCQFne530kEqYv41x0LC`, Page 1.
  - **Screens:** section **Cutout Studio**.
  - **Sheet colours:** the designer's swatch frame, **Frame 8** (`119:2756`).
- **Tools:** [`frontend/scripts/figma/tools/`](../frontend/scripts/figma/tools). Their working files (specs, generated scripts, screenshots) go in sibling folders that git ignores: `spec/`, `out/`, `out2/`, `sys/`, `shots/`.
- **Export route:** [`/figma-spec`](../frontend/app/figma-spec/FigmaSpec.tsx) is dev-only. It puts every screen's geometry on `window.__spec`.

## What's in the Figma file

### Layout of the section

| Row | Contents |
| --- | --- |
| y 400 | The user's own screens (the end of the Studio's layer list), then **Story view** (the player chrome and the Hook · Nouveau phone slide). |
| y 2600 / 4720 / 6840 | The 72 Goodreads Wrapped takes. Rows are Nouveau / Cloth / Folio; there are 24 slide columns. |
| y 8960 | **Commonplace**, the 9 pages drawn in code (`components/commonplace/screens.ts`), each under its beat's column. Persona has no column, so it sits in a 25th. |
| y 11080 / 13200 | **Herbarium** and **Bindery**, the retired drafts in `designs/archive.json`, 24 columns each. |

Columns are beats in story order, 1200 apart starting at x 40, so every system's take of a beat lines up vertically. The Library's "Mine" system is the user's own screens on the y 400 row.

Each screen is a frame named exactly as in the Studio.

### The shape library

The **Cutout Shapes** section (x 37000, y 9500, to the right of the older raster ornament grids) holds all 193 shapes from the Studio's shape picker as components. They're vectors, not images, and named `Category/Label` so the Assets panel groups them: Basic (21), Frames by source sheet (Set 1–7, 84 in all), Fleurons, Centered, Sides, Corners and Doilies (38).

- Each category is a frame with a title, a source note and a wrapping grid of captioned cells.
- Every path is a `· solid` vector with its fill bound to `ink/Charcoal`. Constraints are Scale, so resizing an instance scales the shape.
- The lace and linen doilies also have `· sheer n` vectors under the solid one, with the tone's opacity on the fill.
- Each component's description gives its Studio id and viewBox, and for frames the stretch bands. In the Studio, frames lengthen along their straight rules; in Figma they only scale.

### Structure inside a screen

Each sheet is a frame named after the Studio sheet. Its children are:

- **`Paper`**: the die-cut outline. It's a SUBTRACT boolean when the sheet has cut marks (the cut marks are its children), otherwise a plain vector.
  - **Fills:** the paper colour (bound to a variable), then the texture tile (IMAGE, SOFT_LIGHT), then the sheen (GRADIENT_LINEAR, SOFT_LIGHT).
  - **Effects:** an **Edge** style. On translucent stock it's a **Frost** style instead.
- **`Paper · sheer`**, only on die-cut outlines with sheer parts. It sits under `Paper` at the tone's opacity.
- **Marks**, in the Studio's layer order.
  - **Print** marks: ink fill (bound to an `ink/*` variable), then texture, then sheen.
  - **Deboss** marks: paper-colour floor, then a multiply floor tint, then optional ink, then texture and sheen. Effects use a **Press** style.
  - **Shape marks with sheer tones** are a group: `· sheer n` vectors under a `· solid` vector.

Two more rules:

- **Sheet drop shadows sit on the sheet frame itself**, as a **Lift** style, so cut, press and ink all live on the parent layer.
  - Sheet frames don't clip when their content fits. A clipped frame hides its own shadow inside cut holes.
- **Translucent stock** (`sheet.opacity < 1`) works differently:
  - The frame stays at 100% opacity, and the opacity moves onto the paints.
  - Paper, sheer and pressed layers are multiplied by the sheet opacity. Printed ink is multiplied by `(1 + opacity) / 2`, because ink on vellum keeps more body than the vellum itself.
  - The drop shadows *and* the background blur sit together on `Paper` (a Frost style), with **Show behind transparent areas** off.

### Variables: collection `Cutout`, mode `Studio`

| Variable | Contents |
| --- | --- |
| `paper/<Family>/<700·500·400·200>` | The designer's swatch families from Frame 8: Olive, Plum, Umber, Wine, Indigo. The `500` step is the Studio colour. |
| `paper/<Name>` | Every other paper colour the screens use. Names follow `SWATCHES` in `components/cutout/model.ts` where it has one. Vellum = the Studio's *Glassine*, `#dfe9ee`. |
| `ink/<Name>` | Aliases of the paper variable with the same hex, for the colours used as ink. |
| `shadow/blur` | Number, **1.75**. The blur of every sheet drop shadow and cut wall. Change it once to soften or harden everything. |

The names and hexes live in [`palette.js`](../frontend/scripts/figma/tools/palette.js). Add a colour there, not by hand in Figma, so the next rebuild keeps it.

`gen-system.js` prints `unnamed #hex` for any colour the specs use that `palette.js` doesn't name: name it there first. `sys-rt.js` only binds variables that exist, it doesn't create them. So after adding colours, create the missing `paper/*` variables (and `ink/*` aliases of them) in the `Cutout` collection, copying the scopes of `paper/Vellum` and `ink/Charcoal`. Run `gen-system.js` over every spec, including the document's (`node spec.js <all doc ids> ../spec/doc.json`), so the tone tints stay the same averages the existing Edge styles were made from.

### Effect styles

Thickness buckets are 0, 10, 20, 30, 40, 50, 65 and 85, in hundredths of `sheet.thickness`. The tone is the paper's luminance: Light ≥ 0.5, Mid ≥ 0.2, Dark below that.

| Style | On | What it is |
| --- | --- | --- |
| `Lift/<t>` | sheet frame | Two hard drop shadows, near and far, with radius bound to `shadow/blur`. Offsets and alphas follow `sheetShadows` in `build.js`, with `t = thickness × lift`. |
| `Edge/<Tone>/<t>[ · cut]` | `Paper` | Lip bevel: a multiply shade and a screen light, using the tone's average tints from `tint.ts`. `· cut` adds the hard cut-wall shadow in the paper's core colour. |
| `Press/<Tone>/<dent>[ · inked]` | deboss marks | Inner walls, plus mirrored outer shoulders, at dent 1.0–4.0 px. `· inked` adds the ink glint. |
| `Frost/<op>% · blur <b> · lift <t> · <Tone> <t>[ · cut]` | `Paper` on translucent stock | Lift and Edge scaled by the opacity, plus a background blur: `sheet.blur × 24 × 4.5`. |

There are also text styles, `<Family>/<Style> <size>[ · tracking%][ · lh]`, for every typography combination used three or more times.

## Rebuilding screens (Studio → Figma)

### One-time setup

```bash
cd frontend && npm run dev                 # the export route and the player need the dev server
cd frontend/scripts/figma/tools && npm install && npx playwright install chromium
```

You also need:

- **Fonts in the Figma team:** Aktura and Avestrava ("Avestrava Regular Personal Use Only") are uploaded there, so they set as live text. Without them, `OUTLINE_FONTS=1 node build.js …` falls back to vector outlines, read from `~/Library/Fonts`.
- **Textures:** they're image fills referenced by hash in `TEX` in `build.js` and in `tex-extra.json`. The hashes belong to *this* file (the "Paper textures" frame). For a new file, upload the PNGs that `spec.js` writes to `spec/tex-*.png` with `upload_assets` and update the hashes.

### Per screen

1. **Export the spec.** Run `node spec.js <id,id,…> ../spec/x.json`.
   - Add `adapt=W,H,viewport` to lay screens out for a device, as the player does.
   - Screen ids come from `frontend/designs/cutout-studio.json`.
   - **Systems outside the document** (Herbarium and Bindery from `designs/archive.json`, Commonplace from code): pass `outside` as the fourth argument, e.g. `node spec.js gw-hook-her,cp-cover ../spec/x.json outside`. Commonplace ids are `cp-` + the screen name slugged (`cp-cover`, `cp-books-read`, …), and their frames are named `<Page> · Commonplace`. `shoot.js` always adds `&outside`, so the player's still view finds them too. Both go through `components/cutout/outside.ts`.
2. **Shoot the Studio.** Run `node shoot.js <id>[:w:h] …`. This writes `shots/studio-<id>.png`, the reference for every comparison.
3. **Build the tree.** Run `node build.js ../spec/x.json <id> ../out`. It writes:
   - `<id>-tree.json`: nodes, fills and effects.
   - `svg/*.svg`: one per vector.
   - `<id>-flags.json`: anything that couldn't be exact. Read it.
4. **Get upload URLs.** Call `upload_assets` with count = number of SVGs + number of calls. `batch.sh` prints the number it needs.
5. **Upload and emit.** Run `./go.sh <id> <x> <y> <uuid…>`. It uploads the SVGs, emits the `use_figma` calls (`<id>-call*.js`, split at ~40 KB) and uploads each call as a loader SVG. It prints `LOADER <file> <nodeId>`.
   - For many screens: `./batch.sh <uuidfile> id:x:y …`, or `./gwq.sh` over a queue file.
   - `upload_assets` hands out at most 60 URLs per call, so a screen with more SVGs than that never fits a batch. Use `./big.sh <uuidfile> id:x:y …` for those: it uploads a screen's SVGs across as many batches as it takes (its map persists between runs) and emits the loaders once all are in.
   - `run-loader.js` can run several loaders in one `use_figma` call: loop over the ids and `await` each in order. Four or five small screens per call is fine.
6. **Run the loaders.** Paste [`run-loader.js`](../frontend/scripts/figma/tools/run-loader.js) into `use_figma` with each loader's node id, in order (call0 creates the screen frame).
7. **Apply the design system.**
   - Run `node gen-system.js ../spec/*.json` (this writes `sys/system.json`), then `node sys-call.js ../sys/apply.js <screenFrameId…>`.
   - Upload the result with `./loader.sh ../sys/apply.js <uuid>`, then run it with `run-loader.js`.
   - This pass converts the build's raw effects into Lift, Edge, Press and Frost styles, moves translucent opacity onto the fills, and binds every paper and ink colour.
   - Pass `--nostyle=<id>` for frames drawn at another scale, like the Story phone (it's 390 wide, a 1080 slide scaled down). They keep their raw effects and only get colours bound.
8. **Compare, fix, compare again.**
   - Call `get_screenshot` (maxDimension 960) on each screen frame, then `./fetch.sh <screenId>=<assetUuid> …`.
   - `python3 mont.py ../shots/cmp.png <id…>` puts Studio and Figma side by side. `python3 sbs.py studio.png figma.png out.png x0,y0,x1,y1` crops a detail; crop values are fractions.
   - Fix in the generator, not by hand, where you can.

### Shape library

1. `node tools/shapes.js` reads the basic shapes from `components/cutout/shapes.ts` (transpiled with TypeScript) and the rest from `public/cutout/library.json`. It writes about 23 loaders to `out/shapes/`.
2. Get that many upload URLs, then upload each loader with `tools/loader.sh out/shapes/shapes-<n>.js <uuid>`.
3. Run the loaders in order, several per `use_figma` call, with `run-loader.js`. Each one creates the section if needed, appends its shapes to their category grids, and restacks the categories.
4. To rebuild, delete the section first; the loaders only add.

### Things that cost time to learn

- **`use_figma` code is capped at 50 KB.** Anything larger goes through `loader.sh`: base64 inside an SVG `<text>`, uploaded, then decoded and run by `run-loader.js`. Loaders delete themselves.
- **The upload endpoint turns away loader SVGs much over 200 KB** (226 KB went through, 470 KB didn't). `shapes.js` deflates its data and inflates it in Figma with fflate's UMD build, so a loader holds about 85 KB of compressed paths. Now and then an upload URL answers 404 and is spent anyway; ask for a fresh one.
- **Binding a colour variable to a fill resets that fill's opacity to the variable's alpha (1).** Set the fills twice: bind, then put the opacities back. `sys-rt.js` does this.
  - If opacities ever get lost, run `gen-repair-all.js`, then `repair-rt.js`. It restores every solid opacity from the build trees.
- **Effect styles can bind `radius` to a number variable.** That's how `shadow/blur` drives every hard shadow. Don't bind effect *colours*: a colour variable replaces the alpha too.
- **A frame with no fill can't carry a background blur.** That's why Frost sits on `Paper`, not on the sheet frame.
- **Fonts:** Figma's Newsreader is static (no optical-size axis), and Bricolage has no italic in Figma, so italic Bricolage sets upright.
- **A text run lifted off the baseline** (a span `rise`, like the "2026" on Home) is its own text layer, placed where the browser put it.
- **Figma keeps the current page per call.** Every script looks up the section by name or id; no script switches pages.
- **Story view:** `domx.js` walks the player chrome, `gen-story.js` turns it into a tree, and `story-rt.js` builds it. The phone slide is a 1080 build rescaled to 390. Patch it with a rescale, as `out2/text-story.js` did.

## Bringing Figma designs back into code (Figma → Studio)

Figma is the sketchbook; the Studio's renderer stays the source of truth for paper physics. When designs come back:

1. **Read the variables, not the hex.** `paper/*` and `ink/*` names map to hexes in `palette.js`.
   - New paper colours from Frame 8 (the 700, 400 and 200 steps) aren't in the Studio's `SWATCHES` yet. Add them there if the designs use them.
2. **Map styles back to Studio parameters, not to CSS shadows.**
   - **Lift/t:** set `sheet.thickness` (or `lift`) so `thickness × lift ≈ t/100`.
   - **Edge:** that's thickness again. `· cut` means there are cut marks.
   - **Press/dent:** set the deboss mark's `depth` from `dent ≈ depth × 4.6 × (0.75 + thickness × 0.6)`. `· inked` means `inkOpacity > 0`.
   - **Frost:** set `opacity` and `blur` (blur = background blur ÷ 108).
   - Let `SheetView` render relief and texture with its own lighting filters and textures. **Don't port Figma's inner and outer shadow stacks or its texture tiles into code.** They approximate the Studio's relief and grain:
     - Figma's tiles aren't phase-aligned between paper and marks.
     - Linen contrast differs a little.
     - Cut walls are crisper in Figma.
3. **Hard shadows are a design decision made in Figma.** The designer wants sheet shadows hard-edged, at about a 1.75 blur. The Studio's `sheetShadows` still blurs by `2 × near × 1.6 × softness` and `2 × far × 1.6 × softness`. When the designs come back, make the Studio's drop shadows hard to match:
   - Use a fixed small blur (the `shadow/blur` value), or set `softness` low by default.
   - Check the cut-wall shadow (`lipEffects`) too.
4. **Translucent stock:** the Figma convention (opacity on fills; shadow and frost on the paper; ink kept denser than the paper) is the intended look. The Studio applies CSS `opacity` to the whole sheet, so its ink fades with the vellum. Decide with the designer whether the Studio should follow; if so, fade the paper fill rather than the sheet element.
5. **Text:** text styles map to mark `font`, `weight`, `italic`, `size`, `tracking` (percent ÷ 100) and `leading`.
   - Aktura and Avestrava are live text now, so their size and tracking read straight off the layer.
   - Newsreader's optical sizing and Bricolage italics exist only in the Studio. Keep the Studio's.
6. **Layer names are Studio names.** Sheet frames are sheets; children are marks, in Studio order. `Paper`, `Outline`, `Paper · sheer` and `· solid` / `· sheer n` are Figma-only construction layers; don't import them as marks.
