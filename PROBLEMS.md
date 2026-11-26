# TubePlan Problems & Debugging Log

Every real bug, failure, or unexpected behavior encountered while building TubePlan, recorded as it happens.

## [Phase 0] Codebase Audit & Architecture Baseline

Nothing went wrong in Phase 0. `npm run typecheck` passed cleanly on the baseline repo.

*(Note: During static review we spotted three suspected edge cases in `lib/scheduler.ts` and `lib/storage.ts`—documented in `ARCHITECTURE.md`—which we will test and verify in Phase 1.)*

## [Phase 1] `splitRangeEvenly` Violated the 115% Max-Item Invariant

- **Symptom:** Two Vitest invariant tests in `lib/scheduler.test.ts` failed immediately on the first run: for a 30-minute budget (`1800s`, max allowed `2070s`), a `4482s` (`2.49×` budget) video—and a `4482s` single chapter—were split into 2 chunks of `2241s`, exceeding the `2070s` cap (`AssertionError: expected 2241 to be less than or equal to 2070`).
- **What we first assumed:** That `Math.round(duration / targetSeconds)` was just slightly off by a few seconds due to integer division remainder.
- **Root cause:** Two compounding bugs in `splitRangeEvenly` (`lib/scheduler.ts`):
  1. Using `Math.round(duration / targetSeconds)` rounds `2.49` down to `2` chunks, producing chunks up to `1.25 × budget` (25% overflow instead of the 15% cap).
  2. Dumping the entire division remainder (`duration % chunkCount`) onto the final chunk could also push the last chunk past `maxAllowed` on exact boundary durations.
- **Fix:** Computed `maxAllowed = Math.floor(targetSeconds * OVERFLOW_TOLERANCE)` and changed `chunkCount` to `Math.max(2, Math.ceil(duration / maxAllowed))`, then distributed the remainder evenly (`+1s` to the first `duration % chunkCount` chunks). Mathematically, `ceil(duration / chunkCount) <= maxAllowed` now holds for every duration while preserving exact total seconds.
- **Lesson:** Write invariant tests on boundary inputs (like `2.49×`, `3.49×`, and `2 × maxAllowed + 1`), not just "nice" round numbers like 60m or 120m. Round numbers hide rounding-direction bugs.
