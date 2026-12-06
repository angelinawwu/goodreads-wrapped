'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { MotionConfig } from 'framer-motion';
import { track } from '@vercel/analytics';
import Shelf from '@/components/Shelf';
import About from '@/components/About';
import { ExportFormatError, parseLibrary, readingYears } from '@/lib/wrapped/csv';
import { buildWrapped } from '@/lib/wrapped/process';
import { ProfileError, fetchLibrary, parseProfileInput, resolveUserId } from '@/lib/wrapped/piratereads';
import { SAMPLE_BOOKS } from '@/lib/wrapped/sample';
import { saveStats } from '@/lib/wrapped/store';
import type { LibraryBook, WrappedBook } from '@/lib/wrapped/types';

const EXPORT_URL = 'https://www.goodreads.com/review/import';
const PROFILE_URL = 'https://www.goodreads.com/user/show';
const THIS_YEAR = new Date().getFullYear();

type Phase =
  | { name: 'idle'; error?: string }
  | { name: 'fetching'; count: number }
  | { name: 'pick'; library: LibraryBook[]; years: { year: number; count: number }[] }
  | { name: 'building'; year: number; books: WrappedBook[]; shown: Set<string>; current?: string };

export default function Home() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [dragging, setDragging] = useState(false);
  const [profile, setProfile] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const build = useCallback(
    async (library: LibraryBook[], year: number) => {
      const books = library
        .filter((b) => b.shelf === 'read' && b.dateRead?.startsWith(String(year)))
        .sort((a, b) => a.dateRead!.localeCompare(b.dateRead!))
        .map((b) => ({ ...b, genres: [] as string[] }));
      setPhase({ name: 'building', year, books, shown: new Set() });
      track('Built Wrapped', { year, books: books.length });

      const started = performance.now();
      const stats = await buildWrapped(library, year, (book) => {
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
      });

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
    (library: LibraryBook[], emptyError: string) => {
      const years = readingYears(library);
      if (years.length === 0) {
        setPhase({ name: 'idle', error: emptyError });
        return;
      }
      if (years.length === 1) {
        build(library, years[0].year);
        return;
      }
      setPhase({ name: 'pick', library, years });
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
            : "None of your read books have a date on them yet. Rate or review what you've finished on Goodreads, then try again."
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
          'None of your books have a "date read" yet. Add read dates on Goodreads, export again, and try once more.'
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

  const building = phase.name === 'building';

  return (
    <main
      className="relative min-h-dvh overflow-x-clip"
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <MotionConfig reducedMotion="user">
        <About />
      </MotionConfig>

      <div className="mx-auto grid max-w-[1120px] gap-x-16 gap-y-12 px-4 pt-20 pb-16 sm:px-8 md:grid-cols-[1.1fr_1fr] md:pt-28">
        {/* Left: the wordmark sits on a shelf of books */}
        <section className="flex flex-col">
          <h1 className="home-wordmark">
            Goodreads
            <br />
            Wrapped 2026
          </h1>
          <p className="mt-6 max-w-[34ch] text-[1.1875rem] leading-snug md:text-[1.3125rem]">
            Your year in books, made from your Goodreads shelves.
          </p>

          <div className="mt-10 md:mt-auto md:pt-14">
            {building ? (
              <Shelf
                key="yours"
                books={phase.books}
                shown={phase.shown}
                dropWithin={0}
                className="h-[clamp(150px,26vw,230px)]"
              />
            ) : (
              <Shelf key="sample" books={SAMPLE_BOOKS} dropWithin={1100} dropDelay={250} rows={1} className="h-[clamp(150px,26vw,230px)]" />
            )}
            <p className="mt-3 min-h-[1.5em] text-sm" aria-live="polite">
              {building &&
                (phase.shown.size < phase.books.length ? (
                  <>
                    Shelving {phase.shown.size + 1} of {phase.books.length}
                    {phase.current && (
                      <>
                        : <span className="book-title">{phase.current}</span>
                      </>
                    )}
                  </>
                ) : (
                  <>All {phase.books.length} books shelved. Opening your year…</>
                ))}
            </p>
          </div>
        </section>

        {/* Right: find the profile, then paste it in. The export stays as a fallback */}
        <section className="flex flex-col md:pt-3">
          <h2 className="text-[1.3125rem] font-bold tracking-[-0.01em]">Find your profile</h2>
          <ol className="home-steps mt-5">
            <li>
              Open{' '}
              <a href={PROFILE_URL} target="_blank" rel="noopener noreferrer" className="underline decoration-2 underline-offset-[3px]">
                your profile
              </a>{' '}
              on Goodreads and copy the link, or just use your username.
            </li>
            <li>Make sure your profile is public, so your shelves can be read.</li>
          </ol>

          <div className="dropzone mt-8" data-dragging={dragging || undefined} data-phase={phase.name}>
            {/* Each phase's content rises in, so the swap reads as a step forward rather than a jump */}
            <div key={phase.name} className="rise w-full" style={{ '--delay': '0ms' } as React.CSSProperties}>
              {phase.name === 'pick' ? (
                <YearPicker years={phase.years} onPick={(year) => build(phase.library, year)} />
              ) : building ? (
                <p className="text-[1.3125rem] font-bold leading-tight">
                  Looking up covers and genres for your {phase.year} books.
                </p>
              ) : phase.name === 'fetching' ? (
                <p className="text-[1.3125rem] font-bold leading-tight" aria-live="polite">
                  Reading your shelves…
                  <span className="mt-2 block text-[0.9375rem] font-normal">
                    {phase.count > 0 ? `${phase.count} books so far` : 'This can take a few seconds.'}
                  </span>
                </p>
              ) : dragging ? (
                <p className="text-[1.75rem] font-extrabold leading-[1.05] tracking-[-0.03em]">Let go to start</p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    readProfile(profile);
                  }}
                >
                  <label htmlFor="profile" className="block text-[1.75rem] font-extrabold leading-[1.05] tracking-[-0.03em]">
                    Your Goodreads profile
                  </label>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <input
                      id="profile"
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="goodreads.com/user/show/… or username"
                      value={profile}
                      onChange={(e) => setProfile(e.target.value)}
                      className="profile-input min-w-0 flex-1"
                    />
                    <button type="submit" className="dropzone-button press" disabled={!profile.trim()}>
                      Make my Wrapped
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          {phase.name === 'idle' && phase.error && (
            <p role="alert" className="mt-4 rounded-md bg-orange px-4 py-3 text-[0.9375rem] leading-snug">
              {phase.error}
            </p>
          )}

          <p className="mt-6 max-w-[46ch] text-[0.9375rem] leading-relaxed">
            Your public shelves are read through{' '}
            <a href="https://www.piratereads.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">
              PirateReads
            </a>
            . To find covers and genres, only titles, authors and ISBNs are sent to{' '}
            <a href="https://openlibrary.org" target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">
              Open Library
            </a>
            .
          </p>
          <p className="mt-3 max-w-[46ch] text-[0.9375rem] leading-relaxed">
            Private profile, or want exact read dates? Drop your{' '}
            <a href={EXPORT_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">
              library export
            </a>{' '}
            anywhere on this page, or{' '}
            <button
              type="button"
              className="underline underline-offset-[3px]"
              onClick={() => inputRef.current?.click()}
              disabled={building || phase.name === 'fetching'}
            >
              choose the .csv
            </button>
            .
          </p>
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
        </section>
      </div>
    </main>
  );
}

function YearPicker({ years, onPick }: { years: { year: number; count: number }[]; onPick: (year: number) => void }) {
  return (
    <div>
      <p className="text-[1.3125rem] font-bold leading-tight">Which year?</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {years.slice(0, 6).map(({ year, count }) => (
          <button
            key={year}
            type="button"
            onClick={() => onPick(year)}
            className="year-chip press"
            data-current={year === THIS_YEAR || undefined}
          >
            <span className="text-[1.5rem] font-extrabold leading-none tracking-[-0.03em]">{year}</span>
            <span className="text-[0.8125rem]">
              {count} {count === 1 ? 'book' : 'books'}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
