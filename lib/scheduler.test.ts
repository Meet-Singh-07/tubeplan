import { describe, expect, it } from "vitest";
import { DEMO_PLAYLIST_SOURCE } from "./demo-data";
import {
  addDaysToIsoDate,
  bucketItemsIntoDays,
  expandVideoToStudyItems,
  generateStudyPlan,
  getPlanStats,
  rescheduleRemaining,
} from "./scheduler";
import type { StudyPlan, YouTubeSource, YouTubeVideo } from "@/types";

function makeVideo(
  id: string,
  durationSeconds: number,
  chapters: YouTubeVideo["chapters"] = []
): YouTubeVideo {
  return {
    videoId: id,
    title: `Video ${id}`,
    channelTitle: "Test Channel",
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    durationSeconds,
    description: "",
    chapters,
  };
}

function makeSource(videos: YouTubeVideo[]): YouTubeSource {
  return {
    type: "playlist",
    sourceId: "PLtest123456",
    sourceUrl: "https://www.youtube.com/playlist?list=PLtest123456",
    title: "Test Playlist",
    videos,
  };
}

describe("date helpers", () => {
  it("adds days across month, leap year, and year boundaries without timezone drift", () => {
    expect(addDaysToIsoDate("2026-11-25", 0)).toBe("2026-11-25");
    expect(addDaysToIsoDate("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDaysToIsoDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToIsoDate("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDaysToIsoDate("2024-02-29", 1)).toBe("2024-03-01");
    expect(addDaysToIsoDate("2025-02-28", 1)).toBe("2025-03-01");
  });
});

describe("scheduler invariants", () => {
  const budgets = [15, 30, 45, 60, 90];

  it("preserves total duration for the demo playlist across budgets", () => {
    const expectedTotal = DEMO_PLAYLIST_SOURCE.videos.reduce(
      (sum, v) => sum + v.durationSeconds,
      0
    );

    for (const budget of budgets) {
      const plan = generateStudyPlan(DEMO_PLAYLIST_SOURCE, budget, "2026-11-26");
      const actualTotal = plan.days.reduce(
        (sum, day) =>
          sum + day.items.reduce((s, item) => s + item.durationSeconds, 0),
        0
      );
      expect(actualTotal).toBe(expectedTotal);

      for (const day of plan.days) {
        const daySum = day.items.reduce((s, i) => s + i.durationSeconds, 0);
        expect(day.totalSeconds).toBe(daySum);
      }
    }
  });

  it("preserves video order and contiguous chunk ranges", () => {
    const videos = [
      makeVideo("vid1", 600),
      makeVideo("vid2", 5400), // 90m -> chunked on 30m budget
      makeVideo("vid3", 900),
      makeVideo("vid4", 4200, [
        { title: "Part A", startSeconds: 0, endSeconds: 1200 },
        { title: "Part B", startSeconds: 1200, endSeconds: 2600 },
        { title: "Part C", startSeconds: 2600, endSeconds: 4200 },
      ]),
    ];

    const plan = generateStudyPlan(makeSource(videos), 30, "2026-11-26");
    const flat = plan.days.flatMap((d) => d.items);

    // Distinct video IDs appear in exact input order (deduping consecutive chunks)
    const seenOrder: string[] = [];
    for (const item of flat) {
      if (seenOrder[seenOrder.length - 1] !== item.videoId) {
        seenOrder.push(item.videoId);
      }
    }
    expect(seenOrder).toEqual(["vid1", "vid2", "vid3", "vid4"]);

    // For each video, chunks start at 0, are contiguous, and end at video.durationSeconds
    for (const video of videos) {
      const items = flat.filter((i) => i.videoId === video.videoId);
      expect(items.length).toBeGreaterThan(0);
      expect(items[0].startSeconds).toBe(0);
      for (let i = 1; i < items.length; i++) {
        expect(items[i].startSeconds).toBe(items[i - 1].endSeconds);
      }
      expect(items[items.length - 1].endSeconds).toBe(video.durationSeconds);
    }
  });

  it("ensures no item and no day exceeds 115% of daily budget (including boundary durations)", () => {
    const budgetMinutes = 30;
    const budgetSeconds = budgetMinutes * 60; // 1800s
    const maxAllowed = budgetSeconds * 1.15; // 2070s

    // Test tricky multipliers around half-integers (e.g. 2.49x, 3.49x) where Math.round under-splits
    const testDurations = [
      Math.floor(budgetSeconds * 1.16), // just above tolerance
      Math.floor(budgetSeconds * 1.49),
      Math.floor(budgetSeconds * 2.49), // 4482s -> 2 chunks would be 2241s > 2070s!
      Math.floor(budgetSeconds * 3.49), // 6282s -> 3 chunks would be 2094s > 2070s!
      Math.floor(budgetSeconds * 4.49),
      7200,
    ];

    for (const duration of testDurations) {
      const video = makeVideo(`v_${duration}`, duration);
      const items = expandVideoToStudyItems(video, budgetMinutes);

      // Total duration preserved
      const sum = items.reduce((s, i) => s + i.durationSeconds, 0);
      expect(sum).toBe(duration);

      // No single chunk exceeds maxAllowed
      for (const item of items) {
        expect(item.durationSeconds).toBeLessThanOrEqual(maxAllowed);
      }

      // No day exceeds maxAllowed
      const days = bucketItemsIntoDays(items, budgetMinutes, "2026-11-26");
      for (const day of days) {
        expect(day.totalSeconds).toBeLessThanOrEqual(maxAllowed);
      }
    }
  });

  it("ensures oversized single chapters also obey the 115% max allowed cap", () => {
    const budgetMinutes = 30;
    const budgetSeconds = budgetMinutes * 60;
    const maxAllowed = budgetSeconds * 1.15;

    const video = makeVideo("ch_big", 5000, [
      { title: "Intro", startSeconds: 0, endSeconds: 518 },
      { title: "Giant Chapter", startSeconds: 518, endSeconds: 5000 }, // 4482s = 2.49x budget
    ]);

    const items = expandVideoToStudyItems(video, budgetMinutes);
    expect(items.reduce((s, i) => s + i.durationSeconds, 0)).toBe(5000);
    for (const item of items) {
      expect(item.durationSeconds).toBeLessThanOrEqual(maxAllowed);
    }
  });
});

describe("rescheduleRemaining", () => {
  function buildSamplePlan(): StudyPlan {
    const videos = [
      makeVideo("v1", 900), // 15m
      makeVideo("v2", 900), // 15m  -> Day 1 (30m)
      makeVideo("v3", 1200), // 20m
      makeVideo("v4", 600), // 10m -> Day 2 (30m)
      makeVideo("v5", 1500), // 25m -> Day 3 (25m)
    ];
    return generateStudyPlan(makeSource(videos), 30, "2026-11-20");
  }

  it("never moves completed items and redistributes remaining items in order from fromDate", () => {
    const plan = buildSamplePlan();
    // Mark v1 (Day 1) and v3 (Day 2) complete; leave v2, v4, v5 incomplete
    const modified: StudyPlan = {
      ...plan,
      days: plan.days.map((day) => ({
        ...day,
        items: day.items.map((item) =>
          item.videoId === "v1" || item.videoId === "v3"
            ? { ...item, completed: true }
            : item
        ),
      })),
    };

    const rescheduled = rescheduleRemaining(modified, "2026-11-26");

    // Completed items stay on their exact original dates
    const v1Day = rescheduled.days.find((d) =>
      d.items.some((i) => i.videoId === "v1")
    );
    const v3Day = rescheduled.days.find((d) =>
      d.items.some((i) => i.videoId === "v3")
    );
    expect(v1Day?.date).toBe("2026-11-20");
    expect(v3Day?.date).toBe("2026-11-21");
    expect(v1Day?.items.every((i) => i.completed)).toBe(true);
    expect(v3Day?.items.every((i) => i.completed)).toBe(true);

    // Remaining items keep their relative order and start on fromDate
    const remaining = rescheduled.days
      .flatMap((d) => d.items)
      .filter((i) => !i.completed);
    expect(remaining.map((i) => i.videoId)).toEqual(["v2", "v4", "v5"]);

    const firstTodoDay = rescheduled.days.find((d) =>
      d.items.some((i) => !i.completed)
    );
    expect(firstTodoDay?.date).toBe("2026-11-26");

    // Total duration preserved
    const origTotal = getPlanStats(modified).totalSeconds;
    const nextTotal = getPlanStats(rescheduled).totalSeconds;
    expect(nextTotal).toBe(origTotal);

    // Day numbers are contiguous 1..N
    expect(rescheduled.days.map((d) => d.dayNumber)).toEqual(
      rescheduled.days.map((_, idx) => idx + 1)
    );
  });

  it("returns plan days unchanged when all items are already completed", () => {
    const plan = buildSamplePlan();
    const allDone: StudyPlan = {
      ...plan,
      days: plan.days.map((d) => ({
        ...d,
        items: d.items.map((i) => ({ ...i, completed: true })),
      })),
    };

    const rescheduled = rescheduleRemaining(allDone, "2026-11-26");
    expect(rescheduled.days).toEqual(allDone.days);
  });

  it("handles rescheduling when zero items are completed", () => {
    const plan = buildSamplePlan();
    const rescheduled = rescheduleRemaining(plan, "2026-11-26");
    expect(rescheduled.days[0].date).toBe("2026-11-26");
    expect(rescheduled.days.flatMap((d) => d.items).map((i) => i.videoId)).toEqual([
      "v1",
      "v2",
      "v3",
      "v4",
      "v5",
    ]);
  });
});

describe("edge cases & stats", () => {
  it("clamps daily budget to [5, 720] and handles empty video list", () => {
    const low = generateStudyPlan(makeSource([]), 1, "2026-11-26");
    expect(low.dailyBudgetMinutes).toBe(5);
    expect(low.days).toEqual([]);

    const high = generateStudyPlan(makeSource([]), 9999, "2026-11-26");
    expect(high.dailyBudgetMinutes).toBe(720);
  });

  it("computes accurate plan stats", () => {
    const plan = generateStudyPlan(
      makeSource([makeVideo("a", 600), makeVideo("b", 1200)]),
      60,
      "2026-11-26"
    );
    expect(getPlanStats(plan)).toEqual({
      totalItems: 2,
      completedItems: 0,
      totalSeconds: 1800,
      remainingSeconds: 1800,
      progressPercent: 0,
    });

    plan.days[0].items[0].completed = true;
    expect(getPlanStats(plan)).toEqual({
      totalItems: 2,
      completedItems: 1,
      totalSeconds: 1800,
      remainingSeconds: 1200,
      progressPercent: 50,
    });
  });
});
