'use client';

import { useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { Stage, type Step } from '@/components/cutout/Player';
import { fontVariables } from '@/components/cutout/fonts';
import type { Screen } from '@/components/cutout/model';
import { DOC, template, useFaces, useFrame } from './frame';
import story from './story26.module.css';
import styles from './start26.module.css';

/**
 * The start page (/make) as a page of the 2026 story: the Studio's `gw26-start` screen
 * (designs/story-2026.json) in the same frame, with the profile form laid over its
 * parchment slip in the table's own design px, so it turns and moves with the paper.
 * What the page is doing (idle, reading shelves, looking up books) arrives as `phase`;
 * the reading and building themselves stay in app/make/page.tsx.
 */

/** Where the reader is in getting their library in: the export steps, or the profile link. */
export type GuideStep = 'start' | 'exporting' | 'profile';

export type StartPhase =
  | { name: 'idle'; error?: string }
  | { name: 'fetching'; count: number }
  | { name: 'building'; shelved: number; total: number; current?: string };

type Props = {
  phase: StartPhase;
  profile: string;
  onProfile: (v: string) => void;
  onSubmit: () => void;
  onChooseFile: () => void;
  dragging: boolean;
  step: GuideStep;
  onStep: (step: GuideStep) => void;
  /** Opens Goodreads' export page beside this one. */
  onOpenGoodreads: () => void;
  /** They came back from Goodreads: the file is probably in Downloads now. */
  back: boolean;
  /** Links and the export fallback, under the paper. */
  fine: ReactNode;
};

/** Type on the slip never renders under this many CSS px, so phones don't zoom into the field. */
const MIN_INPUT_PX = 16;

export default function Start26(props: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const ready = useFaces(rootRef);
  return (
    <main ref={rootRef} className={`${story.root} ${fontVariables}`}>
      <h1 className="sr-only">Goodreads Wrapped 2026</h1>
      {ready && <Table {...props} />}
    </main>
  );
}

/** The slip's printed label, from the design. It named the profile form; the export leads now. */
const LABEL = { from: 'YOUR GOODREADS PROFILE', to: 'YOUR GOODREADS LIBRARY' };

function relabel(screen: Screen): Screen {
  return {
    ...screen,
    sheets: screen.sheets.map((sh) =>
      sh.id === 'g26-start-slip' ? { ...sh, marks: sh.marks?.map((m) => ('text' in m && m.text === LABEL.from ? { ...m, text: LABEL.to } : m)) } : sh
    ),
  };
}

function Table({ fine, ...props }: Props) {
  const frame = useFrame();
  // The paper lays itself down once: from an empty table of the same colour
  const step = useMemo<Step>(() => {
    const screen = relabel(template('gw26-start'));
    return { screen, from: { ...screen, id: 'gw26-blank', sheets: [] }, dir: 1, n: 1 };
  }, []);
  if (!frame) return null;
  const zoom = frame.w / 1080;

  return (
    <div className={story.area}>
      <div className={story.frame} data-fill={frame.fill} style={{ width: frame.w, height: frame.h }}>
        <Stage
          step={step}
          doc={DOC}
          w={frame.w}
          h={frame.h}
          viewport={frame.w}
          overlay={(screen) => <Slip screen={screen} zoom={zoom} {...props} />}
        />
        <div className={styles.fine}>{fine}</div>
      </div>
    </div>
  );
}

function Slip({
  screen,
  zoom,
  phase,
  profile,
  onProfile,
  onSubmit,
  onChooseFile,
  dragging,
  step,
  onStep,
  onOpenGoodreads,
  back,
}: Omit<Props, 'fine'> & { screen: Screen; zoom: number }) {
  const s = screen.sheets.find((x) => x.id === 'g26-start-slip');
  if (!s) return null;
  const box: CSSProperties = {
    left: s.x - s.w / 2,
    top: s.y - s.h / 2,
    width: s.w,
    height: s.h,
    transform: `rotate(${s.rotation}deg)`,
    // Design px, never smaller on screen than a phone needs to leave the field alone
    '--input': `${Math.max(46, MIN_INPUT_PX / zoom)}px`,
  } as CSSProperties;

  return (
    <div className={styles.slip} style={box}>
      {/* Each state rises in on the paper, so the swap reads as a step forward */}
      <div key={dragging ? 'drop' : phase.name === 'idle' ? step : phase.name} className={styles.state}>
        {dragging ? (
          <p className={styles.big}>Let go to start</p>
        ) : phase.name === 'fetching' ? (
          <div aria-live="polite">
            <p className={styles.big}>Reading your shelves…</p>
            <p className={styles.small}>{phase.count > 0 ? `${phase.count} books so far` : 'This can take a few seconds.'}</p>
          </div>
        ) : phase.name === 'building' ? (
          <div aria-live="polite">
            <p className={styles.big}>{phase.shelved < phase.total ? `Shelving ${phase.shelved + 1} of ${phase.total}` : 'Opening your year…'}</p>
            <p className={styles.small}>{phase.shelved < phase.total ? phase.current ?? 'Looking up covers and genres.' : `All ${phase.total} books shelved.`}</p>
          </div>
        ) : step === 'start' ? (
          <div>
            {/* An error says what to do next, so it takes the heading's place rather than crowding the buttons off the paper */}
            {phase.error ? (
              <p role="alert" className={styles.error}>
                {phase.error}
              </p>
            ) : (
              <>
                <p className={styles.big}>Start with your export</p>
                <p className={styles.small}>It takes two clicks on Goodreads.</p>
              </>
            )}
            <div className={styles.actions}>
              <button type="button" className={styles.go} onClick={onOpenGoodreads}>
                Open Goodreads
              </button>
              <button type="button" className={styles.quiet} onClick={onChooseFile}>
                I have the file
              </button>
            </div>
          </div>
        ) : step === 'exporting' ? (
          <div>
            {phase.error ? (
              <p role="alert" className={styles.error}>
                {phase.error}
              </p>
            ) : (
              <ol className={styles.steps}>
                <li>
                  Click <b>Export Library</b>.
                </li>
                <li>Wait for “Your export from [date]”, or refresh.</li>
                <li>Click it, then drop the file here.</li>
              </ol>
            )}
            <div className={styles.actions}>
              {/* Back from Goodreads: the file is the next thing, so its button nudges once */}
              <button key={back ? 'back' : 'away'} type="button" className={`${styles.go} ${back ? styles.nudge : ''}`} onClick={onChooseFile}>
                Choose the file
              </button>
              <button type="button" className={styles.quiet} onClick={onOpenGoodreads}>
                Reopen Goodreads
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <label htmlFor="profile" className="sr-only">
              Your Goodreads profile
            </label>
            <div className={styles.row}>
              <input
                id="profile"
                className={styles.input}
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Link or username"
                value={profile}
                onChange={(e) => onProfile(e.target.value)}
                aria-describedby={phase.error ? 'profile-error' : undefined}
              />
              <button type="submit" className={styles.go} disabled={!profile.trim()}>
                Make mine
              </button>
            </div>
            {phase.error ? (
              <p id="profile-error" role="alert" className={styles.error}>
                {phase.error}
              </p>
            ) : (
              <p className={styles.small}>
                Public profiles only, and often down.{' '}
                <button type="button" className={styles.link} onClick={() => onStep('start')}>
                  Use the export
                </button>
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
