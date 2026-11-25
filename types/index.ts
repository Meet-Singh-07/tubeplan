export interface Chapter {
  title: string;
  startSeconds: number;
  endSeconds: number;
}

export interface YouTubeVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSeconds: number;
  description: string;
  chapters: Chapter[];
}

export interface YouTubeSource {
  type: "playlist" | "video";
  sourceId: string;
  sourceUrl: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  videos: YouTubeVideo[];
  skippedCount?: number;
}

export interface StudyItem {
  id: string;
  videoId: string;
  videoTitle: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  isChunk: boolean;
  chunkIndex?: number;
  totalChunks?: number;
  chapterLabel?: string;
  completed: boolean;
}

export interface StudyDay {
  dayNumber: number;
  date: string; // YYYY-MM-DD
  items: StudyItem[];
  totalSeconds: number;
}

export interface StudyPlan {
  id: string;
  title: string;
  sourceType: "playlist" | "video";
  sourceUrl: string;
  thumbnailUrl?: string;
  dailyBudgetMinutes: number;
  startDate: string; // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
  days: StudyDay[];
  notes: Record<string, string>; // keyed by videoId
  lastSelectedItemId?: string;
}

export interface YouTubeApiError {
  error: string;
  code?:
    | "MISSING_API_KEY"
    | "INVALID_URL"
    | "NOT_FOUND"
    | "PRIVATE_OR_EMPTY"
    | "QUOTA_EXCEEDED"
    | "API_ERROR";
}
