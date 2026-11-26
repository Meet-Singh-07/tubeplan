import { describe, expect, it } from "vitest";
import { exportPlanToJson, parseImportedPlan } from "./storage";
import { generateStudyPlan } from "./scheduler";
import { DEMO_PLAYLIST_SOURCE } from "./demo-data";

describe("storage JSON export/import", () => {
  it("round-trips a valid StudyPlan through export and import", () => {
    const original = generateStudyPlan(DEMO_PLAYLIST_SOURCE, 30, "2026-11-26");
    const json = exportPlanToJson(original);
    const imported = parseImportedPlan(json);

    expect(imported.id).toBe(original.id);
    expect(imported.title).toBe(original.title);
    expect(imported.dailyBudgetMinutes).toBe(original.dailyBudgetMinutes);
    expect(imported.days).toEqual(original.days);
  });

  it("rejects malformed JSON and missing required fields", () => {
    expect(() => parseImportedPlan("{bad json")).toThrow(/Invalid JSON/i);
    expect(() => parseImportedPlan("null")).toThrow(/Invalid study plan/i);
    expect(() =>
      parseImportedPlan(JSON.stringify({ title: "No days" }))
    ).toThrow(/StudyPlan schema/i);
  });

  it("fills defaults when optional fields or id are missing", () => {
    const imported = parseImportedPlan(
      JSON.stringify({
        title: "Minimal Plan",
        days: [],
        dailyBudgetMinutes: 2, // below min 5
      })
    );
    expect(imported.id).toMatch(/^plan_/);
    expect(imported.dailyBudgetMinutes).toBe(5);
    expect(imported.sourceType).toBe("playlist");
    expect(imported.notes).toEqual({});
  });
});
