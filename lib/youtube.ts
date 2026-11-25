import type { Chapter } from "@/types";

export interface ParsedYouTubeUrl {
  type: "playlist" | "video";
  id: string;
}

/**
 * Parses a YouTube URL to detect whether it's a playlist (`list=`) or a single video (`v=`, `youtu.be/`, etc.).
 */
export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    url = new URL(withProtocol);
  } catch {
    return null;
  }

  const hostname = url.hostname.replace(/^www\./i, "").toLowerCase();
  const isYouTubeHost =
    hostname === "youtube.com" ||
    hostname === "m.youtube.com" ||
    hostname === "music.youtube.com" ||
    hostname === "youtu.be";

  if (!isYouTubeHost) return null;

  const listParam = url.searchParams.get("list");
  // Treat URLs with a valid `list=` parameter as playlists (except single-video watch with Mix/Radio if desired,
  // but per spec any `list=` parameter is treated as a playlist).
  if (listParam && /^[a-zA-Z0-9_-]{10,}$/.test(listParam)) {
    return { type: "playlist", id: listParam };
  }

  if (hostname === "youtu.be") {
    const videoId = url.pathname.split("/").filter(Boolean)[0];
    if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return { type: "video", id: videoId };
    }
    return null;
  }

  const vParam = url.searchParams.get("v");
  if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
    return { type: "video", id: vParam };
  }

  // Handle /embed/{id}, /shorts/{id}, /live/{id}
  const pathParts = url.pathname.split("/").filter(Boolean);
  if (
    pathParts.length >= 2 &&
    ["embed", "shorts", "live", "v"].includes(pathParts[0]) &&
    /^[a-zA-Z0-9_-]{11}$/.test(pathParts[1])
  ) {
    return { type: "video", id: pathParts[1] };
  }

  return null;
}

/**
 * Parses an ISO 8601 YouTube duration (e.g. "PT1H15M30S", "PT45M", "P1DT2H") into total seconds.
 */
export function parseIsoDuration(iso: string): number {
  if (!iso || typeof iso !== "string") return 0;
  const match = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;

  const days = parseInt(match[1] || "0", 10);
  const hours = parseInt(match[2] || "0", 10);
  const minutes = parseInt(match[3] || "0", 10);
  const seconds = parseInt(match[4] || "0", 10);

  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

/**
 * Parses timestamped chapters from a YouTube video description.
 * Supports patterns like:
 *   00:00 Intro
 *   0:00 - Introduction
 *   1:12:30 Advanced Setup
 *   (05:20) Deep Dive
 *   Intro 00:00
 */
export function parseChaptersFromDescription(
  description: string,
  totalDurationSeconds: number
): Chapter[] {
  if (!description || totalDurationSeconds <= 0) return [];

  const lines = description.split(/\r?\n/);
  const rawChapters: { startSeconds: number; title: string }[] = [];

  // Matches timestamps at the start of a line (optionally wrapped in brackets/parens)
  const leadingTimestampRegex =
    /^\s*(?:[\[(])?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[\])])?\s*[-–—:|•]?\s*(.+?)\s*$/;

  // Fallback: timestamp at the end of a line
  const trailingTimestampRegex =
    /^\s*(.+?)\s*[-–—:|•]?\s*(?:[\[(])?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[\])])?\s*$/;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let hours = 0;
    let minutes = 0;
    let seconds = 0;
    let title = "";

    const leadMatch = trimmed.match(leadingTimestampRegex);
    if (leadMatch) {
      hours = parseInt(leadMatch[1] || "0", 10);
      minutes = parseInt(leadMatch[2], 10);
      seconds = parseInt(leadMatch[3], 10);
      title = leadMatch[4].trim();
    } else {
      const trailMatch = trimmed.match(trailingTimestampRegex);
      if (trailMatch) {
        title = trailMatch[1].trim();
        hours = parseInt(trailMatch[2] || "0", 10);
        minutes = parseInt(trailMatch[3], 10);
        seconds = parseInt(trailMatch[4], 10);
      } else {
        continue;
      }
    }

    if (minutes >= 60 || seconds >= 60) continue;

    const startSeconds = hours * 3600 + minutes * 60 + seconds;
    if (startSeconds >= totalDurationSeconds) continue;

    // Clean leading/trailing punctuation from title
    title = title.replace(/^[-–—:|•\s]+|[-–—:|•\s]+$/g, "").trim();
    if (!title) continue;

    rawChapters.push({ startSeconds, title });
  }

  // Must have at least 2 valid chapters
  if (rawChapters.length < 2) return [];

  // Keep only strictly increasing timestamps
  const ordered: { startSeconds: number; title: string }[] = [];
  for (const ch of rawChapters) {
    if (
      ordered.length === 0 ||
      ch.startSeconds > ordered[ordered.length - 1].startSeconds
    ) {
      ordered.push(ch);
    }
  }

  if (ordered.length < 2) return [];

  // If the first chapter starts after 0 (e.g. 0:15), prepend an Intro segment or snap to 0
  if (ordered[0].startSeconds > 0 && ordered[0].startSeconds <= 30) {
    ordered[0].startSeconds = 0;
  } else if (ordered[0].startSeconds > 30) {
    ordered.unshift({ startSeconds: 0, title: "Introduction" });
  }

  return ordered.map((ch, idx) => ({
    title: ch.title,
    startSeconds: ch.startSeconds,
    endSeconds:
      idx < ordered.length - 1
        ? ordered[idx + 1].startSeconds
        : totalDurationSeconds,
  }));
}

/**
 * Formats seconds as a player timestamp (e.g., "0:00", "30:00", "1:15:30").
 */
export function formatTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;

  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Formats duration compactly for badges and summaries (e.g., "1h 15m", "34 min", "< 1 min").
 */
export function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const totalMinutes = Math.round(safe / 60);

  if (totalMinutes < 1) return "< 1 min";
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;

  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m} min`;
}

/**
 * Formats remaining duration like "2h 15m" or "0m".
 */
export function formatRemainingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe === 0) return "0m";
  const totalMinutes = Math.max(1, Math.round(safe / 60));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h 0m`;
  return `${m}m`;
}
