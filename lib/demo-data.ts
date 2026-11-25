import type { YouTubeSource } from "@/types";
import { parseChaptersFromDescription } from "./youtube";

const longVideoDescription = `Full TypeScript & Modern Web Architecture Deep Dive.

00:00 Course Overview & Tooling Setup
14:30 Type System Fundamentals & Narrowing
32:10 Generics, Utility Types & Constraints
54:00 Async Patterns, Promises & Error Boundaries
1:16:20 State Management & Component Composition
1:41:00 Testing, Performance & Production Builds`;

const longVideoDuration = 2 * 3600 + 8 * 60 + 40; // 2h 08m 40s

export const DEMO_PLAYLIST_SOURCE: YouTubeSource = {
  type: "playlist",
  sourceId: "PLdemo_fullstack_ts_2026",
  sourceUrl: "https://www.youtube.com/playlist?list=PLdemo_fullstack_ts_2026",
  title: "Modern TypeScript & React Engineering (Demo Course)",
  channelTitle: "Curated Engineering Series",
  thumbnailUrl: "https://i.ytimg.com/vi/BwuLxPH8IDs/hqdefault.jpg",
  videos: [
    {
      videoId: "zQnBQ4tB3ZA",
      title: "TypeScript in 100 Seconds & Why Types Matter",
      channelTitle: "Fireship",
      thumbnailUrl: "https://i.ytimg.com/vi/zQnBQ4tB3ZA/hqdefault.jpg",
      durationSeconds: 12 * 60 + 25, // 12m 25s
      description: "Quick high-signal introduction to TypeScript and static analysis.",
      chapters: [],
    },
    {
      videoId: "SqcY0GlETPk",
      title: "React Tutorial for Beginners — Core Mental Model",
      channelTitle: "Programming with Mosh",
      thumbnailUrl: "https://i.ytimg.com/vi/SqcY0GlETPk/hqdefault.jpg",
      durationSeconds: 19 * 60 + 10, // 19m 10s
      description: "Components, props, state, and rendering lifecycle explained clearly.",
      chapters: [],
    },
    {
      videoId: "W6NZfCO5SIk",
      title: "JavaScript Essentials & Closures Refresher",
      channelTitle: "Programming with Mosh",
      thumbnailUrl: "https://i.ytimg.com/vi/W6NZfCO5SIk/hqdefault.jpg",
      durationSeconds: 33 * 60 + 15, // 33m 15s (demonstrates 15% tolerance on 30m budget!)
      description: "Core JavaScript execution model, lexical scope, and async queues.",
      chapters: [],
    },
    {
      videoId: "BwuLxPH8IDs",
      title: "TypeScript Deep Dive — From Types to Production",
      channelTitle: "Academind",
      thumbnailUrl: "https://i.ytimg.com/vi/BwuLxPH8IDs/hqdefault.jpg",
      durationSeconds: longVideoDuration,
      description: longVideoDescription,
      chapters: parseChaptersFromDescription(
        longVideoDescription,
        longVideoDuration
      ),
    },
    {
      videoId: "kqtD5dpn9C8",
      title: "APIs, Data Fetching & Caching Best Practices",
      channelTitle: "Web Engineering Lab",
      thumbnailUrl: "https://i.ytimg.com/vi/kqtD5dpn9C8/hqdefault.jpg",
      durationSeconds: 24 * 60 + 40, // 24m 40s
      description: "Building resilient client-server boundaries and caching layers.",
      chapters: [],
    },
    {
      videoId: "8mAITcNt710",
      title: "Shipping & Debugging Production Web Apps",
      channelTitle: "CS50 / Engineering",
      thumbnailUrl: "https://i.ytimg.com/vi/8mAITcNt710/hqdefault.jpg",
      durationSeconds: 28 * 60 + 5, // 28m 05s
      description: "Profiling, bundle analysis, accessibility, and deployment checklists.",
      chapters: [],
    },
  ],
};
