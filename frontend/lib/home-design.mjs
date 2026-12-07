/**
 * Builds designs/home.json, the home page's copy of the Studio's "Home" screen.
 * Shared by the Studio's save route and scripts/sync-designs.mjs so both write
 * the same file.
 *
 * Every shape Home cuts is carried along: imported SVGs (customShapes) and the
 * frames and ornaments it uses from public/cutout/library.json
 * (libraryShapes). The library is several MB, so the home page reads its few
 * shapes from here and never downloads the whole thing.
 */

/** Shape ids the screen draws, as sheet outlines or as marks. */
function shapeIds(home) {
  return new Set((home.sheets ?? []).flatMap((s) => [s.outline, ...(s.marks ?? []).map((m) => m.shape)]).filter(Boolean));
}

/**
 * @param {{ sheets?: unknown[] }} home The Home screen
 * @param {{ id: string }[]} customShapes The document's imported shapes
 * @param {{ id: string }[]} library The parsed library.json
 * @returns {string} The file's text
 */
export function homeJson(home, customShapes, library) {
  const ids = shapeIds(home);
  const custom = customShapes.filter((c) => ids.has(c.id));
  const lib = library.filter((s) => ids.has(s.id));
  const out = { ...home };
  if (custom.length) out.customShapes = custom;
  if (lib.length) out.libraryShapes = lib;
  return JSON.stringify(out, null, 2) + '\n';
}

/** The take of the story the Wrapped site plays. */
export const STORY_TAKE = '2026';

/**
 * Builds designs/story-2026.json: every screen of the Studio's 2026 take, in list order,
 * with the shapes they cut, the same way homeJson carries Home's.
 *
 * @param {{ screens?: { story?: { take?: string }, sheets?: unknown[] }[], customShapes?: { id: string }[] }} doc
 * @param {{ id: string }[]} library The parsed library.json
 * @returns {string | null} The file's text, or null when the Studio has no 2026 take
 */
export function storyJson(doc, library) {
  const screens = (doc.screens ?? []).filter((s) => s?.story?.take === STORY_TAKE);
  if (!screens.length) return null;
  const ids = new Set(screens.flatMap((s) => [...shapeIds(s)]));
  const out = { screens };
  const custom = (doc.customShapes ?? []).filter((c) => ids.has(c.id));
  const lib = library.filter((s) => ids.has(s.id));
  if (custom.length) out.customShapes = custom;
  if (lib.length) out.libraryShapes = lib;
  return JSON.stringify(out, null, 2) + '\n';
}
