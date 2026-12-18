#!/usr/bin/env node
/**
 * Keeps the app in step with what's saved in Cutout Studio.
 *
 *   node scripts/sync-designs.mjs           Mirror the Home screen out of designs/cutout-studio.json
 *                                           into designs/home.json, which the home page imports, and
 *                                           the 2026 take into designs/story-2026.json, which /wrapped plays.
 *   node scripts/sync-designs.mjs --commit  Also commit any changed design files, on their own,
 *                                           as "Save the latest Cutout Studio designs".
 *
 * Runs before `npm run dev` and `npm run build`, and from the git hooks in
 * .githooks (after every commit, and before every push), so whatever was last
 * saved in the Studio is what ships. Never fails the command it runs under:
 * if something is off it says so and steps aside.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeJson, storyJson } from '../lib/home-design.mjs';

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO = path.join(FRONTEND, 'designs', 'cutout-studio.json');
const HOME = path.join(FRONTEND, 'designs', 'home.json');
const STORY = path.join(FRONTEND, 'designs', 'story-2026.json');
const LIBRARY = path.join(FRONTEND, 'public', 'cutout', 'library.json');
const MESSAGE = 'Save the latest Cutout Studio designs';
// Set on the commit this script makes, so the post-commit hook doesn't run it again
const GUARD = 'CUTOUT_SYNC_RUNNING';

const log = (msg) => console.log(`[sync-designs] ${msg}`);

/** Writes the Studio's Home screen, and the shapes it cuts, to home.json (the same file /api/cutout writes). */
function mirrorHome() {
  let doc;
  try {
    doc = JSON.parse(readFileSync(STUDIO, 'utf8'));
  } catch (err) {
    log(`skipped: couldn't read ${path.relative(FRONTEND, STUDIO)} (${err.message})`);
    return;
  }
  const home = Array.isArray(doc?.screens) && doc.screens.find((s) => s?.id === 'home');
  if (!home) return;
  let library = [];
  try {
    library = JSON.parse(readFileSync(LIBRARY, 'utf8'));
  } catch (err) {
    log(`couldn't read the shape library, so Home's frames are left out (${err.message})`);
  }
  const text = homeJson(home, doc.customShapes ?? [], library);
  const current = existsSync(HOME) ? readFileSync(HOME, 'utf8') : '';
  if (text === current) return;
  writeFileSync(HOME, text);
  log('updated designs/home.json from the Studio');
}

/** Writes the Studio's 2026 take, and the shapes it cuts, to story-2026.json (the same file /api/cutout writes). */
function mirrorStory() {
  let doc;
  let library = [];
  try {
    doc = JSON.parse(readFileSync(STUDIO, 'utf8'));
    library = JSON.parse(readFileSync(LIBRARY, 'utf8'));
  } catch (err) {
    log(`story skipped: ${err.message}`);
    return;
  }
  const text = storyJson(doc, library);
  if (!text) return;
  const current = existsSync(STORY) ? readFileSync(STORY, 'utf8') : '';
  if (text === current) return;
  writeFileSync(STORY, text);
  log('updated designs/story-2026.json from the Studio');
}

/**
 * The environment for this script's git calls. Git hands hooks GIT_DIR (and,
 * mid-commit, GIT_INDEX_FILE and friends); left in place, git run from
 * frontend/ takes frontend/ for the top of the work tree, which in a linked
 * worktree commits the design files as root-level designs/*.json. Dropping
 * them lets git find the repository from `cwd`, as it does outside a hook.
 */
const GIT_ENV = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      ![
        'GIT_DIR',
        'GIT_WORK_TREE',
        'GIT_INDEX_FILE',
        'GIT_PREFIX',
        'GIT_COMMON_DIR',
        'GIT_OBJECT_DIRECTORY',
        'GIT_ALTERNATE_OBJECT_DIRECTORIES',
      ].includes(key),
  ),
);

/** Runs git from `cwd` (the repo root, once known), returning its output. */
const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Commits changed design files by themselves, leaving anything else staged untouched. */
function commitDesigns() {
  if (process.env[GUARD]) return;
  let root;
  try {
    root = git(FRONTEND, 'rev-parse', '--show-toplevel').trim();
  } catch {
    return; // Not a git checkout (a deploy, say)
  }
  // Mid-merge, rebase or cherry-pick: committing now would tangle with it
  for (const state of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
    if (existsSync(path.resolve(root, git(root, 'rev-parse', '--git-path', state).trim()))) return;
  }
  try {
    git(root, 'symbolic-ref', '-q', 'HEAD');
  } catch {
    return; // Detached HEAD
  }

  const files = [STUDIO, HOME, STORY].map((f) => path.relative(root, f));
  const changed = git(root, 'status', '--porcelain', '--', ...files)
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ code: line.slice(0, 2), file: line.slice(3) }));
  if (!changed.length) return;
  if (changed.some(({ code }) => code.includes('U') || code === 'AA' || code === 'DD')) {
    log('skipped: design files have unresolved conflicts');
    return;
  }
  const paths = changed.map(({ file }) => file);
  execFileSync('git', ['add', '--', ...paths], { cwd: root, env: GIT_ENV });
  execFileSync('git', ['commit', '--quiet', '-m', MESSAGE, '--only', '--', ...paths], {
    cwd: root,
    stdio: 'inherit',
    env: { ...GIT_ENV, [GUARD]: '1' },
  });
  log(`committed ${paths.join(', ')}`);
}

try {
  mirrorHome();
  mirrorStory();
  if (process.argv.includes('--commit')) commitDesigns();
} catch (err) {
  log(`skipped: ${err.message}`);
}
