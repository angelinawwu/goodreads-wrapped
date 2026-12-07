import { PAGES } from '@/components/commonplace/screens';
import { normalizeDoc, type Doc, type Screen } from './model';

/**
 * Screens of the systems that aren't in the Studio document: the retired
 * Bindery and Herbarium drafts (designs/archive.json) and the Commonplace
 * pages drawn in code. The dev-only Figma export and the still player take
 * `?outside` to see them too, so they can be rebuilt in Figma like the rest.
 *
 * Commonplace screens get a `cp-` id and the Studio's "Beat · System" name,
 * as the library files them.
 */
export async function outsideScreens(): Promise<Screen[]> {
  const archive: Screen[] = await fetch('/api/cutout/archive', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : { screens: [] }))
    .then((d) => d.screens ?? [])
    .catch(() => []);
  const commonplace = PAGES.map(({ screen }) => ({ ...screen, id: `cp-${screen.id}`, name: `${screen.name} · Commonplace` }));
  return [...archive, ...commonplace];
}

/** The document with the outside screens appended, normalized as one. */
export async function withOutside(doc: Doc): Promise<Doc> {
  return normalizeDoc({ ...doc, screens: [...doc.screens, ...(await outsideScreens())] });
}
