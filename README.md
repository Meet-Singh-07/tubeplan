# TubePlan — YouTube Study Plan Generator

Convert any YouTube playlist or single long YouTube video into a structured, day-by-day study schedule with a distraction-free viewing workspace.

## Features
- **Instant Demo Mode:** Click **Try Demo Playlist** on the home screen to explore the full workflow without an API key.
- **Playlist & Long Video Support:** Fetches playlists (up to 200 videos, paginated and batched) or single videos via the YouTube Data API v3.
- **Smart Algorithmic Scheduling (`lib/scheduler.ts`):**
  - Groups consecutive videos into daily buckets with a ~15% overflow tolerance so short/medium videos aren't split unnecessarily.
  - Automatically splits long videos into sequential chunks (`startSeconds` → `endSeconds`), aligning boundaries to parsed YouTube description chapters whenever available.
- **"I Fell Behind" Rescheduler:** One-click reschedule that keeps all completed items untouched and redistributes remaining items starting today.
- **Distraction-Free Workspace:** Embedded YouTube IFrame player with chunk start/end timestamps, collapsible day-by-day curriculum, auto-saving per-video scratchpad notes, dark mode, and JSON export/import.
- **Local-First Persistence:** Everything saves immediately to browser `localStorage` — no account or database required.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **(Optional) Configure YouTube Data API v3 key:**
   Copy `.env.local.example` to `.env.local` and add your API key from the [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com):
   ```bash
   cp .env.local.example .env.local
   ```
   Then edit `.env.local`:
   ```env
   YOUTUBE_API_KEY=your_api_key_here
   ```
   > You can skip this step and use the **Try Demo Playlist** button right away.

3. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure
```text
app/
  api/youtube/route.ts   # YouTube Data API v3 playlist & video fetcher
  plan/[id]/page.tsx     # Screen 2: Study Workspace
  page.tsx               # Screen 1: Home & Setup
components/
  HomeClient.tsx         # URL input, budget/date setup, saved plans
  WorkspaceClient.tsx    # Split-screen curriculum, player, notes, rescheduler
  ThemeToggle.tsx        # Light/Dark mode toggle
lib/
  scheduler.ts           # Pure bucketing, chapter chunking & rescheduling logic
  youtube.ts             # URL parser, ISO 8601 duration & chapter parser
  storage.ts             # localStorage persistence & JSON export/import
  demo-data.ts           # Built-in realistic demo playlist
types/
  index.ts               # Shared TypeScript interfaces
```

## Scripts
- `npm run dev` — Start local dev server
- `npm run typecheck` — Run TypeScript type checker (`tsc --noEmit`)
- `npm run build` — Create production build
- `npm run start` — Serve production build
