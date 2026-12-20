'use client';

import { newProject, type HomeSlot, type Project, type SlotState } from './model';

/**
 * The home page as a Diorama book: a book like any other (screens, layers,
 * cut pieces, the camera, Present), so every tool in the studio works on it,
 * plus one thing no story has: the import slot, where the page puts the real
 * buttons that send the reader to Goodreads' export page and take the file
 * they bring back. It's kept in designs/diorama/p_home.json.
 */

export const HOME_ID = 'p_home';

export const SLOT_STATES: { id: SlotState; label: string; hint: string }[] = [
  { id: 'start', label: 'Start', hint: 'What a reader sees first' },
  { id: 'exporting', label: 'Steps', hint: 'After they open Goodreads: the steps, and choosing the file' },
  { id: 'drop', label: 'Drop', hint: 'While a file is dragged over the page' },
  { id: 'reading', label: 'Reading', hint: 'While their library is read and their year is made' },
];

/** The words the import flow uses on /make today */
export const newSlot = (): HomeSlot => ({
  x: 0.5,
  y: 0.74,
  w: 0.82,
  h: 0.24,
  rotation: 0,
  paper: '#f4ecdc',
  radius: 4,
  pad: 22,
  shadow: 0.6,
  align: 'center',
  ink: '#2b2620',
  font: 'display',
  size: 24,
  weight: 700,
  italic: false,
  bodyFont: 'serif',
  bodySize: 15,
  button: '#4a2230',
  buttonInk: '#f4ecdc',
  copy: {
    title: 'Start with your export',
    sub: 'It takes two clicks on Goodreads.',
    go: 'Open Goodreads',
    quiet: 'I have the file',
    steps: 'Click Export Library.\nWait for “Your export from [date]”, or refresh.\nClick it, then drop the file here.',
    choose: 'Choose the file',
    reopen: 'Reopen Goodreads',
    drop: 'Let go to start',
    reading: 'Reading your shelves…',
    readingSub: 'This can take a few seconds.',
  },
});

/** Where the reader is in getting their library in: the export steps, or the profile link. */
export type GuideStep = 'start' | 'exporting' | 'profile';

/** What the home page is doing: idle, reading shelves, or looking up books. */
export type StartPhase =
  | { name: 'idle'; error?: string }
  | { name: 'fetching'; count: number }
  | { name: 'building'; shelved: number; total: number; current?: string };

/** Goodreads' export page */
export const EXPORT_URL = 'https://www.goodreads.com/review/import';

/**
 * On a phone, Goodreads' export only works on its website, and its app claims every
 * www.goodreads.com link (its apple-app-site-association and assetlinks.json), so a tapped link
 * can strand someone in an app with no export. A link pasted into the address bar always loads in
 * the browser, so a phone gets the link to copy (PASTE_LINK, under the first step), not a button.
 * The export is offered in a viewer, so it has to be saved to Files before the picker can find it,
 * or the picker offers an older export with the same name.
 */
export const TOUCH_COPY: Partial<HomeSlot['copy']> = {
  steps:
    'Copy this link and paste it into **your browser** (not the Goodreads app!)\nSign in if asked, then tap Export Library.\nTap “Your export from [date]” when it appears, save it to Files, and select it here.',
};

/** The export page's link, to copy on a phone */
export const PASTE_LINK = {
  url: EXPORT_URL,
  label: 'goodreads.com/review/import',
};

/** Fills in anything an older slot is missing */
export const slotOf = (p: Pick<Project, 'home'>): HomeSlot => {
  const d = newSlot();
  const s = p.home?.slot;
  return s ? { ...d, ...s, copy: { ...d.copy, ...s.copy } } : d;
};

/**
 * A new home page book: the story book's plates and cut pieces come along,
 * so whatever was cut for the story can stand on the home page too.
 */
export function newHomeBook(story?: Project | null): Project {
  const p = newProject('Home page');
  return {
    ...p,
    id: HOME_ID,
    ...(story ? { frame: { ...story.frame }, focal: story.focal, background: story.background, haze: story.haze, assets: structuredClone(story.assets), cutouts: structuredClone(story.cutouts) } : {}),
    screens: p.screens.map((s) => ({ ...s, name: 'Home' })),
    home: { slot: newSlot() },
  };
}

/** The screen the slot shows from: its own, or the last */
export function slotFromIndex(p: Pick<Project, 'home' | 'screens'>) {
  const from = p.home?.slot.from;
  const i = from ? p.screens.findIndex((s) => s.id === from) : -1;
  return i >= 0 ? i : p.screens.length - 1;
}

/** Whether the slot shows at time t: once the camera has arrived at the screen it shows from */
export function slotShowsAt(p: Pick<Project, 'home' | 'screens'>, t: number) {
  const s = p.screens[slotFromIndex(p)];
  return !s || t >= s.t - 1e-3;
}
