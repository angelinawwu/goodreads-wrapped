# Project: Goodreads Wrapped

A Next.js (App Router, React 19) app in `frontend/` that turns a Goodreads library CSV export into a "Wrapped"-style story. Parsing happens client-side; there is no backend.

- Commands (run from repo root): `npm run dev`, `npm run build`, `npm run lint`. Run `npm run lint` (and `npm run build` for larger changes) before committing.
- The story backend (`frontend/lib/wrapped/story/`, see `docs/story-backend.md`) turns stats into branched copy and Diorama Studio tokens. After changing it, run `npm run story:check` (and `-- --write` to refresh the Studio's sample readers, then copy `samples.json` to the archive).
- Animation library in use: `framer-motion`. Follow the Animations Guidelines below.
- Data sources: the library export (CSV) is the only one that works. Goodreads RSS feeds are gone (404) and PirateReads is down; see the table in `docs/story-backend.md` before proposing another source.
- Never commit `goodreads_library_export*.csv` or any other personal reading data.
- Commit style here: plain imperative subjects, no conventional-commit prefixes (e.g. "Tighten motion after an animation audit").
- Default branch is `main`; open PRs against it.
- The deployed app is only `/`, `/wrapped`, `/w` (a shared story, packed in its link), `/make` (redirect) and `/api/goodreads-user`; `frontend/proxy.ts` 404s anything else in production. Don't add studios, experiments or dev-only tools here.
- Studios and dev tools (Diorama Studio, Cutout Studio, Fold Studio, `/capture`, `/devices`, `/og`, `/figma-spec`, the Figma tooling) live in `../goodreads-wrapped-archive`, a local playground on port 3100 (`archive` in `.claude/launch.json`). Scene changes come from there via its `npm run publish:diorama`. The Diorama renderer (`frontend/components/diorama/`) exists in both repos; port renderer changes by hand.

# IMPORTANT
After every response is completed, run `open "raycast://extensions/raycast/raycast/confetti"`. This provides a clear signal that the work is done. Only run this command once per response.


# Git Workflow

## Commit as you go
- Commit each logical change as soon as it works. Don't let unrelated edits pile up into one big commit at the end.
- One concern per commit: a feature, a fix, a refactor, a dependency bump. If you have to write "and" in the subject, it's probably two commits.
- Before committing, run the project's lint/typecheck/build (whichever is fast and exists) and only commit if it passes. If something is knowingly broken, say so in the commit body.
- Stage files explicitly (`git add <paths>`), never `git add -A` / `git add .` blindly. Check `git status` first so stray files, secrets, `.env`, personal data exports, and build output don't get committed.
- Never commit changes you didn't make (pre-existing uncommitted work in the tree) unless the user says to. Leave them alone, or ask.

## Commit messages
- Match the repo's existing style (check `git log`). Default: imperative mood, capitalized, no trailing period, ~50 chars subject (e.g. "Add CSV upload validation").
- Add a body when the *why* isn't obvious from the diff. Wrap at ~72 chars.

## Branches
- Don't commit directly to `main`/`master`. If on the default branch, create a branch first.
- Branch names: short and descriptive, kebab-case, optionally prefixed: `feat/…`, `fix/…`, `chore/…`, `refactor/…`.
- Small, self-contained follow-ups to the work already on the current feature branch can stay on that branch. Start a new branch (from the up-to-date default branch) when the work is unrelated to the current branch.

## Pull requests
- Open a PR (`gh pr create`) when a branch reaches a coherent, reviewable state: a finished feature, a fix, or a meaningful chunk the user would want to review or deploy as a unit. Don't open PRs for every tiny commit.
- Push the branch with `-u` before opening the PR.
- PR title: same style as a commit subject. Body: what changed, why, how it was tested, and anything the reviewer should look at closely. Include screenshots for visual changes when available.
- Keep PRs focused; if a branch has grown to cover several unrelated things, suggest splitting it.
- Never merge, force-push, rebase shared branches, or delete branches without explicit permission.

## Safety
- Never rewrite published history, `--force` push, `reset --hard`, or discard uncommitted work without asking.
- Never skip hooks (`--no-verify`) unless asked. If a hook fails, fix the cause and make a new commit rather than amending a commit that might already be pushed.


# Animations Guidelines

## Keep your animations fast

- Default to use `ease-out` for most animations.
- Animations should never be longer than 1s (unless it's illustrative), most of them should be around 0.2s to 0.3s.

## Easing rules

- Don't use built-in CSS easings unless it's `ease` or `linear`.
- Use the following easings for their described use case:
  - **`ease-in`**: (Starts slow, speeds up) Should generally be avoided as it makes the UI feel slow.
    - `ease-in-quad`: `cubic-bezier(.55, .085, .68, .53)`
    - `ease-in-cubic`: `cubic-bezier(.550, .055, .675, .19)`
    - `ease-in-quart`: `cubic-bezier(.895, .03, .685, .22)`
    - `ease-in-quint`: `cubic-bezier(.755, .05, .855, .06)`
    - `ease-in-expo`: `cubic-bezier(.95, .05, .795, .035)`
    - `ease-in-circ`: `cubic-bezier(.6, .04, .98, .335)`

  - **`ease-out`**: (Starts fast, slows down) Best for elements entering the screen or user-initiated interactions.
    - `ease-out-quad`: `cubic-bezier(.25, .46, .45, .94)`
    - `ease-out-cubic`: `cubic-bezier(.215, .61, .355, 1)`
    - `ease-out-quart`: `cubic-bezier(.165, .84, .44, 1)`
    - `ease-out-quint`: `cubic-bezier(.23, 1, .32, 1)`
    - `ease-out-expo`: `cubic-bezier(.19, 1, .22, 1)`
    - `ease-out-circ`: `cubic-bezier(.075, .82, .165, 1)`

  - **`ease-in-out`**: (Smooth acceleration and deceleration) Perfect for elements moving within the screen.
    - `ease-in-out-quad`: `cubic-bezier(.455, .03, .515, .955)`
    - `ease-in-out-cubic`: `cubic-bezier(.645, .045, .355, 1)`
    - `ease-in-out-quart`: `cubic-bezier(.77, 0, .175, 1)`
    - `ease-in-out-quint`: `cubic-bezier(.86, 0, .07, 1)`
    - `ease-in-out-expo`: `cubic-bezier(1, 0, 0, 1)`
    - `ease-in-out-circ`: `cubic-bezier(.785, .135, .15, .86)`


## Hover transitions

- Use the built-in CSS `ease` with a duration of `200ms` for simple hover transitions like `color`, `background-color`, `opacity`.
- Fall back to easing rules for more complex hover transitions.
- Disable hover transitions on touch devices with the `@media (hover: hover) and (pointer: fine)` media query.

## Accessibility

- If `transform` is used in the animation, disable it in the `prefers-reduced-motion` media query.

## Origin-aware animations

- Elements should animate from the trigger. If you open a dropdown or a popover it should animate from the button. Change `transform-origin` according to the trigger position.

## Performance

- Stick to opacity and transforms when possible. Example: Animate using `transform` instead of `top`, `left`, etc. when trying to move an element.
- Do not animate drag gestures using CSS variables.
- Do not animate blur values higher than 20px.
- Use `will-change` to optimize your animation, but use it only for: `transform`, `opacity`, `clipPath`, `filter`.
- When using Motion/Framer Motion use `transform` instead of `x` or `y` if you need animations to be hardware accelerated.

## Spring animations

- Default to spring animations when using Framer Motion.
- Avoid using bouncy spring animations unless you are working with drag gestures.
