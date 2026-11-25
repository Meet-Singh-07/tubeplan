"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  Clock,
  Link2,
  Play,
  Sparkles,
  Trash2,
  Upload,
  Youtube,
} from "lucide-react";
import { ThemeToggle } from "./ThemeToggle";
import { DEMO_PLAYLIST_SOURCE } from "@/lib/demo-data";
import {
  generateStudyPlan,
  getPlanStats,
  getTodayIsoDate,
} from "@/lib/scheduler";
import {
  deletePlan,
  getPlans,
  parseImportedPlan,
  savePlan,
} from "@/lib/storage";
import { formatRemainingDuration, parseYouTubeUrl } from "@/lib/youtube";
import type { StudyPlan, YouTubeApiError, YouTubeSource } from "@/types";

const BUDGET_PRESETS = [15, 30, 45, 60, 90, 120] as const;

export function HomeClient() {
  const router = useRouter();
  const importInputRef = useRef<HTMLInputElement>(null);

  const [url, setUrl] = useState("");
  const [dailyBudgetMinutes, setDailyBudgetMinutes] = useState<number>(30);
  const [customBudget, setCustomBudget] = useState<string>("");
  const [startDate, setStartDate] = useState<string>(() => getTodayIsoDate());

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPlans, setSavedPlans] = useState<StudyPlan[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setSavedPlans(getPlans());
    setStartDate(getTodayIsoDate());
    setHydrated(true);
  }, []);

  const effectiveBudget =
    customBudget.trim() !== ""
      ? Math.max(5, Math.min(720, parseInt(customBudget, 10) || 30))
      : dailyBudgetMinutes;

  const handleSelectPreset = (minutes: number) => {
    setDailyBudgetMinutes(minutes);
    setCustomBudget("");
  };

  const handleCustomBudgetChange = (val: string) => {
    const cleaned = val.replace(/[^\d]/g, "").slice(0, 3);
    setCustomBudget(cleaned);
    const num = parseInt(cleaned, 10);
    if (!Number.isNaN(num) && num >= 5) {
      setDailyBudgetMinutes(Math.min(720, num));
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = url.trim();
    if (!trimmed) {
      setError("Please paste a YouTube playlist or video URL first.");
      return;
    }

    const parsed = parseYouTubeUrl(trimmed);
    if (!parsed) {
      setError(
        "Invalid YouTube URL. Paste a playlist link (youtube.com/playlist?list=...) or video link (youtube.com/watch?v=... or youtu.be/...)."
      );
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch("/api/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });

      const data = (await res.json()) as YouTubeSource | YouTubeApiError;

      if (!res.ok || "error" in data) {
        const msg =
          "error" in data
            ? data.error
            : "Something went wrong fetching from YouTube.";
        setError(msg);
        setIsLoading(false);
        return;
      }

      const plan = generateStudyPlan(data, effectiveBudget, startDate);
      savePlan(plan);
      router.push(`/plan/${plan.id}`);
    } catch {
      setError(
        "Network error while contacting the YouTube API route. Please check your connection and try again."
      );
      setIsLoading(false);
    }
  };

  const handleTryDemo = () => {
    setError(null);
    const plan = generateStudyPlan(
      DEMO_PLAYLIST_SOURCE,
      effectiveBudget,
      startDate
    );
    savePlan(plan);
    router.push(`/plan/${plan.id}`);
  };

  const handleDeletePlan = (id: string) => {
    deletePlan(id);
    setSavedPlans(getPlans());
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    try {
      const text = await file.text();
      const imported = parseImportedPlan(text);
      savePlan(imported);
      setSavedPlans(getPlans());
      router.push(`/plan/${imported.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not import JSON file."
      );
    } finally {
      if (importInputRef.current) {
        importInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950">
      {/* Top Navbar */}
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              TubePlan
            </span>
            <span className="hidden rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 sm:inline-block dark:bg-zinc-800 dark:text-zinc-400">
              Study Scheduler
            </span>
          </div>

          <div className="flex items-center gap-2">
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
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Import JSON</span>
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        {/* Hero Section */}
        <section className="mx-auto max-w-2xl text-center">
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300">
            <Youtube className="h-3.5 w-3.5" />
            <span>Playlists &amp; Long Videos → Day-by-Day Curriculum</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-50">
            Finish every YouTube course you start.
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-zinc-600 sm:text-base dark:text-zinc-400">
            Paste any YouTube playlist or multi-hour lecture. We automatically
            group videos, split long videos by chapter, and build a focused
            daily workspace saved right in your browser.
          </p>
        </section>

        {/* Setup Card */}
        <section className="mx-auto mt-8 max-w-2xl">
          <form
            onSubmit={handleGenerate}
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-6 dark:border-zinc-800 dark:bg-zinc-900/70"
          >
            {/* URL Input */}
            <div>
              <label
                htmlFor="youtube-url"
                className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
              >
                YouTube Playlist or Video URL
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  id="youtube-url"
                  type="text"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="https://www.youtube.com/playlist?list=... or watch?v=..."
                  disabled={isLoading}
                  className="w-full rounded-xl border border-zinc-300 bg-zinc-50 py-3 pl-10 pr-4 text-sm text-zinc-900 placeholder-zinc-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder-zinc-500 dark:focus:border-indigo-400 dark:focus:bg-zinc-900"
                />
              </div>
            </div>

            {/* Budget + Start Date Grid */}
            <div className="mt-5 grid gap-5 sm:grid-cols-12">
              {/* Daily Time Budget */}
              <div className="sm:col-span-8">
                <label className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Daily Time Budget</span>
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {BUDGET_PRESETS.map((preset) => {
                    const active =
                      customBudget === "" && dailyBudgetMinutes === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        disabled={isLoading}
                        onClick={() => handleSelectPreset(preset)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? "bg-indigo-600 text-white shadow-xs"
                            : "border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        }`}
                      >
                        {preset}m
                      </button>
                    );
                  })}
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={customBudget}
                      onChange={(e) => handleCustomBudgetChange(e.target.value)}
                      placeholder="Custom"
                      disabled={isLoading}
                      aria-label="Custom daily minutes"
                      className={`w-20 rounded-lg border px-2.5 py-1.5 pr-6 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${
                        customBudget !== ""
                          ? "border-indigo-500 bg-indigo-50/50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-500/10 dark:text-indigo-200"
                          : "border-zinc-200 bg-zinc-50 text-zinc-700 placeholder-zinc-400 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-200 dark:placeholder-zinc-500"
                      }`}
                    />
                    <span className="pointer-events-none absolute right-2 text-[11px] text-zinc-400">
                      m
                    </span>
                  </div>
                </div>
              </div>

              {/* Start Date */}
              <div className="sm:col-span-4">
                <label
                  htmlFor="start-date"
                  className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Start Date</span>
                </label>
                <input
                  id="start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  disabled={isLoading}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-200 dark:focus:border-indigo-400"
                />
              </div>
            </div>

            {/* Inline Error Banner */}
            {error && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs leading-relaxed text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500 dark:text-red-400" />
                <span>{error}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Fetching Playlist &amp; Scheduling...</span>
                  </>
                ) : (
                  <>
                    <span>Generate Study Plan</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={handleTryDemo}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 hover:text-zinc-900 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Sparkles className="h-4 w-4 text-amber-500" />
                <span>Try Demo Playlist</span>
              </button>
            </div>
          </form>

          {/* Loading Skeleton */}
          {isLoading && (
            <div className="mt-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900/70">
              <div className="flex items-center gap-3">
                <div className="h-10 w-16 animate-pulse rounded-lg bg-zinc-200 dark:bg-zinc-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
                  <div className="h-3 w-1/3 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
                </div>
              </div>
              <div className="mt-4 space-y-2.5">
                <div className="h-9 w-full animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/60" />
                <div className="h-9 w-full animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/60" />
                <div className="h-9 w-5/6 animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/60" />
              </div>
            </div>
          )}
        </section>

        {/* Saved Plans Section */}
        <section className="mx-auto mt-12 max-w-4xl">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Your Saved Plans
            </h2>
            {hydrated && savedPlans.length > 0 && (
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {savedPlans.length}{" "}
                {savedPlans.length === 1 ? "plan" : "plans"} stored locally
              </span>
            )}
          </div>

          {!hydrated ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="h-36 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/50" />
              <div className="h-36 animate-pulse rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/50" />
            </div>
          ) : savedPlans.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900/30">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No study plans saved yet
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Paste a YouTube link above or click{" "}
                <button
                  type="button"
                  onClick={handleTryDemo}
                  className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-500 dark:text-indigo-400"
                >
                  Try Demo Playlist
                </button>{" "}
                to create your first schedule.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {savedPlans.map((plan) => {
                const stats = getPlanStats(plan);
                return (
                  <div
                    key={plan.id}
                    className="group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs transition hover:border-indigo-300 hover:shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70 dark:hover:border-indigo-500/40"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="line-clamp-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {plan.title}
                        </h3>
                        <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                          {stats.progressPercent}%
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span>
                          {stats.completedItems}/{stats.totalItems} items
                        </span>
                        <span>•</span>
                        <span>
                          {formatRemainingDuration(stats.remainingSeconds)}{" "}
                          remaining
                        </span>
                        <span>•</span>
                        <span>{plan.dailyBudgetMinutes}m/day</span>
                      </div>

                      {/* Progress Bar */}
                      <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-indigo-600 transition-all duration-300 dark:bg-indigo-500"
                          style={{ width: `${stats.progressPercent}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => router.push(`/plan/${plan.id}`)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>
                          {stats.completedItems > 0 ? "Resume" : "Start Plan"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeletePlan(plan.id)}
                        aria-label={`Delete ${plan.title}`}
                        title="Delete plan"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
