# TubePlan Architecture

This document describes the current (Phase 0 baseline) architecture of TubePlan: a local-first Next.js 15 (App Router, TypeScript, Tailwind CSS v4) web application that turns YouTube playlists or long videos into day-by-day study plans.

---

## 1. High-Level Data Flow

```text
User (Browser)
  │
  ├── [Demo Mode] ──► lib/demo-data.ts (static YouTubeSource)
  │                          │
  └── [Live URL]  ──► POST /api/youtube (Next.js Route Handler, server-side)
                             │  reads process.env.YOUTUBE_API_KEY
                             │  calls YouTube Data API v3:
                             │   - /videos (single video, or batched 50/req)
                             │   - /playlists + /playlistItems (paginated, max 200)
                             │  parses ISO 8601 durations & description chapters
                             ▼
                      YouTubeSource (JSON)
                             │
                             ▼
               lib/scheduler.ts :: generateStudyPlan()
                 1. expandVideoToStudyItems() (chunk long videos)
                 2. bucketItemsIntoDays()     (group into daily budgets)
                             │
                             ▼
                      StudyPlan (JSON)
                             │
                             ▼
               lib/storage.ts :: savePlan() ──► window.localStorage
                             │
                             ▼
               /plan/[id] (WorkspaceClient.tsx)
                 - Renders day-by-day curriculum
                 - Embeds YouTube IFrame with ?start=...&end=...
                 - Persists checkboxes, notes, reschedules to localStorage
```

### Trust Boundaries (Current State)
- **Server-side (`app/api/youtube/route.ts`)**: Holds `YOUTUBE_API_KEY` in `process.env`. Never sent to the browser. Acts as a thin proxy + normalizer over YouTube Data API v3.
- **Client-side (`components/*`, `lib/storage.ts`)**: Owns all user state (`StudyPlan[]` in `localStorage` under key `yt_study_planner_plans_v1`, theme preference under `tubeplan_theme`). There is currently no database, no authentication, no server-side caching, and no rate limiting.

---

## 2. File Responsibilities

### App Router (`app/`)
| File | Runtime | Responsibility |
| :--- | :--- | :--- |
| `app/layout.tsx` | Server | Root HTML shell, metadata, and an inline `<script>` in `<head>` that reads `localStorage.tubeplan_theme` (or `prefers-color-scheme`) before first paint to prevent a light/dark flash (FOUC). |
| `app/globals.css` | Build | Tailwind CSS v4 entry (`@import "tailwindcss"`), class-based `.dark` variant, base body colors, and thin scrollbar styling. |
| `app/page.tsx` | Server | Thin wrapper rendering `<HomeClient />`. |
| `app/plan/[id]/page.tsx` | Server | Dynamic route that awaits `params` (Next.js 15 async params) and passes `planId` to `<WorkspaceClient />`. |
| `app/api/youtube/route.ts` | Server | `POST /api/youtube` endpoint. Validates URL, checks `YOUTUBE_API_KEY`, fetches single video or playlist metadata + up to 200 `playlistItems` (paginated) + batched `/videos` details (50 IDs per request), skips private/deleted/0-duration videos, parses durations and chapters, and returns a normalized `YouTubeSource` or typed `YouTubeApiError`. |

### UI Components (`components/`)
| File | Runtime | Responsibility |
| :--- | :--- | :--- |
| `components/HomeClient.tsx` | Client | Screen 1: URL input, daily budget presets (`15–120m` + custom `5–720m`), start date picker, Demo Playlist button, JSON import, and saved plans grid with progress bars and delete actions. |
| `components/WorkspaceClient.tsx` | Client | Screen 2: Split-screen study workspace. Left pane: collapsible day-by-day curriculum with completion checkboxes, "Today" badge, chunk timestamp badges, and note indicators. Right pane: YouTube IFrame embed (`?start=&end=`), Prev/Next/Mark Complete & Play Next controls, per-video auto-saving scratchpad notes, "I Fell Behind" rescheduler, and JSON export/import. |
| `components/ThemeToggle.tsx` | Client | Toggles `.dark` on `<html>` and persists choice to `localStorage.tubeplan_theme`. Delays icon render until mounted to avoid hydration mismatch. |

### Domain Logic & Utilities (`lib/`)
| File | Pure? | Responsibility |
| :--- | :--- | :--- |
| `lib/scheduler.ts` | Pure (except `Date` / `crypto.randomUUID`) | Core scheduling engine: video-to-chunk expansion, chapter-aligned chunking, daily bucketing, plan generation, "I Fell Behind" rescheduling, plan progress stats, and timezone-safe `YYYY-MM-DD` date arithmetic. |
| `lib/youtube.ts` | Pure | YouTube URL parser (`playlist` vs `video`, supports `youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`, `/embed/`, `/shorts/`, `/live/`), ISO 8601 duration parser (`PT1H15M30S` → seconds), description chapter parser, and human-readable time/duration formatters. |
| `lib/storage.ts` | Browser-only | `localStorage` CRUD (`getPlans`, `getPlanById`, `savePlan`, `deletePlan`) plus `exportPlanToJson` and `parseImportedPlan` validation. |
| `lib/demo-data.ts` | Static | Hardcoded 6-video `YouTubeSource` (including one 2h 08m 40s chaptered video and one 33m 15s video) so users can test the app without a YouTube API key. |

### Shared Types (`types/`)
| File | Responsibility |
| :--- | :--- |
| `types/index.ts` | TypeScript interfaces for the entire domain: `Chapter`, `YouTubeVideo`, `YouTubeSource`, `StudyItem`, `StudyDay`, `StudyPlan`, and `YouTubeApiError`. |

---

## 3. Scheduler Logic in Plain English (`lib/scheduler.ts`)

The scheduler takes a list of videos (`YouTubeSource`), a daily time budget (clamped to `5–720` minutes), and a start date (`YYYY-MM-DD`), and turns them into a sequence of `StudyDay` buckets.

It uses one key constant: **`OVERFLOW_TOLERANCE = 1.15`** (15% over the daily budget). For a 30-minute budget (1,800s), the hard cap for a single item or day is 34.5 minutes (2,070s).

### Step 1: Expand each video into one or more `StudyItem`s (`expandVideoToStudyItems`)
For each video in order:
1. **Short/medium video** (`duration <= budget * 1.15`): Keep it intact as a single `StudyItem` (`isChunk: false`, `startSeconds: 0`, `endSeconds: duration`).
2. **Long video with 2+ parsed chapters** (`chunkByChapters`):
   - Walk through chapters in order, accumulating consecutive chapters into one chunk as long as the combined span stays `<= budget * 1.15`.
   - When the next chapter would push the chunk over `budget * 1.15`, flush the current chunk and start a new one.
   - If a **single chapter** by itself exceeds `budget * 1.15`, flush whatever was accumulated and split that chapter evenly using `splitRangeEvenly`.
   - Label each chunk with either the single chapter's title or `"First Chapter → Last Chapter"`.
3. **Long video without chapters** (`splitRangeEvenly`):
   - If the range fits within `budget * 1.15`, return it as 1 chunk.
   - Otherwise, compute `chunkCount = Math.max(2, Math.round(duration / targetSeconds))` and slice `[start, end]` into `chunkCount` integer-second segments, giving any remainder seconds to the final chunk.

### Step 2: Pack `StudyItem`s into daily buckets (`bucketItemsIntoDays`)
Walk through the expanded `StudyItem` list in strict order:
1. **Empty day**: Add the item to the current day. If that single item already meets or exceeds `budget` (100%, not 115%), immediately close the day so no extra item is tacked onto an already full day.
2. **Non-empty day**:
   - If `currentSeconds + item.durationSeconds <= budget * 1.15`, append the item to the current day.
   - Otherwise, commit the current day, start a new day with this item, and immediately close the new day if this item alone is `>= budget`.
3. After the loop, commit any remaining open day.
4. Dates are assigned sequentially (`startDate + dayOffset`) using local calendar arithmetic (`new Date(year, month - 1, day + offset)`) to avoid UTC/timezone drift.

### Step 3: "I Fell Behind" Rescheduling (`rescheduleRemaining`)
When the user clicks **I Fell Behind**:
1. Walk through every existing day and split its items into `doneInDay` (`completed === true`) and `todoInDay` (`completed === false`).
2. Any day that has at least one completed item is preserved in `completedDays` with its original date and only its completed items (recomputing `totalSeconds`). Days with zero completed items are dropped.
3. All unchecked items across the entire plan are collected in their original order into `remainingItems`.
4. If `remainingItems` is empty, return the plan unchanged (only updating `updatedAt`).
5. Otherwise, re-bucket `remainingItems` using `bucketItemsIntoDays` starting from `fromDate` (defaults to today).
6. Concatenate `[...completedDays, ...freshDays]` and renumber `dayNumber` from `1..N`.

---

## 4. Notable Edge Cases Observed (To Verify with Tests in Phase 1)

1. **`splitRangeEvenly` rounding can exceed `1.15 * budget`**: Because `chunkCount = Math.max(2, Math.round(duration / targetSeconds))`, a duration like `2.49 * budget` rounds to `2` chunks of `1.245 * budget`, violating the 15% overflow cap.
2. **Duplicate dates on same-day reschedule**: If a user completes an item today and clicks "I Fell Behind" on the same day, `completedDays` contains today's date and `freshDays` also starts on today's date, producing two separate `StudyDay` entries with the same `date`.
3. **Import ID collision**: `parseImportedPlan` in `lib/storage.ts` comments that it avoids ID collisions, but only generates a new ID when `id` is missing/blank; importing a file with an existing plan's ID overwrites it.
