import type {
  Chapter,
  StudyDay,
  StudyItem,
  StudyPlan,
  YouTubeSource,
  YouTubeVideo,
} from "@/types";

const OVERFLOW_TOLERANCE = 1.15; // ~15% overflow tolerance

/**
 * Returns today's local date as YYYY-MM-DD.
 */
export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Adds `daysToAdd` calendar days to a YYYY-MM-DD date string without timezone drift.
 */
export function addDaysToIsoDate(isoDate: string, daysToAdd: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(year, (month || 1) - 1, (day || 1) + daysToAdd);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Formats a YYYY-MM-DD string as e.g. "Wed, Nov 25".
 */
export function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

interface RawChunk {
  startSeconds: number;
  endSeconds: number;
  chapterLabel?: string;
}

/**
 * Splits a single long segment [start, end] evenly by targetSeconds,
 * absorbing any tiny trailing sliver within the 15% tolerance.
 */
function splitRangeEvenly(
  startSeconds: number,
  endSeconds: number,
  targetSeconds: number,
  baseLabel?: string
): RawChunk[] {
  const duration = endSeconds - startSeconds;
  const maxAllowed = Math.floor(targetSeconds * OVERFLOW_TOLERANCE);
  if (duration <= maxAllowed) {
    return [{ startSeconds, endSeconds, chapterLabel: baseLabel }];
  }

  const chunkCount = Math.max(2, Math.ceil(duration / maxAllowed));
  const baseLength = Math.floor(duration / chunkCount);
  const remainder = duration % chunkCount;
  const chunks: RawChunk[] = [];

  let cursor = startSeconds;
  for (let i = 0; i < chunkCount; i++) {
    const length = baseLength + (i < remainder ? 1 : 0);
    const start = cursor;
    const end = i === chunkCount - 1 ? endSeconds : start + length;
    cursor = end;
    chunks.push({
      startSeconds: start,
      endSeconds: end,
      chapterLabel: baseLabel
        ? `${baseLabel} (Part ${i + 1}/${chunkCount})`
        : undefined,
    });
  }

  return chunks;
}

/**
 * Groups parsed YouTube chapters into chunks close to `dailyBudgetSeconds`.
 * If an individual chapter exceeds the budget tolerance, splits that chapter evenly.
 */
function chunkByChapters(
  chapters: Chapter[],
  dailyBudgetSeconds: number
): RawChunk[] {
  const maxAllowed = dailyBudgetSeconds * OVERFLOW_TOLERANCE;
  const chunks: RawChunk[] = [];

  let currentStart = -1;
  let currentEnd = -1;
  let currentTitles: string[] = [];

  const flushCurrent = () => {
    if (currentStart >= 0 && currentEnd > currentStart) {
      const label =
        currentTitles.length === 1
          ? currentTitles[0]
          : `${currentTitles[0]} → ${currentTitles[currentTitles.length - 1]}`;
      chunks.push({
        startSeconds: currentStart,
        endSeconds: currentEnd,
        chapterLabel: label,
      });
    }
    currentStart = -1;
    currentEnd = -1;
    currentTitles = [];
  };

  for (const chapter of chapters) {
    const chapterDuration = chapter.endSeconds - chapter.startSeconds;
    if (chapterDuration <= 0) continue;

    // If a single chapter itself is much longer than the daily budget, flush and split it
    if (chapterDuration > maxAllowed) {
      flushCurrent();
      const subChunks = splitRangeEvenly(
        chapter.startSeconds,
        chapter.endSeconds,
        dailyBudgetSeconds,
        chapter.title
      );
      chunks.push(...subChunks);
      continue;
    }

    if (currentStart < 0) {
      currentStart = chapter.startSeconds;
      currentEnd = chapter.endSeconds;
      currentTitles = [chapter.title];
    } else {
      const proposedDuration = chapter.endSeconds - currentStart;
      if (proposedDuration <= maxAllowed) {
        currentEnd = chapter.endSeconds;
        currentTitles.push(chapter.title);
      } else {
        flushCurrent();
        currentStart = chapter.startSeconds;
        currentEnd = chapter.endSeconds;
        currentTitles = [chapter.title];
      }
    }
  }

  flushCurrent();
  return chunks;
}

/**
 * Converts a YouTubeVideo into one or more StudyItems.
 * Videos within ~15% of the daily budget stay intact; longer videos are chunked
 * (preferring YouTube chapters when present).
 */
export function expandVideoToStudyItems(
  video: YouTubeVideo,
  dailyBudgetMinutes: number
): StudyItem[] {
  const dailyBudgetSeconds = Math.max(5, dailyBudgetMinutes) * 60;
  const maxSingleAllowed = dailyBudgetSeconds * OVERFLOW_TOLERANCE;

  if (video.durationSeconds <= maxSingleAllowed) {
    return [
      {
        id: generateId("item"),
        videoId: video.videoId,
        videoTitle: video.title,
        title: video.title,
        channelTitle: video.channelTitle,
        thumbnailUrl: video.thumbnailUrl,
        startSeconds: 0,
        endSeconds: video.durationSeconds,
        durationSeconds: video.durationSeconds,
        isChunk: false,
        completed: false,
      },
    ];
  }

  const rawChunks =
    video.chapters && video.chapters.length >= 2
      ? chunkByChapters(video.chapters, dailyBudgetSeconds)
      : splitRangeEvenly(0, video.durationSeconds, dailyBudgetSeconds);

  const totalChunks = rawChunks.length;

  return rawChunks.map((chunk, index) => {
    const durationSeconds = Math.max(1, chunk.endSeconds - chunk.startSeconds);
    const partSuffix = `Part ${index + 1} of ${totalChunks}`;
    const displayTitle = chunk.chapterLabel
      ? `${video.title} — ${chunk.chapterLabel}`
      : `${video.title} (${partSuffix})`;

    return {
      id: generateId("item"),
      videoId: video.videoId,
      videoTitle: video.title,
      title: displayTitle,
      channelTitle: video.channelTitle,
      thumbnailUrl: video.thumbnailUrl,
      startSeconds: chunk.startSeconds,
      endSeconds: chunk.endSeconds,
      durationSeconds,
      isChunk: true,
      chunkIndex: index + 1,
      totalChunks,
      chapterLabel: chunk.chapterLabel ?? partSuffix,
      completed: false,
    };
  });
}

/**
 * Groups consecutive StudyItems into day buckets starting at `startDate`,
 * respecting `dailyBudgetMinutes` with a ~15% overflow tolerance.
 */
export function bucketItemsIntoDays(
  items: StudyItem[],
  dailyBudgetMinutes: number,
  startDate: string,
  startingDayNumber = 1
): StudyDay[] {
  if (items.length === 0) return [];

  const budgetSeconds = Math.max(5, dailyBudgetMinutes) * 60;
  const maxDaySeconds = budgetSeconds * OVERFLOW_TOLERANCE;

  const days: StudyDay[] = [];
  let currentItems: StudyItem[] = [];
  let currentSeconds = 0;

  const commitDay = () => {
    if (currentItems.length === 0) return;
    const dayOffset = days.length;
    days.push({
      dayNumber: startingDayNumber + dayOffset,
      date: addDaysToIsoDate(startDate, dayOffset),
      items: currentItems,
      totalSeconds: currentSeconds,
    });
    currentItems = [];
    currentSeconds = 0;
  };

  for (const item of items) {
    if (currentItems.length === 0) {
      currentItems.push(item);
      currentSeconds = item.durationSeconds;
      // If this single item already meets or exceeds the daily budget, close the day
      if (currentSeconds >= budgetSeconds) {
        commitDay();
      }
      continue;
    }

    if (currentSeconds + item.durationSeconds <= maxDaySeconds) {
      currentItems.push(item);
      currentSeconds += item.durationSeconds;
    } else {
      commitDay();
      currentItems.push(item);
      currentSeconds = item.durationSeconds;
      if (currentSeconds >= budgetSeconds) {
        commitDay();
      }
    }
  }

  commitDay();
  return days;
}

/**
 * Generates a complete StudyPlan from a YouTubeSource, daily budget, and start date.
 */
export function generateStudyPlan(
  source: YouTubeSource,
  dailyBudgetMinutes: number,
  startDate: string
): StudyPlan {
  const safeBudget = Math.max(5, Math.min(720, Math.round(dailyBudgetMinutes)));
  const safeStartDate = startDate || getTodayIsoDate();

  const allItems: StudyItem[] = [];
  for (const video of source.videos) {
    allItems.push(...expandVideoToStudyItems(video, safeBudget));
  }

  const days = bucketItemsIntoDays(allItems, safeBudget, safeStartDate, 1);
  const nowIso = new Date().toISOString();

  return {
    id: generateId("plan"),
    title: source.title,
    sourceType: source.type,
    sourceUrl: source.sourceUrl,
    thumbnailUrl: source.thumbnailUrl ?? source.videos[0]?.thumbnailUrl,
    dailyBudgetMinutes: safeBudget,
    startDate: safeStartDate,
    createdAt: nowIso,
    updatedAt: nowIso,
    days,
    notes: {},
    lastSelectedItemId: allItems[0]?.id,
  };
}

/**
 * "I Fell Behind" Rescheduler:
 * Keeps all completed items untouched in their original days and redistributes
 * all remaining unchecked items into fresh day buckets starting from `fromDate`.
 */
export function rescheduleRemaining(
  plan: StudyPlan,
  fromDate: string = getTodayIsoDate()
): StudyPlan {
  const completedDays: StudyDay[] = [];
  const remainingItems: StudyItem[] = [];

  for (const day of plan.days) {
    const doneInDay = day.items.filter((item) => item.completed);
    const todoInDay = day.items.filter((item) => !item.completed);

    if (doneInDay.length > 0) {
      completedDays.push({
        ...day,
        items: doneInDay,
        totalSeconds: doneInDay.reduce((sum, i) => sum + i.durationSeconds, 0),
      });
    }

    remainingItems.push(...todoInDay);
  }

  if (remainingItems.length === 0) {
    return {
      ...plan,
      updatedAt: new Date().toISOString(),
    };
  }

  const freshDays = bucketItemsIntoDays(
    remainingItems,
    plan.dailyBudgetMinutes,
    fromDate,
    completedDays.length + 1
  );

  // Merge: if a completed day already has the exact same date as the first fresh day,
  // keep completed items untouched on that date and append remaining items or keep them in order.
  // Keeping completed days separate & re-numbering cleanly guarantees completed items stay untouched.
  const mergedDays: StudyDay[] = [...completedDays, ...freshDays].map(
    (day, idx) => ({
      ...day,
      dayNumber: idx + 1,
    })
  );

  return {
    ...plan,
    days: mergedDays,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Computes summary stats for a StudyPlan.
 */
export function getPlanStats(plan: StudyPlan) {
  let totalItems = 0;
  let completedItems = 0;
  let totalSeconds = 0;
  let remainingSeconds = 0;

  for (const day of plan.days) {
    for (const item of day.items) {
      totalItems += 1;
      totalSeconds += item.durationSeconds;
      if (item.completed) {
        completedItems += 1;
      } else {
        remainingSeconds += item.durationSeconds;
      }
    }
  }

  const progressPercent =
    totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  return {
    totalItems,
    completedItems,
    totalSeconds,
    remainingSeconds,
    progressPercent,
  };
}
