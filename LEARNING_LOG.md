# TubePlan Learning Log

## [Phase 0] Codebase Audit & Architecture Baseline

- **What we built:** We read every source file in TubePlan and documented the complete baseline system in `ARCHITECTURE.md`: the end-to-end data flow from YouTube Data API v3 to `localStorage`, the exact responsibility of each file across `app/`, `components/`, `lib/`, and `types/`, and a plain-English walkthrough of the scheduling engine. We also verified the baseline builds cleanly with `npm run typecheck` and flagged potential edge cases to target with tests in Phase 1.

- **Why this approach:** Reading the full codebase and writing an architecture doc before changing any code gives us a shared mental model and prevents blind edits. We rejected jumping straight into Docker or Postgres because you cannot safely containerize, test, or migrate state out of `localStorage` without first knowing every place where state is read/written, where secrets live, and what invariants the core algorithm is supposed to uphold.

- **Concepts involved:**
  - **Next.js App Router (Server Components vs. Client Components):** Files in `app/` default to running on the server; files with `"use client"` run in the browser (and pre-render on the server).
  - **Next.js Route Handlers (`app/api/*/route.ts`):** Server-side HTTP endpoints inside a Next.js app that keep secrets (like `YOUTUBE_API_KEY`) off the browser.
  - **API Proxy / Backend-for-Frontend (BFF) pattern:** The browser calls our own `/api/youtube` route instead of calling Google's API directly, which hides the API key, normalizes messy third-party JSON into clean domain types, and lets us add caching and rate limiting later.
  - **Pure functions & domain logic separation:** `lib/scheduler.ts` and `lib/youtube.ts` take plain inputs and return plain outputs without touching React, the DOM, or the network, making them fast and deterministic to unit test.
  - **Hydration & FOUC (Flash of Unstyled Content):** Server-rendered HTML doesn't know browser `localStorage` values (like dark mode or saved plans), so `layout.tsx` uses a tiny blocking inline script for theme and `HomeClient` / `ThemeToggle` guard client-only reads behind `useEffect`.
  - **Pagination & Batching:** YouTube Data API v3 returns at most 50 playlist items per page (`nextPageToken`) and accepts at most 50 video IDs per `/videos` call, so the route handler loops in pages/batches to stay within API limits and minimize quota usage.
  - **Local-first persistence (`localStorage`):** All `StudyPlan` data lives in the user's browser storage—zero backend cost, but no cross-device sync and lost if browser storage is cleared.

- **How it works, step by step:**
  1. When a user visits `/`, `app/page.tsx` renders `HomeClient`, which reads saved plans from `window.localStorage` (key `yt_study_planner_plans_v1`) inside `useEffect` (after the browser mounts).
  2. When the user submits a YouTube URL, `HomeClient` validates the URL locally with `parseYouTubeUrl` and sends a `POST /api/youtube` request with `{ url }`.
  3. On the server, `app/api/youtube/route.ts` re-validates the URL, reads `process.env.YOUTUBE_API_KEY`, and calls YouTube Data API v3. For playlists, it fetches playlist metadata, paginates `/playlistItems` up to 200 items, then batches video IDs in groups of 50 to `/videos` to get durations and descriptions.
  4. The server parses ISO 8601 durations (e.g., `PT1H15M30S` → `4530` seconds) and extracts timestamped chapters from descriptions, skipping private, deleted, or 0-second (live/premiere) videos, and returns a normalized `YouTubeSource` JSON object.
  5. Back in the browser, `generateStudyPlan` in `lib/scheduler.ts` expands each video into one or more `StudyItem`s (splitting long videos by chapters or evenly if they exceed `dailyBudget * 1.15`) and packs them greedily into `StudyDay` buckets.
  6. `savePlan` writes the resulting `StudyPlan` to `localStorage`, and the router navigates to `/plan/[id]`, where `WorkspaceClient` loads the plan, renders the YouTube IFrame with `?start=&end=` query parameters, and saves checkbox toggles, per-video notes, and "I Fell Behind" reschedules back to `localStorage`.

- **How to verify it yourself:**
  1. Run TypeScript check: `npm run typecheck` (should exit 0 with no output).
  2. Inspect the codebase map and verify file paths against `ARCHITECTURE.md`: `find app components lib types -type f | sort`.
  3. Start the app (`npm run dev`), open `http://localhost:3000`, click **Try Demo Playlist**, and inspect DevTools → Application → Local Storage → `yt_study_planner_plans_v1` to see the exact `StudyPlan` JSON structure.

- **Interview questions I should be able to answer:**
  1. Why does TubePlan call YouTube Data API v3 through `POST /api/youtube` instead of calling `googleapis.com` directly from `HomeClient.tsx`?
  2. Why does `app/api/youtube/route.ts` batch `/videos` requests in groups of 50 instead of making 1 request per video? What happens to latency and YouTube's daily quota if you don't batch?
  3. What happens if `YOUTUBE_API_KEY` is missing, invalid, or hits Google's daily quota? Trace the exact HTTP status code and UI behavior.
  4. What is React hydration mismatch, and why does `ThemeToggle.tsx` use a `mounted` state while `layout.tsx` uses an inline `<script>` in `<head>`?
  5. In `lib/scheduler.ts`, why is `addDaysToIsoDate` implemented with `new Date(year, month - 1, day + offset)` instead of `new Date("2026-11-25")` + `toISOString()`? What happens if a user is in UTC-5 or UTC+5:30?

- **Things I must be able to explain without looking at code:**
  1. The end-to-end data flow from pasting a YouTube URL to rendering a chunked video in the `/plan/[id]` IFrame player, including which parts run on the server vs. the browser.
  2. How the two-stage scheduler works: Stage 1 expands long videos into chunks (preferring chapters, falling back to even splits) using the 15% overflow tolerance; Stage 2 greedily packs items into daily buckets.
  3. Why keeping `lib/scheduler.ts` and `lib/youtube.ts` as pure functions separate from React and `localStorage` makes migrating to Postgres and writing fast unit tests straightforward.

---

## [Phase 1] Unit & Invariant Tests (Vitest) + Scheduler Bug Fix

- **What we built:** We configured Vitest (`vitest.config.mts`, `npm test`, `npm run test:watch`) and wrote 26 unit and invariant tests across `lib/scheduler.test.ts`, `lib/youtube.test.ts`, and `lib/storage.test.ts`. Running the tests before editing any code immediately exposed a real overflow bug in `splitRangeEvenly`, which we fixed and logged in `PROBLEMS.md`.

- **Why this approach:** We used Vitest instead of Jest because Vitest runs TypeScript and ESM natively with zero Babel/ts-jest boilerplate and executes in ~100ms, which matters when we wire `npm test` into GitHub Actions CI in Phase 2. We focused on **invariant tests** (properties that must always hold, like total duration preserved and max chunk length `<= 1.15 × budget`) rather than only snapshotting exact outputs, because invariants catch subtle math bugs across arbitrary inputs.

- **Concepts involved:**
  - **Unit testing:** Testing a single function or module in isolation without a browser, database, or network.
  - **Invariant testing (property-style assertions):** Verifying rules that must hold for *every* valid input (e.g., `sum(output durations) === sum(input durations)`), rather than checking only one hardcoded example.
  - **Test-first / Red-Green-Refactor:** Writing a failing test that proves a bug exists ("Red"), fixing the code until the test passes ("Green"), and cleaning up without breaking tests ("Refactor").
  - **Balanced integer division:** Distributing `duration % chunkCount` across the first `remainder` chunks (`+1s` each) instead of dumping all remainder onto the last chunk.
  - **Path alias resolution (`@/*`):** Mapping TypeScript's `@/` import alias inside `vitest.config.mts` so tests resolve imports the same way Next.js does.
  - **ESM vs. CommonJS config (`.mts` and `import.meta.dirname`):** Modern Node/Vite native config loading prefers explicit ES modules (`.mts`) and `import.meta.dirname` over CommonJS `__dirname`.

- **How it works, step by step:**
  1. `vitest.config.mts` configures Node as the test environment, maps `@` to the repo root via `import.meta.dirname`, and discovers `lib/**/*.test.ts` and `app/**/*.test.ts`.
  2. `lib/scheduler.test.ts` builds synthetic `YouTubeVideo` and `YouTubeSource` fixtures plus `DEMO_PLAYLIST_SOURCE`, and asserts four core invariants: total duration preserved, video/chunk order & contiguity preserved, every item and day `<= 1.15 × dailyBudget`, and completed items never move on `rescheduleRemaining`.
  3. `lib/youtube.test.ts` tests URL parsing (playlists, shorts, live, embeds, mobile/music subdomains, invalid/spoofed domains like `evil-youtube.com`), ISO 8601 duration parsing, chapter extraction (leading/trailing/bracketed timestamps, snapping `<= 30s`, prepending `Introduction`), and time formatters.
  4. `lib/storage.test.ts` tests JSON export/import round-tripping and malformed-input rejection.
  5. On the first run, 2 tests failed because `splitRangeEvenly` used `Math.round(duration / targetSeconds)` instead of `Math.ceil(duration / maxAllowed)`, allowing `2.49×` videos to produce `1.245×` chunks. Fixing the formula and remainder distribution turned all 26 tests green.

- **How to verify it yourself:**
  1. Run the full test suite: `npm test` (expect 3 test files, 26 tests passed, 0 warnings).
  2. Run typecheck: `npm run typecheck` (expect exit code 0).
  3. Try breaking the invariant temporarily (e.g., revert `Math.ceil(duration / maxAllowed)` to `Math.round(duration / targetSeconds)` in `lib/scheduler.ts`), run `npm test`, and watch the 2 invariant tests fail on `2241 <= 2070`.

- **Interview questions I should be able to answer:**
  1. What is the difference between an example-based unit test and an invariant test? Give one invariant from TubePlan's scheduler and explain what bug it caught.
  2. Why did `Math.round(duration / targetSeconds)` fail for a `2.49×` video, and why does `Math.ceil(duration / maxAllowed)` mathematically guarantee the `<= maxAllowed` invariant?
  3. What happens if `parseYouTubeUrl` receives `https://evil-youtube.com/watch?v=dQw4w9WgXcQ`? Why is checking `url.hostname` strictly better than `rawUrl.includes("youtube.com")`?
  4. Why do we run `npm test` in `environment: "node"` instead of `jsdom` for `lib/` tests? What breaks if a pure utility accidentally imports `window`?
  5. What happens if a video has 1,000 seconds and is split into 3 chunks—how do you preserve exact total seconds without dropping fractional seconds or overflowing the last chunk?

- **Things I must be able to explain without looking at code:**
  1. The 4 scheduler invariants we test: total duration preserved, order & chunk contiguity preserved, no item/day exceeds `1.15 × budget`, and completed items stay pinned to their original dates on reschedule.
  2. Why `splitRangeEvenly` had a real bug on `2.49×` durations and how `Math.ceil(duration / maxAllowed)` + balanced remainder distribution fixed it.
  3. Why Vitest was chosen over Jest for this Next.js + TypeScript repo and how `npm test` will act as the gate in GitHub Actions CI.
