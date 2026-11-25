"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
  SkipForward,
  Upload,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import {
  formatShortDate,
  getPlanStats,
  getTodayIsoDate,
  rescheduleRemaining,
} from "@/lib/scheduler";
import {
  exportPlanToJson,
  getPlanById,
  parseImportedPlan,
  savePlan,
} from "@/lib/storage";
import {
  formatDurationHuman,
  formatRemainingDuration,
  formatTimestamp,
} from "@/lib/youtube";
import type { StudyItem, StudyPlan } from "@/types";

interface WorkspaceClientProps {
  planId: string;
}

export function WorkspaceClient({ planId }: WorkspaceClientProps) {
  const router = useRouter();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [plan, setPlan] = useState<StudyPlan | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [collapsedDays, setCollapsedDays] = useState<Record<number, boolean>>(
    {}
  );
  const [toast, setToast] = useState<{
    message: string;
    tone?: "success" | "error";
  } | null>(null);
  const [noteSaveState, setNoteSaveState] = useState<"idle" | "saved">("idle");

  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const showToast = (
    message: string,
    tone: "success" | "error" = "success"
  ) => {
    setToast({ message, tone });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Load plan from localStorage
  useEffect(() => {
    const loaded = getPlanById(planId);
    if (!loaded) {
      setNotFound(true);
      return;
    }
    setPlan(loaded);

    const flat = loaded.days.flatMap((d) => d.items);
    const initialId =
      (loaded.lastSelectedItemId &&
        flat.some((i) => i.id === loaded.lastSelectedItemId) &&
        loaded.lastSelectedItemId) ||
      flat.find((i) => !i.completed)?.id ||
      flat[0]?.id ||
      null;

    setSelectedItemId(initialId);
  }, [planId]);

  const flatItems = useMemo<StudyItem[]>(() => {
    if (!plan) return [];
    return plan.days.flatMap((d) => d.items);
  }, [plan]);

  const selectedIndex = useMemo(() => {
    if (!selectedItemId) return -1;
    return flatItems.findIndex((i) => i.id === selectedItemId);
  }, [flatItems, selectedItemId]);

  const selectedItem = selectedIndex >= 0 ? flatItems[selectedIndex] : null;
  const stats = useMemo(
    () => (plan ? getPlanStats(plan) : null),
    [plan]
  );

  const updatePlan = (updater: (prev: StudyPlan) => StudyPlan) => {
    setPlan((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      savePlan(next);
      return next;
    });
  };

  const handleSelectItem = (itemId: string) => {
    setSelectedItemId(itemId);
    setNoteSaveState("idle");
    updatePlan((prev) => ({
      ...prev,
      lastSelectedItemId: itemId,
    }));
  };

  const handleToggleComplete = (itemId: string) => {
    updatePlan((prev) => ({
      ...prev,
      days: prev.days.map((day) => ({
        ...day,
        items: day.items.map((item) =>
          item.id === itemId ? { ...item, completed: !item.completed } : item
        ),
      })),
    }));
  };

  const handleMarkCompleteAndNext = () => {
    if (!selectedItem) return;
    const nextItem =
      selectedIndex >= 0 && selectedIndex < flatItems.length - 1
        ? flatItems[selectedIndex + 1]
        : null;

    updatePlan((prev) => ({
      ...prev,
      lastSelectedItemId: nextItem?.id ?? selectedItem.id,
      days: prev.days.map((day) => ({
        ...day,
        items: day.items.map((item) =>
          item.id === selectedItem.id ? { ...item, completed: true } : item
        ),
      })),
    }));

    if (nextItem) {
      setSelectedItemId(nextItem.id);
      setNoteSaveState("idle");
      // Ensure the day containing the next item is expanded
      const targetDay = plan?.days.find((d) =>
        d.items.some((i) => i.id === nextItem.id)
      );
      if (targetDay) {
        setCollapsedDays((prev) => ({ ...prev, [targetDay.dayNumber]: false }));
      }
    } else {
      showToast("All items completed! Great work finishing the plan.");
    }
  };

  const handlePrev = () => {
    if (selectedIndex > 0) {
      handleSelectItem(flatItems[selectedIndex - 1].id);
    }
  };

  const handleNext = () => {
    if (selectedIndex >= 0 && selectedIndex < flatItems.length - 1) {
      handleSelectItem(flatItems[selectedIndex + 1].id);
    }
  };

  const handleNoteChange = (value: string) => {
    if (!selectedItem) return;
    const videoId = selectedItem.videoId;
    updatePlan((prev) => ({
      ...prev,
      notes: {
        ...prev.notes,
        [videoId]: value,
      },
    }));
    setNoteSaveState("saved");
  };

  const handleReschedule = () => {
    if (!plan) return;
    const remainingCount = flatItems.filter((i) => !i.completed).length;
    if (remainingCount === 0) {
      showToast("Everything is already completed — nothing to reschedule!");
      return;
    }
    const today = getTodayIsoDate();
    updatePlan((prev) => rescheduleRemaining(prev, today));
    setCollapsedDays({});
    showToast(
      `Rescheduled ${remainingCount} remaining ${
        remainingCount === 1 ? "item" : "items"
      } starting today (${formatShortDate(today)}).`
    );
  };

  const handleExportJson = () => {
    if (!plan) return;
    const json = exportPlanToJson(plan);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const slug = plan.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 40);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug || "study-plan"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Study plan exported as JSON.");
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedPlan(text);
      savePlan(imported);
      showToast(`Imported "${imported.title}".`);
      if (imported.id === planId) {
        setPlan(imported);
      } else {
        router.push(`/plan/${imported.id}`);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "Failed to import JSON.",
        "error"
      );
    } finally {
      if (importInputRef.current) {
        importInputRef.current.value = "";
      }
    }
  };

  const toggleDayCollapse = (dayNumber: number) => {
    setCollapsedDays((prev) => ({
      ...prev,
      [dayNumber]: !prev[dayNumber],
    }));
  };

  if (notFound) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 text-center dark:bg-zinc-950">
        <div className="max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Study plan not found
          </h1>
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
            This plan may have been deleted or created on a different browser.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-700"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Home</span>
          </Link>
        </div>
      </div>
    );
  }

  if (!plan || !stats) {
    return (
      <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950">
        <div className="h-16 animate-pulse border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900" />
        <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 p-6 lg:grid-cols-12">
          <div className="h-[70vh] animate-pulse rounded-2xl bg-zinc-200/70 lg:col-span-4 dark:bg-zinc-800/60" />
          <div className="h-[70vh] animate-pulse rounded-2xl bg-zinc-200/70 lg:col-span-8 dark:bg-zinc-800/60" />
        </div>
      </div>
    );
  }

  const embedUrl = selectedItem
    ? `https://www.youtube.com/embed/${selectedItem.videoId}?rel=0&modestbranding=1&start=${Math.floor(
        selectedItem.startSeconds
      )}${
        selectedItem.endSeconds > selectedItem.startSeconds
          ? `&end=${Math.floor(selectedItem.endSeconds)}`
          : ""
      }`
    : null;

  const currentNote = selectedItem
    ? plan.notes[selectedItem.videoId] ?? ""
    : "";

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 lg:h-screen lg:overflow-hidden dark:bg-zinc-950">
      {/* Top Header Bar */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-zinc-200 bg-white/90 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/90">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Left: Back + Title + Progress */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Link
              href="/"
              aria-label="Back to Home"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>

            <div className="min-w-0 flex-1">
              <h1 className="truncate text-sm font-semibold text-zinc-900 sm:text-base dark:text-zinc-100">
                {plan.title}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-200 sm:w-36 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-300 dark:bg-indigo-500"
                    style={{ width: `${stats.progressPercent}%` }}
                  />
                </div>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  <strong className="font-medium text-zinc-700 dark:text-zinc-200">
                    {stats.completedItems} of {stats.totalItems}
                  </strong>{" "}
                  items completed •{" "}
                  {formatRemainingDuration(stats.remainingSeconds)} remaining
                </span>
              </div>
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReschedule}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50 px-3 text-xs font-medium text-amber-800 transition hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
              title="Keep completed items and reschedule remaining items starting today"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              <span>I Fell Behind</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              title="Export plan as JSON"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Export</span>
            </button>

            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportJson}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              title="Import plan from JSON"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Import</span>
            </button>

            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg transition-all ${
            toast.tone === "error"
              ? "border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
              : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast.message}</span>
        </div>
      )}

      {/* Split-Screen Workspace */}
      <div className="flex flex-1 flex-col lg:flex-row lg:overflow-hidden">
        {/* Left Panel: Scrollable Curriculum */}
        <aside className="order-2 flex flex-col border-t border-zinc-200 bg-white lg:order-1 lg:w-[390px] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-t-0 xl:w-[420px] dark:border-zinc-800 dark:bg-zinc-900/50">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-100 bg-white/95 px-4 py-3 backdrop-blur-sm dark:border-zinc-800/80 dark:bg-zinc-900/95">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Study Curriculum
            </span>
            <span className="text-xs text-zinc-400 dark:text-zinc-500">
              {plan.days.length} {plan.days.length === 1 ? "day" : "days"} •{" "}
              {plan.dailyBudgetMinutes}m/day
            </span>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {plan.days.map((day) => {
              const isToday = day.date === todayIso;
              const isCollapsed = !!collapsedDays[day.dayNumber];
              const dayDoneCount = day.items.filter((i) => i.completed).length;
              const allDayDone =
                day.items.length > 0 && dayDoneCount === day.items.length;

              return (
                <div
                  key={`${day.dayNumber}-${day.date}`}
                  className={
                    isToday
                      ? "bg-indigo-50/40 dark:bg-indigo-500/[0.04]"
                      : undefined
                  }
                >
                  {/* Day Header */}
                  <button
                    type="button"
                    onClick={() => toggleDayCollapse(day.dayNumber)}
                    className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                          isCollapsed ? "-rotate-90" : ""
                        }`}
                      />
                      <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Day {day.dayNumber} • {formatShortDate(day.date)} •{" "}
                        <span className="font-normal text-zinc-500 dark:text-zinc-400">
                          {formatDurationHuman(day.totalSeconds)}
                        </span>
                      </span>
                      {isToday && (
                        <span className="shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                          Today
                        </span>
                      )}
                    </div>

                    <span
                      className={`shrink-0 text-[11px] font-medium ${
                        allDayDone
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-zinc-400 dark:text-zinc-500"
                      }`}
                    >
                      {dayDoneCount}/{day.items.length}
                    </span>
                  </button>

                  {/* Day Items */}
                  {!isCollapsed && (
                    <ul className="space-y-0.5 px-2 pb-2.5">
                      {day.items.map((item) => {
                        const isActive = item.id === selectedItemId;
                        return (
                          <li key={item.id}>
                            <div
                              className={`group flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition ${
                                isActive
                                  ? "bg-indigo-50 ring-1 ring-indigo-200 dark:bg-indigo-500/15 dark:ring-indigo-500/30"
                                  : "hover:bg-zinc-100/80 dark:hover:bg-zinc-800/50"
                              }`}
                            >
                              {/* Checkbox */}
                              <button
                                type="button"
                                onClick={() => handleToggleComplete(item.id)}
                                aria-label={
                                  item.completed
                                    ? `Mark "${item.title}" incomplete`
                                    : `Mark "${item.title}" complete`
                                }
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                                  item.completed
                                    ? "border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500"
                                    : "border-zinc-300 bg-white hover:border-indigo-500 dark:border-zinc-600 dark:bg-zinc-900 dark:hover:border-indigo-400"
                                }`}
                              >
                                {item.completed && (
                                  <Check className="h-3 w-3 stroke-[3]" />
                                )}
                              </button>

                              {/* Selectable Title & Meta */}
                              <button
                                type="button"
                                onClick={() => handleSelectItem(item.id)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <p
                                  className={`line-clamp-2 text-xs leading-snug ${
                                    item.completed
                                      ? "text-zinc-400 line-through dark:text-zinc-500"
                                      : isActive
                                        ? "font-semibold text-indigo-950 dark:text-indigo-100"
                                        : "font-medium text-zinc-800 dark:text-zinc-200"
                                  }`}
                                >
                                  {item.title}
                                </p>

                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                  {item.isChunk ? (
                                    <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                                      <Layers className="h-2.5 w-2.5" />
                                      {formatTimestamp(item.startSeconds)} –{" "}
                                      {formatTimestamp(item.endSeconds)}
                                    </span>
                                  ) : (
                                    <span>
                                      {formatDurationHuman(item.durationSeconds)}
                                    </span>
                                  )}
                                  {plan.notes[item.videoId]?.trim() && (
                                    <span className="inline-flex items-center gap-0.5 text-indigo-500 dark:text-indigo-400">
                                      <FileText className="h-2.5 w-2.5" />
                                      Note
                                    </span>
                                  )}
                                </div>
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Panel: Distraction-Free Player & Scratchpad */}
        <main className="order-1 flex-1 overflow-y-auto p-4 sm:p-6 lg:order-2">
          {selectedItem && embedUrl ? (
            <div className="mx-auto max-w-4xl space-y-5">
              {/* Video Player Container */}
              <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-black shadow-sm dark:border-zinc-800">
                <div className="relative aspect-video w-full">
                  <iframe
                    key={`${selectedItem.id}-${selectedItem.startSeconds}-${selectedItem.endSeconds}`}
                    src={embedUrl}
                    title={selectedItem.title}
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
              </div>

              {/* Current Video Meta & Controls */}
              <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedItem.isChunk && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                        Part {selectedItem.chunkIndex} of{" "}
                        {selectedItem.totalChunks} •{" "}
                        {formatTimestamp(selectedItem.startSeconds)} –{" "}
                        {formatTimestamp(selectedItem.endSeconds)}
                      </span>
                    )}
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">
                      {selectedItem.channelTitle} •{" "}
                      {formatDurationHuman(selectedItem.durationSeconds)}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-base font-semibold text-zinc-900 sm:text-lg dark:text-zinc-100">
                    {selectedItem.title}
                  </h2>
                </div>

                {/* Navigation & Complete Buttons */}
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-700 dark:bg-zinc-800/70">
                    <button
                      type="button"
                      onClick={handlePrev}
                      disabled={selectedIndex <= 0}
                      aria-label="Previous item"
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-white hover:shadow-xs disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-700"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      disabled={selectedIndex >= flatItems.length - 1}
                      aria-label="Next item"
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-white hover:shadow-xs disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-700"
                    >
                      <span>Next</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleMarkCompleteAndNext}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    <span>
                      {selectedIndex >= flatItems.length - 1
                        ? "Mark Complete"
                        : "Mark Complete & Play Next"}
                    </span>
                  </button>
                </div>
              </div>

              {/* Scratchpad / Notes */}
              <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
                <div className="mb-2.5 flex items-center justify-between">
                  <label
                    htmlFor="video-scratchpad"
                    className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Scratchpad &amp; Notes</span>
                  </label>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    {noteSaveState === "saved"
                      ? "Saved to browser"
                      : "Auto-saves per video"}
                  </span>
                </div>
                <textarea
                  id="video-scratchpad"
                  rows={5}
                  value={currentNote}
                  onChange={(e) => handleNoteChange(e.target.value)}
                  placeholder="Jot down key takeaways, timestamps, code snippets, or questions for this video..."
                  className="w-full resize-y rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-800 placeholder-zinc-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700/80 dark:bg-zinc-950/70 dark:text-zinc-200 dark:placeholder-zinc-500 dark:focus:border-indigo-400 dark:focus:bg-zinc-900"
                />
              </div>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-2xl border border-dashed border-zinc-300 text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              Select an item from the curriculum to start studying.
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
