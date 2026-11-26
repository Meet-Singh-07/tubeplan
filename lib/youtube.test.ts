import { describe, expect, it } from "vitest";
import {
  formatDurationHuman,
  formatRemainingDuration,
  formatTimestamp,
  parseChaptersFromDescription,
  parseIsoDuration,
  parseYouTubeUrl,
} from "./youtube";

describe("parseYouTubeUrl", () => {
  it("parses playlist URLs", () => {
    expect(
      parseYouTubeUrl(
        "https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"
      )
    ).toEqual({
      type: "playlist",
      id: "PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf",
    });

    // watch URL with list= is treated as a playlist
    expect(
      parseYouTubeUrl(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf"
      )
    ).toEqual({
      type: "playlist",
      id: "PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf",
    });
  });

  it("parses single video URLs across formats and subdomains", () => {
    expect(
      parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    ).toEqual({ type: "video", id: "dQw4w9WgXcQ" });

    expect(parseYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?t=42")).toEqual({
      type: "video",
      id: "dQw4w9WgXcQ",
    });

    expect(parseYouTubeUrl("m.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({
      type: "video",
      id: "dQw4w9WgXcQ",
    });

    expect(
      parseYouTubeUrl("https://music.youtube.com/watch?v=dQw4w9WgXcQ")
    ).toEqual({ type: "video", id: "dQw4w9WgXcQ" });

    expect(
      parseYouTubeUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ")
    ).toEqual({ type: "video", id: "dQw4w9WgXcQ" });

    expect(
      parseYouTubeUrl("https://www.youtube.com/embed/dQw4w9WgXcQ")
    ).toEqual({ type: "video", id: "dQw4w9WgXcQ" });

    expect(
      parseYouTubeUrl("https://www.youtube.com/live/dQw4w9WgXcQ")
    ).toEqual({ type: "video", id: "dQw4w9WgXcQ" });
  });

  it("rejects invalid or non-YouTube URLs", () => {
    expect(parseYouTubeUrl("")).toBeNull();
    expect(parseYouTubeUrl("not a url")).toBeNull();
    expect(parseYouTubeUrl("https://vimeo.com/123456789")).toBeNull();
    expect(parseYouTubeUrl("https://evil-youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=short")).toBeNull();
    expect(parseYouTubeUrl("https://www.youtube.com/playlist?list=short")).toBeNull();
  });
});

describe("parseIsoDuration", () => {
  it("parses standard ISO 8601 YouTube durations", () => {
    expect(parseIsoDuration("PT1H15M30S")).toBe(4530);
    expect(parseIsoDuration("PT45M")).toBe(2700);
    expect(parseIsoDuration("PT59S")).toBe(59);
    expect(parseIsoDuration("P1DT2H")).toBe(86400 + 7200);
    expect(parseIsoDuration("PT0S")).toBe(0);
  });

  it("returns 0 for empty or invalid strings", () => {
    expect(parseIsoDuration("")).toBe(0);
    expect(parseIsoDuration("invalid")).toBe(0);
    expect(parseIsoDuration("12:34")).toBe(0);
  });
});

describe("parseChaptersFromDescription", () => {
  it("parses leading and hour-format timestamps contiguously", () => {
    const desc = `
00:00 Intro
10:30 - Core Concepts
1:05:00 Deep Dive
`;
    const chapters = parseChaptersFromDescription(desc, 4500);
    expect(chapters).toEqual([
      { title: "Intro", startSeconds: 0, endSeconds: 630 },
      { title: "Core Concepts", startSeconds: 630, endSeconds: 3900 },
      { title: "Deep Dive", startSeconds: 3900, endSeconds: 4500 },
    ]);
  });

  it("parses bracketed and trailing timestamps", () => {
    const desc = `
(00:00) Welcome
Setup [05:00]
Wrap Up 12:30
`;
    const chapters = parseChaptersFromDescription(desc, 1000);
    expect(chapters).toEqual([
      { title: "Welcome", startSeconds: 0, endSeconds: 300 },
      { title: "Setup", startSeconds: 300, endSeconds: 750 },
      { title: "Wrap Up", startSeconds: 750, endSeconds: 1000 },
    ]);
  });

  it("snaps first chapter <= 30s to 0 and prepends Introduction if > 30s", () => {
    const snap = parseChaptersFromDescription("0:15 Start\n5:00 Next", 600);
    expect(snap[0]).toEqual({ title: "Start", startSeconds: 0, endSeconds: 300 });

    const prepend = parseChaptersFromDescription("1:00 Main\n5:00 Next", 600);
    expect(prepend[0]).toEqual({
      title: "Introduction",
      startSeconds: 0,
      endSeconds: 60,
    });
    expect(prepend[1]).toEqual({
      title: "Main",
      startSeconds: 60,
      endSeconds: 300,
    });
  });

  it("returns [] when fewer than 2 valid strictly increasing chapters exist", () => {
    expect(parseChaptersFromDescription("00:00 Only One", 600)).toEqual([]);
    expect(parseChaptersFromDescription("No timestamps here", 600)).toEqual([]);
    expect(
      parseChaptersFromDescription("05:00 First\n02:00 Earlier", 600)
    ).toEqual([]);
    expect(parseChaptersFromDescription("00:00 A\n05:00 B", 0)).toEqual([]);
  });

  it("skips invalid timestamps (>= 60m/s or >= totalDuration)", () => {
    const desc = `
00:00 Start
00:75 Invalid Seconds
05:00 Valid Mid
20:00 Beyond End
`;
    const chapters = parseChaptersFromDescription(desc, 600);
    expect(chapters).toEqual([
      { title: "Start", startSeconds: 0, endSeconds: 300 },
      { title: "Valid Mid", startSeconds: 300, endSeconds: 600 },
    ]);
  });
});

describe("time formatters", () => {
  it("formats player timestamps", () => {
    expect(formatTimestamp(0)).toBe("0:00");
    expect(formatTimestamp(65)).toBe("1:05");
    expect(formatTimestamp(3661)).toBe("1:01:01");
    expect(formatTimestamp(-10)).toBe("0:00");
  });

  it("formats human durations", () => {
    expect(formatDurationHuman(20)).toBe("< 1 min");
    expect(formatDurationHuman(60)).toBe("1 min");
    expect(formatDurationHuman(3600)).toBe("1h");
    expect(formatDurationHuman(4500)).toBe("1h 15m");
  });

  it("formats remaining durations", () => {
    expect(formatRemainingDuration(0)).toBe("0m");
    expect(formatRemainingDuration(15)).toBe("1m");
    expect(formatRemainingDuration(3600)).toBe("1h 0m");
    expect(formatRemainingDuration(4500)).toBe("1h 15m");
  });
});
