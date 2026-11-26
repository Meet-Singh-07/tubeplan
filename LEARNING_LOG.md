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
