'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { track } from '@vercel/analytics';
import type { GuideStep, StartPhase } from '@/components/wrapped26/Start26';
import h from '@/components/diorama/home.module.css';

// Diorama Studio homepage renders with WebGL and client fonts
const HomeBook = dynamic(() => import('@/components/diorama/HomeBook'), {
  ssr: false,
  loading: () => <div className="min-h-dvh bg-[#1b1915]" />,
});
import { ExportFormatError, parseLibrary } from '@/lib/wrapped/csv';
import { booksOfYear, buildWrapped, type OtherShelves } from '@/lib/wrapped/process';
import { ProfileError, countShelf, currentlyReading, fetchLibrary, parseProfileInput, resolveUserId } from '@/lib/wrapped/piratereads';
import { loadStats, saveStats } from '@/lib/wrapped/store';
import type { LibraryBook, WrappedBook } from '@/lib/wrapped/types';

const EXPORT_URL = 'https://www.goodreads.com/review/import';
/** This is Goodreads Wrapped 2026: every story is that year's, whatever else the library holds. */
const YEAR = 2026;

/** Chromium's file picker, which can open in Downloads, where the export lands. */
type OpenFilePicker = (options: {
  startIn?: 'downloads';
  types?: { description: string; accept: Record<string, string[]> }[];
}) => Promise<{ getFile: () => Promise<File> }[]>;

const subscribe = () => () => {};

/** Goodreads beside this page rather than over it, so the steps stay in view. Phones just get a tab. */
function openGoodreads() {
  // A tapped link to goodreads.com opens the Goodreads app, which can't export. Phones go through
  // our own hand-off page instead, which moves on to Goodreads without a tap (see to-goodreads/route.ts)
  if (matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    window.open('/to-goodreads', '_blank', 'noopener');
    return;
  }
  const w = 640;
  const h = Math.min(860, screen.availHeight);
  const left = Math.max(0, screen.availWidth - w);
  // noopener: Goodreads gets no handle on this page. It also means we can't watch the popup, so
  // coming back is noticed by focus instead
  window.open(EXPORT_URL, 'goodreads-export', `noopener,popup,width=${w},height=${h},left=${left},top=0`);
}

type Phase =
  | { name: 'idle'; error?: string }
  | { name: 'fetching'; count: number }
  | { name: 'building'; year: number; books: WrappedBook[]; shown: Set<string>; current?: string };

export default function Home() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [dragging, setDragging] = useState(false);
  const [profile, setProfile] = useState('');
  const [step, setStep] = useState<GuideStep>('start');
  const [back, setBack] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  // Read in the browser only: the server has no storage, and no idea what it's running on
  const hasLast = useSyncExternalStore(subscribe, () => !!loadStats(), () => false);
  const phone = useSyncExternalStore(subscribe, () => matchMedia('(pointer: coarse)').matches, () => false);
  const openedAt = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const helpRef = useRef<HTMLDivElement>(null);

  const build = useCallback(
    async (library: LibraryBook[], year: number, shelves?: OtherShelves) => {
      const books = booksOfYear(library, year)
        .sort((a, b) => a.dateRead!.localeCompare(b.dateRead!))
        .map((b) => ({ ...b, genres: [] as string[] }));
      setPhase({ name: 'building', year, books, shown: new Set() });
      track('Built Wrapped', { year, books: books.length });

      const started = performance.now();
      const stats = await buildWrapped(
        library,
        year,
        (book) => {
        setPhase((p) =>
          p.name === 'building'
            ? {
                ...p,
                books: p.books.map((b) => (b.id === book.id ? book : b)),
                shown: new Set(p.shown).add(book.id),
                current: book.shortTitle,
              }
            : p
        );
        },
        shelves
      );

      // Even when every lookup is cached, let the last spines land before moving on
      const minimum = Math.min(2200, 900 + books.length * 40);
      const elapsed = performance.now() - started;
      if (elapsed < minimum) await new Promise((r) => setTimeout(r, minimum - elapsed));

      saveStats(stats);
      router.push('/wrapped');
    },
    [router]
  );

  // Every library gets a story, even one with nothing finished this year: the story has fallbacks for it
  const start = useCallback((library: LibraryBook[], shelves?: OtherShelves) => build(library, YEAR, shelves), [build]);

  const readProfile = useCallback(
    async (raw: string) => {
      const input = parseProfileInput(raw);
      if (!input) {
        setPhase({ name: 'idle', error: 'Paste your Goodreads profile link, or type your username.' });
        return;
      }
      setPhase({ name: 'fetching', count: 0 });
      try {
        const userId = await resolveUserId(input);
        const library = await fetchLibrary(
          userId,
          (count) => setPhase((p) => (p.name === 'fetching' ? { name: 'fetching', count } : p)),
          YEAR
        );
        track('Fetched profile', { books: library.length });
        // The other shelves are counted while covers are looked up; their slides wait for them
        start(library, {
          source: 'profile',
          toRead: countShelf(userId, 'want-to-read'),
          dnf: countShelf(userId, 'dnf'),
          currentlyReading: currentlyReading(userId),
        });
      } catch (error) {
        setPhase({
          name: 'idle',
          error: error instanceof ProfileError ? error.message : 'Something went wrong fetching your shelves. Try again in a moment.',
        });
      }
    },
    [start]
  );

  const readFile = useCallback(
    async (file: File) => {
      try {
        start(parseLibrary(await file.text()));
      } catch (error) {
        // A file's error belongs with the export steps, not under the profile field
        setStep((s) => (s === 'profile' ? 'start' : s));
        setPhase({
          name: 'idle',
          error:
            error instanceof ExportFormatError
              ? error.message
              : "That file couldn't be read. Make sure it's the .csv from Goodreads, not a renamed or edited copy.",
        });
      }
    },
    [start]
  );

  // A new step starts clean: an old error would hide its instructions
  const goTo = (next: GuideStep) => {
    setStep(next);
    setPhase((p) => (p.name === 'idle' && p.error ? { name: 'idle' } : p));
  };

  const onOpenGoodreads = () => {
    openGoodreads();
    openedAt.current = Date.now();
    setBack(false);
    goTo('exporting');
    track('Opened Goodreads export');
  };

  const chooseFile = async () => {
    const picker = (window as Window & { showOpenFilePicker?: OpenFilePicker }).showOpenFilePicker;
    if (!picker) {
      inputRef.current?.click();
      return;
    }
    try {
      const [handle] = await picker({
        startIn: 'downloads',
        types: [{ description: 'Goodreads library export', accept: { 'text/csv': ['.csv'] } }],
      });
      readFile(await handle.getFile());
    } catch (error) {
      // Closing the picker is a no; anything else, fall back to the plain one
      if (!(error instanceof DOMException && error.name === 'AbortError')) inputRef.current?.click();
    }
  };

  useEffect(() => {
    if (!helpOpen) return;
    const onPointer = (e: PointerEvent) => {
      if (!helpRef.current?.contains(e.target as Node)) setHelpOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHelpOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [helpOpen]);

  // Back from Goodreads (a popup closed or a tab switched back): the file is next
  useEffect(() => {
    if (step !== 'exporting') return;
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - openedAt.current > 1500) setBack(true);
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [step]);

  // The whole page is a drop target, so nobody has to aim
  const onDragEnter = (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current++;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && phase.name !== 'building' && phase.name !== 'fetching') readFile(file);
  };

  useEffect(() => {
    router.prefetch('/wrapped');
  }, [router]);

  const busy = phase.name === 'building' || phase.name === 'fetching';
  const shown: StartPhase =
    phase.name === 'building' ? { name: 'building', shelved: phase.shown.size, total: phase.books.length, current: phase.current } : phase;

  return (
    <div onDragEnter={onDragEnter} onDragOver={(e) => e.preventDefault()} onDragLeave={onDragLeave} onDrop={onDrop}>
      <HomeBook
        phase={shown}
        profile={profile}
        onProfile={setProfile}
        onSubmit={() => readProfile(profile)}
        onChooseFile={chooseFile}
        dragging={dragging}
        step={step}
        onStep={goTo}
        onOpenGoodreads={onOpenGoodreads}
        back={back}
        touch={phone}
        fine={
          <div ref={helpRef} className={h.fineInner}>
            {phone && (
              <p className={h.finePhone}>On a phone? Use your browser, not the Goodreads app: the app can’t export.</p>
            )}
            <AnimatePresence>
              {helpOpen && (
                <div className={h.helpPopoverPos}>
                  <motion.div
                    role="dialog"
                    aria-label="How this works"
                    className={h.helpPopover}
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.96) translateY(6px)' }}
                    animate={reduceMotion ? { opacity: 1 } : { opacity: 1, transform: 'scale(1) translateY(0px)' }}
                    exit={
                      reduceMotion
                        ? { opacity: 0, transition: { duration: 0.12 } }
                        : { opacity: 0, transform: 'scale(0.98) translateY(3px)', transition: { duration: 0.12 } }
                    }
                    transition={{ duration: 0.18, ease: [0.19, 1, 0.22, 1] }}
                  >
                    <p>
                      <strong>How it works:</strong> Export your Goodreads library as a <code>.csv</code> file, then
                      select or drop it here. On a phone, use your browser—the Goodreads app can’t export.
                    </p>
                    <p>
                      <strong>Privacy:</strong> Your export is parsed right in this browser tab. It’s only kept
                      temporarily while this tab stays open and is never uploaded or saved. Only book titles, authors,
                      and ISBNs are sent to{' '}
                      <a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer">
                        Open Library
                      </a>{' '}
                      to look up covers and genres.
                    </p>
                    <p>
                      Designed and created with love by{' '}
                      <a
                        href="https://angelinawwu.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => track('Clicked Portfolio Link')}
                      >
                        Angelina Wu
                      </a>
                      . Goodreads Wrapped is not affiliated with Goodreads.
                    </p>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>
            <div className={h.fineRow}>
              {hasLast && (
                <button type="button" className={h.lastBtn} onClick={() => router.push('/wrapped')} disabled={busy}>
                  Open your last one
                </button>
              )}
              <button
                type="button"
                className={h.helpBtn}
                onClick={() => setHelpOpen((o) => !o)}
                aria-expanded={helpOpen}
                aria-label="Help and privacy"
              >
                ?
              </button>
            </div>
          </div>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) readFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
