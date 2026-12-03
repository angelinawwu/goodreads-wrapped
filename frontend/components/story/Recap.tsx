'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@vercel/analytics';
import Shelf from '@/components/Shelf';
import { useImageExport } from '@/hooks/useImageExport';
import { clearStats } from '@/lib/wrapped/store';
import type { WrappedStats } from '@/lib/wrapped/types';
import { BookTitle, Rise } from './parts';

export default function Recap({ stats }: { stats: WrappedStats }) {
  const router = useRouter();
  const exportImage = useImageExport();
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const favorite = stats.topBooks[0];
  const facts = [
    stats.ratedCount > 0 && { label: 'Average rating', value: `${stats.averageRating.toFixed(1)} stars` },
    stats.genres[0] && { label: 'Top genre', value: stats.genres[0].name },
    { label: stats.topAuthor ? 'Most-read author' : 'Authors', value: stats.topAuthor?.name ?? `${stats.authorCount} different` },
    favorite && { label: 'Favorite', value: <BookTitle book={favorite} /> },
  ].filter(Boolean) as { label: string; value: React.ReactNode }[];

  const save = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const card = event.currentTarget.closest<HTMLElement>('[data-recap]');
    if (!card) return;
    setSaving('saving');
    track('Download Recap');
    try {
      await exportImage(card, `goodreads-wrapped-${stats.year}.png`);
      setSaving('saved');
      setTimeout(() => setSaving((s) => (s === 'saved' ? 'idle' : s)), 2000);
    } catch (error) {
      console.error('Export failed:', error);
      setSaving('failed');
    }
  };

  return (
    <div data-recap className="absolute inset-0 flex flex-col bg-[var(--bg)] px-[7cqw] pt-[15cqw] pb-[7cqw]">
      <Rise i={0} className="t-small font-bold">
        Goodreads Wrapped {stats.year}
      </Rise>
      <Rise i={1} className="mt-[4cqw] flex items-baseline gap-[3cqw]">
        <span className="t-display-sm misregister">{stats.books.length}</span>
        <span className="t-headline">{stats.books.length === 1 ? 'book' : 'books'}</span>
      </Rise>
      {stats.pages > 0 && (
        <Rise i={2} as="p" className="t-body mt-[2cqw]">
          {stats.pages.toLocaleString('en-US')} pages, {stats.authorCount} authors, {stats.genreCount} genres.
        </Rise>
      )}

      <Shelf books={stats.books} dropWithin={900} dropDelay={400} className="mt-[8cqw] h-[30%]" />

      <dl className="mt-[7cqw] grid grid-cols-2 gap-x-[5cqw] gap-y-[5cqw]">
        {facts.map((fact, i) => (
          <Rise key={fact.label} i={3 + i * 0.5} delay={500}>
            <dt className="t-small opacity-70">{fact.label}</dt>
            <dd className="t-body mt-[0.8cqw] font-semibold leading-tight">{fact.value}</dd>
          </Rise>
        ))}
      </dl>

      {/* Takes the buttons' place in the saved image, so it says where it came from */}
      <p data-export-only className="t-small mt-auto font-semibold">
        Make yours at {window.location.host}
      </p>

      <div data-no-export className="mt-auto flex gap-[3cqw] pt-[5cqw]">
        <button
          type="button"
          onClick={save}
          disabled={saving === 'saving'}
          className="press t-small flex-1 rounded-full bg-ink px-[4cqw] py-[3.4cqw] font-semibold text-paper disabled:opacity-60"
        >
          <span key={saving} className="inline-block animate-[fade_180ms_ease]">
            {{ idle: 'Save image', saving: 'Saving image…', saved: 'Saved', failed: 'Try saving again' }[saving]}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            track('Start again');
            clearStats();
            router.push('/make');
          }}
          className="press t-small rounded-full px-[5cqw] py-[3.4cqw] font-semibold shadow-[inset_0_0_0_0.5cqw_currentColor]"
        >
          Start over
        </button>
      </div>
    </div>
  );
}
