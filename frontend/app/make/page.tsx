'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@vercel/analytics';
import Start26, { type StartPhase } from '@/components/wrapped26/Start26';
import { ExportFormatError, parseLibrary } from '@/lib/wrapped/csv';
import { buildWrapped } from '@/lib/wrapped/process';
import { ProfileError, countToRead, fetchLibrary, parseProfileInput, resolveUserId } from '@/lib/wrapped/piratereads';
import { saveStats } from '@/lib/wrapped/store';
import type { LibraryBook, WrappedBook } from '@/lib/wrapped/types';

const EXPORT_URL = 'https://www.goodreads.com/review/import';
/** This is Goodreads Wrapped 2026: every story is that year's, whatever else the library holds. */
const YEAR = 2026;

type Phase =
  | { name: 'idle'; error?: string }
  | { name: 'fetching'; count: number }
  | { name: 'building'; year: number; books: WrappedBook[]; shown: Set<string>; current?: string };

export default function Home() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [dragging, setDragging] = useState(false);
  const [profile, setProfile] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const build = useCallback(
    async (library: LibraryBook[], year: number, toRead?: Promise<number | null>) => {
      const books = library
        .filter((b) => b.shelf === 'read' && b.dateRead?.startsWith(String(year)))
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
        toRead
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

  const start = useCallback(
    (library: LibraryBook[], emptyError: string, toRead?: Promise<number | null>) => {
      const finished = library.some((b) => b.shelf === 'read' && b.dateRead?.startsWith(String(YEAR)));
      if (!finished) {
        setPhase({ name: 'idle', error: emptyError });
        return;
      }
      build(library, YEAR, toRead);
    },
    [build]
  );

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
        const library = await fetchLibrary(userId, (count) =>
          setPhase((p) => (p.name === 'fetching' ? { name: 'fetching', count } : p))
        );
        track('Fetched profile', { books: library.length });
        start(
          library,
          library.length === 0
            ? "That profile's shelves came back empty. Make sure your profile is public, then try again."
            : `Nothing on your read shelf is dated ${YEAR} yet. Rate or review what you've finished this year on Goodreads, then try again.`,
          // Counted while covers are looked up; the pile slides wait for it
          countToRead(userId)
        );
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
        start(
          parseLibrary(await file.text()),
          `None of your books have a ${YEAR} "date read" yet. Add read dates on Goodreads, export again, and try once more.`
        );
      } catch (error) {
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
      <Start26
        phase={shown}
        profile={profile}
        onProfile={setProfile}
        onSubmit={() => readProfile(profile)}
        onChooseFile={() => inputRef.current?.click()}
        dragging={dragging}
        fine={
          <>
            <p>
              Shelves are read through{' '}
              <a href="https://www.piratereads.com" target="_blank" rel="noopener noreferrer">
                PirateReads
              </a>
              ; only titles, authors and ISBNs go to{' '}
              <a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer">
                Open Library
              </a>
              . Private profile? Drop your{' '}
              <a href={EXPORT_URL} target="_blank" rel="noopener noreferrer">
                library export
              </a>{' '}
              here, or{' '}
              <button type="button" onClick={() => inputRef.current?.click()} disabled={busy}>
                choose the .csv
              </button>
              .
            </p>
          </>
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
