import type { StudyPlan } from "@/types";

const STORAGE_KEY = "yt_study_planner_plans_v1";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getPlans(): StudyPlan[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as StudyPlan[];
  } catch {
    return [];
  }
}

export function getPlanById(id: string): StudyPlan | null {
  const plans = getPlans();
  return plans.find((p) => p.id === id) ?? null;
}

export function savePlan(plan: StudyPlan): void {
  if (!isBrowser()) return;
  const plans = getPlans();
  const idx = plans.findIndex((p) => p.id === plan.id);
  const updated: StudyPlan = {
    ...plan,
    updatedAt: new Date().toISOString(),
  };

  if (idx >= 0) {
    plans[idx] = updated;
  } else {
    plans.unshift(updated);
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(plans));
}

export function deletePlan(id: string): void {
  if (!isBrowser()) return;
  const plans = getPlans().filter((p) => p.id !== id);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(plans));
}

export function exportPlanToJson(plan: StudyPlan): string {
  return JSON.stringify(plan, null, 2);
}

/**
 * Validates and imports a StudyPlan from a JSON string.
 * Assigns a fresh ID if one collides with an existing plan or if missing.
 */
export function parseImportedPlan(jsonString: string): StudyPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error("Invalid JSON file. Please select a valid exported study plan.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid study plan format.");
  }

  const candidate = parsed as Partial<StudyPlan>;
  if (
    typeof candidate.title !== "string" ||
    !Array.isArray(candidate.days) ||
    typeof candidate.dailyBudgetMinutes !== "number"
  ) {
    throw new Error(
      "This JSON file does not match the StudyPlan schema (missing title, days, or dailyBudgetMinutes)."
    );
  }

  const now = new Date().toISOString();
  const plan: StudyPlan = {
    id:
      typeof candidate.id === "string" && candidate.id.trim()
        ? candidate.id
        : `plan_${Math.random().toString(36).slice(2, 10)}`,
    title: candidate.title,
    sourceType: candidate.sourceType === "video" ? "video" : "playlist",
    sourceUrl: typeof candidate.sourceUrl === "string" ? candidate.sourceUrl : "",
    thumbnailUrl: candidate.thumbnailUrl,
    dailyBudgetMinutes: Math.max(5, Math.round(candidate.dailyBudgetMinutes)),
    startDate:
      typeof candidate.startDate === "string"
        ? candidate.startDate
        : now.slice(0, 10),
    createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : now,
    updatedAt: now,
    days: candidate.days,
    notes:
      candidate.notes && typeof candidate.notes === "object"
        ? candidate.notes
        : {},
    lastSelectedItemId: candidate.lastSelectedItemId,
  };

  return plan;
}
