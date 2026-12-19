/**
 * suggestions.ts
 *
 * Coach-message + weight-suggestion glue for the live workout page.
 * Wraps `weightEstimationEngine` (quickWeightEstimate / withCalibration) and
 * turns raw exercise-history rows into `ExerciseHistoryData` used for
 * E1RM-anchored suggestions.
 *
 * Lifted verbatim from `page.tsx` (Phase 0.2 decomposition) — logic and copy
 * (including emoji) must not change here without a product decision.
 *
 * Follows the `sessionWrites.ts` convention: plain functions, DB reads take
 * the untyped supabase client boundary internally, everything else is pure.
 */

import { createUntypedClient } from '@/lib/supabase/client';
import {
  quickWeightEstimate,
  quickWeightEstimateWithCalibration,
  type TransferCandidate,
  type WorkingWeightRecommendation,
} from '@/services/weightEstimationEngine';
import {
  bestQualifyingE1RM,
  historySetE1RM,
  type AnchorCandidate,
} from '@/services/suggestionEngine/e1rmAnchor';
import {
  HISTORY_SESSIONS_PER_EXERCISE,
  HISTORY_BLOCK_FETCH_LIMIT,
} from '@/services/suggestionEngine/constants';
import { selectRecentSignalBlocks } from '@/services/suggestionEngine/historyWindow';
import { resolveExerciseStartedAt } from '@/services/sessionContext';
import {
  resolveLegacyLocationAttribution,
  scopeHistorySets,
  softenOtherLocationEstimate,
  type LegacyAttribution,
  type LocatedSet,
  type ProgressionScope,
} from '@/services/progressionScope';
import type { ExerciseType } from '@/types/schema';
import type {
  ExerciseBlockWithExercise,
  ExerciseHistoryData,
  UserContext,
  UserProfileForWeights,
} from './types';
import { now as clockNow } from '@/lib/clock';
import { PR_COMPARABLE_LOAD_FRACTION } from '@/services/livePrDetector';
import { bodyweightBreakdown } from '@/services/setJson';

/**
 * THE anchor-pool eligibility predicate — single source of truth, shared by
 * the anchor/PR pool AND the last-session display (workingSetsOf), so a set
 * can anchor a prescription ONLY if the user can see it in the history card.
 * Non-warmup, plain straight sets only: cluster/myorep/rest-pause/dropset
 * reps are a different scheme and never enter e1RM math.
 */
export function isAnchorEligibleSet(s: {
  is_warmup: boolean;
  set_type: string | null;
}): boolean {
  return !s.is_warmup && (s.set_type ?? 'normal') === 'normal';
}

// Canonical e1RM for a history set (services/shared/e1rm via historySetE1RM).
// NULL means the set supports no e1RM claim (effective reps > 15) — such a
// set never enters the anchor pool and never sets a PR e1RM.
export function calculateE1RM(
  weight: number,
  reps: number,
  rpe: number = 10
): ReturnType<typeof historySetE1RM> {
  return historySetE1RM(weight, reps, rpe);
}

/** Shape of the coach message rendered in the workout page. */
export interface CoachMessage {
  greeting: string;
  overview: string;
  personalizedInsight?: string;
  exerciseNotes: { name: string; reason: string; weightRec?: WorkingWeightRecommendation }[];
  tips: string[];
}

/** Raw set-log row as returned by the exercise-history queries. */
interface HistorySetLogRow {
  weight_kg: number;
  reps: number;
  rpe: number;
  is_warmup: boolean;
  set_number: number | null;
  set_type: string | null;
  logged_at: string;
  /** Location the set was logged at (null = legacy/unknown). */
  location_id?: string | null;
  /**
   * Bodyweight breakdown (JSONB) for bodyweight-exercise sets: weight_kg
   * stores the EFFECTIVE load (BW ± modification), this records how it was
   * composed so displays can say "BW+25" instead of the blended number.
   */
  bodyweight_data?: {
    modification?: 'none' | 'weighted' | 'assisted';
    addedWeightKg?: number;
    assistanceWeightKg?: number;
    userBodyweightKg?: number;
    _needsReview?: boolean;
  } | null;
}

/** Raw exercise_blocks row (joined with workout_sessions + set_logs). */
export interface HistoryBlockRow {
  id: string;
  exercise_id: string;
  location_id?: string | null;
  /** User marked this session's equipment as different (segment boundary). */
  equipment_changed?: boolean | null;
  workout_sessions: {
    id: string;
    location_id?: string | null;
    completed_at: string | null;
    /** When the session began — fallback time-of-day when sets carry no stamp. */
    started_at?: string | null;
    state: string;
    user_id: string;
    /** Deload sessions are excluded from suggestions (see computeHistoryFromBlocks). */
    is_deload?: boolean | null;
  } | null;
  set_logs: HistorySetLogRow[] | null;
}

// Re-exported for the page's history query (canonical home:
// services/suggestionEngine/constants — shared with the session build).
export { HISTORY_SESSIONS_PER_EXERCISE, HISTORY_BLOCK_FETCH_LIMIT };

/**
 * Row shape of the per-exercise batched history query: one row per exercise in
 * today's session, with that exercise's own most-recent blocks embedded
 * (each exercise gets its own last-N window — a shared global row cap starved
 * infrequently-trained exercises into a false cold start).
 */
export interface ExerciseHistoryQueryRow {
  id: string;
  exercise_blocks: HistoryBlockRow[] | null;
}

/**
 * Flatten the per-exercise query rows into the flat block list the rest of the
 * pipeline consumes (buildExerciseHistories, buildPerformanceSnapshots). Order
 * within each exercise is preserved (most-recent-first from the query); cross-
 * exercise order is irrelevant — every consumer groups by exercise_id. Pure.
 */
export function flattenExerciseHistoryRows(
  rows: ExerciseHistoryQueryRow[] | null | undefined
): HistoryBlockRow[] {
  const blocks: HistoryBlockRow[] = [];
  for (const row of rows || []) {
    for (const block of row.exercise_blocks || []) {
      blocks.push(block);
    }
  }
  return blocks;
}

/**
 * Per-exercise location-scoping config for the history read. When present, a
 * `local`-scope exercise reads only sets logged at `currentLocationId`; a
 * `global`-scope exercise (or a null location) reads full history. See
 * services/progressionScope.
 */
export interface HistoryScopeConfig {
  scope: ProgressionScope;
  currentLocationId: string | null;
  /** Live machine prescriptions may only use confirmed history at this gym. */
  confirmedOnly?: boolean;
  legacy?: LegacyAttribution;
}

/**
 * Narrow a set of history blocks (for one exercise) to the set logs that the
 * current location's calibration should read, per the progression scope. Drops
 * blocks left with no readable sets. Returns the (possibly softened) flags so
 * the suggestion can be labelled. Pure.
 */
function applyLocationScope(
  historyBlocks: HistoryBlockRow[],
  config: HistoryScopeConfig
): {
  blocks: HistoryBlockRow[];
  estimatedFromOtherLocation: boolean;
  calibrationNote?: string;
} {
  if (config.confirmedOnly && config.scope === 'local' && config.currentLocationId) {
    // Older sets can lack a stamp even when History knows the machine from
    // its block or workout. Never guess a gym from usage or borrow a load.
    const blocks = historyBlocks.map((block) => {
      const inherited = block.location_id ?? block.workout_sessions?.location_id;
      return {
        ...block,
        set_logs: (block.set_logs ?? []).filter((set) =>
          (set.location_id ?? inherited) === config.currentLocationId
        ),
      };
    }).filter((block) => block.set_logs.some((set) => !set.is_warmup));
    return { blocks, estimatedFromOtherLocation: false };
  }

  // Flatten every non-warmup set to a located set keyed by object identity, so
  // the scoping decision maps cleanly back onto the block structure.
  const located: LocatedSet<HistorySetLogRow>[] = [];
  for (const block of historyBlocks) {
    for (const s of block.set_logs ?? []) {
      if (s.is_warmup) continue;
      located.push({ locationId: s.location_id ?? null, set: s });
    }
  }

  const scoped = scopeHistorySets(located, config);
  if (scoped.scope === 'global') {
    return { blocks: historyBlocks, estimatedFromOtherLocation: false };
  }

  const keep = new Set<HistorySetLogRow>(scoped.sets);
  const blocks = historyBlocks
    .map((block) => ({
      ...block,
      set_logs: (block.set_logs ?? []).filter((s) => s.is_warmup || keep.has(s)),
    }))
    .filter((block) => (block.set_logs ?? []).some((s) => !s.is_warmup));

  return {
    blocks,
    estimatedFromOtherLocation: scoped.estimatedFromOtherLocation,
    calibrationNote: scoped.calibrationNote,
  };
}

/**
 * Compute ExerciseHistoryData from a list of history blocks for ONE exercise,
 * ordered most-recent-first. Pure. When `scopeConfig` is provided, the history
 * is first narrowed to the current location's calibration track (rules 4–6).
 */
/**
 * Attach the weight/reps PR baselines to the best-e1RM record: the heaviest
 * weight actually lifted, the most reps/seconds at (>= 95% of) it, and the
 * sets already lifted. The record's own weightKg/reps stay the best-e1RM set
 * (what the history UI shows as "PR").
 */
function withPrBaseline(
  record: ExerciseHistoryData['personalRecord'],
  liftedSets: { weightKg: number; count: number }[]
): ExerciseHistoryData['personalRecord'] {
  if (!record || liftedSets.length === 0) return record;
  const heaviestWeightKg = Math.max(...liftedSets.map((s) => s.weightKg));
  const repsAtHeaviest = Math.max(
    ...liftedSets
      .filter((s) => s.weightKg >= heaviestWeightKg * PR_COMPARABLE_LOAD_FRACTION)
      .map((s) => s.count)
  );
  return { ...record, heaviestWeightKg, repsAtHeaviest, liftedSets };
}

/**
 * Confirmed-only, local scope, nothing confirmed here: the exercise's
 * softened e1RM at other gyms, for the starting-weight guess only. The
 * history itself stays empty (no borrowed PR / progression).
 */
function otherLocationGuess(
  blocks: HistoryBlockRow[],
  scopeConfig: HistoryScopeConfig | undefined,
  exerciseType?: ExerciseType
): Pick<ExerciseHistoryData, 'otherLocationE1RMKg' | 'otherLocationId'> {
  if (!scopeConfig?.confirmedOnly || scopeConfig.scope !== 'local' || !scopeConfig.currentLocationId) {
    return {};
  }
  const everywhere = computeHistoryFromBlocks(blocks, undefined, exerciseType);
  if (!(everywhere.estimatedE1RM > 0)) return {};
  let otherLocationId: string | null = null;
  for (const block of blocks) {
    const set = (block.set_logs ?? []).find((s) => !s.is_warmup);
    if (!set) continue;
    otherLocationId = set.location_id ?? block.location_id ?? block.workout_sessions?.location_id ?? null;
    break;
  }
  return {
    otherLocationE1RMKg: softenOtherLocationEstimate(everywhere.estimatedE1RM, true),
    otherLocationId,
  };
}

function computeHistoryFromBlocks(
  historyBlocks: HistoryBlockRow[],
  scopeConfig?: HistoryScopeConfig,
  exerciseType?: ExerciseType
): ExerciseHistoryData {
  // Duration exercises store seconds in `reps`; feeding those into Epley
  // fabricates an e1RM ~2.5× the load. Their history therefore carries NO
  // e1RM anchor, and the PR is heaviest-load-then-longest-hold instead.
  const isDuration = exerciseType === 'duration_based';
  let estimatedFromOtherLocation = false;
  let calibrationNote: string | undefined;
  let scope: ProgressionScope | undefined;

  // Deload sessions are held light on purpose, so they must not anchor the
  // next session's suggestion or the estimated E1RM / PR: "last session"
  // resolves to the most recent NON-deload session (else next week anchors to
  // deload weights). Drop them before any last-session / best-set logic.
  historyBlocks = historyBlocks.filter((block) => !block.workout_sessions?.is_deload);
  const unscopedBlocks = historyBlocks;

  if (scopeConfig) {
    scope = scopeConfig.scope;
    const scoped = applyLocationScope(historyBlocks, scopeConfig);
    historyBlocks = scoped.blocks;
    estimatedFromOtherLocation = scoped.estimatedFromOtherLocation;
    calibrationNote = scoped.calibrationNote;
  }

  // Other gyms must not spend this gym's ten history slots.
  historyBlocks = selectRecentSignalBlocks(historyBlocks, HISTORY_SESSIONS_PER_EXERCISE);

  // A local-scope exercise with no history at all (all blocks scoped away)
  // degrades to the empty-history shape rather than reading another location.
  if (historyBlocks.length === 0) {
    return {
      lastWorkoutDate: '',
      lastWorkoutStartedAt: null,
      lastWorkoutSets: [],
      priorWorkoutSets: [],
      estimatedE1RM: 0,
      personalRecord: null,
      totalSessions: 0,
      estimableSetCount: 0,
      inestimableSetCount: 0,
      progressionScope: scope,
      estimatedFromOtherLocation: false,
      ...otherLocationGuess(unscopedBlocks, scopeConfig, exerciseType),
    };
  }

  let bestE1RM = 0;
  let personalRecord: ExerciseHistoryData['personalRecord'] = null;
  let totalSessions = 0;
  let estimableSetCount = 0;
  let inestimableSetCount = 0;
  const seenSessions = new Set<string>();
  // Candidates for the prescription anchor: qualifying sets only (see
  // isAnchorEligibleSet), aggregated by bestQualifyingE1RM — the best
  // canonical estimate among the newest sessions. The PR is the undecayed
  // best over the whole window, same eligibility.
  const anchorCandidates: AnchorCandidate[] = [];
  // Every PR-eligible set in the window, as lifted (weight + reps/seconds),
  // including sets beyond the e1RM domain: what the lifter has already done.
  // Feeds the weight/reps PR baselines and the "already lifted" guard
  // (services/livePrDetector) — the best-e1RM set alone is not the heaviest
  // weight or the most reps, and comparing against it called repeats PRs.
  const liftedSets: { weightKg: number; count: number }[] = [];

  // Normal working sets of a block, ordered by set_number — so previousSets[i]
  // maps to that workout's i-th working set (not a dropset/rest-pause or
  // DB-ordering quirk).
  const workingSetsOf = (block: HistoryBlockRow) =>
    (block.set_logs || [])
      .filter(isAnchorEligibleSet)
      .sort((a, b) => (a.set_number ?? 0) - (b.set_number ?? 0))
      .map((s) => ({
        weightKg: s.weight_kg,
        reps: s.reps,
        rpe: s.rpe,
        // Stamped client-side when the set was logged — dates the set within
        // the session (see services/sessionContext).
        loggedAt: s.logged_at,
        // Bodyweight composition for display ("BW+25 × 14" instead of the
        // blended effective load). Migration-backfilled rows flagged
        // _needsReview keep the effective-load display.
        bw: bodyweightBreakdown(s.bodyweight_data),
      }));

  // Get last workout data. "Last workout" = the most recent block that
  // actually HAS working sets — a completed session can contain an empty
  // block for this exercise (skipped that day, or warmups only), and
  // anchoring on it would blank the last-session line / Last Workout card
  // while real history sits one session back. Mirrors the exercise detail
  // sheet (useExerciseDetailHistory), which drops set-less sessions.
  const lastBlock = historyBlocks.find((b) => workingSetsOf(b).length > 0);
  const lastSession = lastBlock?.workout_sessions ?? null;
  const lastSets = lastBlock ? workingSetsOf(lastBlock) : [];

  // When this exercise was actually worked last time: the first working set's
  // stamp, not the session's completion — in a 90-minute session those are very
  // different times, and the card is per-exercise. Feeds the "Last Workout"
  // time-of-day line and the sleep-night lookup (services/sessionContext).
  const lastWorkoutStartedAt = resolveExerciseStartedAt(
    lastSets.map((s) => s.loggedAt),
    lastSession?.started_at,
    lastSession?.completed_at
  );

  // Session BEFORE last (first block from a different session WITH working
  // sets), for the regression path: two consecutive below-floor sessions
  // confirm a decrement.
  const priorBlock = historyBlocks.find(
    (b) =>
      b.workout_sessions &&
      b.workout_sessions.id !== lastSession?.id &&
      workingSetsOf(b).length > 0
  );
  const priorSets = priorBlock ? workingSetsOf(priorBlock) : [];

  // Calculate best E1RM and PR
  historyBlocks.forEach((block) => {
    const session = block.workout_sessions;

    const sets = (block.set_logs || []).filter((s) => !s.is_warmup);
    // A session where nothing was logged for this exercise (skipped, or
    // warmups only) carries no signal — don't count it toward "N sessions"
    // (the exercise detail sheet drops these too), and an all-empty history
    // stays totalSessions === 0 so cold-start mode is earned.
    if (session && sets.length > 0 && !seenSessions.has(session.id)) {
      seenSessions.add(session.id);
      totalSessions++;
    }
    sets.forEach((set) => {
      // Anchor/PR pool = EXACTLY the sets the history UI displays
      // (isAnchorEligibleSet, shared with workingSetsOf): non-warmup,
      // set_type 'normal'. Cluster / myorep / rest-pause / dropset / burnout
      // reps are not commensurable with straight-set reps — no cap fixes
      // that, they must not enter the pool. If a set anchors a prescription,
      // the user must be able to see it in the history card.
      if (!isAnchorEligibleSet(set)) return;
      liftedSets.push({ weightKg: set.weight_kg, count: set.reps });
      if (isDuration) {
        // Duration PR: heaviest load first, longest hold at that load second.
        // No anchor entries — there is no e1RM curve for a timed set.
        if (
          !personalRecord ||
          set.weight_kg > personalRecord.weightKg ||
          (set.weight_kg === personalRecord.weightKg && set.reps > personalRecord.reps)
        ) {
          personalRecord = {
            weightKg: set.weight_kg,
            reps: set.reps,
            e1rm: 0,
            date: session?.completed_at || set.logged_at,
          };
        }
        return;
      }
      // Pass RPE to get accurate E1RM - without RPE it assumes failure (RPE 10)
      // which underestimates true strength for sets done with reps in reserve.
      // NULL (effective reps > 15 — beyond the canonical formula's domain)
      // means this set is not an e1RM data point: it contributes nothing to
      // the anchor pool and cannot set the e1RM PR. That is the fix for the
      // 137.5×30 "284 lbs" anchor — no cap salvages a set like that.
      const estimate = calculateE1RM(set.weight_kg, set.reps, set.rpe);
      if (!estimate) {
        // Beyond the estimator's domain: counts toward rep_total
        // auto-classification, contributes nothing to the anchor.
        inestimableSetCount++;
        return;
      }
      if (estimate.confidence === 'medium') {
        // ABOVE THE CAP (12 < effective reps ≤ 15): the estimate exists but
        // is computed AT the cap — w × 36/25 regardless of the actual rep
        // count, a FLOOR that cannot rise with rep progress. An exercise
        // living up here has a permanently frozen anchor (the lateral-raise
        // failure: every rep gained changes the estimate by exactly
        // nothing), so for progression-model classification these sets count
        // toward rep_total exactly like beyond-domain sets. The value still
        // enters the anchor pool below — as a floor it remains the best
        // available capacity statement for exercises that stay on the e1rm
        // path with only occasional above-cap sets.
        inestimableSetCount++;
      } else {
        estimableSetCount++;
      }
      anchorCandidates.push({
        e1rmKg: estimate.value,
        sessionId: session?.id ?? block.id,
        timeMs: Date.parse(session?.completed_at || set.logged_at),
      });
      if (estimate.value > bestE1RM) {
        bestE1RM = estimate.value;
        personalRecord = {
          weightKg: set.weight_kg,
          reps: set.reps,
          e1rm: estimate.value,
          date: session?.completed_at || set.logged_at,
        };
      }
    });
  });

  return {
    lastWorkoutDate: lastSession?.completed_at || '',
    lastWorkoutStartedAt,
    lastWorkoutSets: lastSets,
    priorWorkoutSets: priorSets,
    // Anchor (Phase 2): best qualifying set among the newest
    // ANCHOR_QUALIFYING_SESSIONS sessions within ANCHOR_MAX_AGE_DAYS of the
    // newest session. Moves only when a session is trained — never with the
    // calendar. 0 = no qualifying set → downstream treats it as "no anchor"
    // and falls through to the last-session / double-progression path.
    // The PR above stays the true window-wide best.
    // First session at a new implement: soften the seeded e1RM ~10% so the
    // suggestion is a conservative starting point, not another gym's target
    // (rule 4). Same-location history is untouched.
    estimatedE1RM: softenOtherLocationEstimate(
      bestQualifyingE1RM(anchorCandidates),
      estimatedFromOtherLocation
    ),
    personalRecord: estimatedFromOtherLocation ? null : withPrBaseline(personalRecord, liftedSets),
    totalSessions,
    estimableSetCount,
    inestimableSetCount,
    progressionScope: scope,
    estimatedFromOtherLocation,
    calibrationNote,
  };
}

/**
 * Location-scoping options for the history read. Omit for the legacy (global,
 * cross-location) behavior. When present:
 *   - `currentLocationId` is the session's location,
 *   - `scopeForExercise` returns each exercise's progression scope
 *     (services/progressionScope.deriveProgressionScope),
 *   - `locationForExercise` (optional) overrides the session location for one
 *     exercise — the per-block override, for the exercise you did on the
 *     annex machine while the rest of the session was on the main floor,
 *   - `legacy` (optional) attributes null-location sets; derived from the
 *     blocks' own location usage when omitted.
 */
export interface HistoryScopeOptions {
  currentLocationId: string | null;
  confirmedOnly?: boolean;
  scopeForExercise: (exerciseId: string) => ProgressionScope;
  /**
   * Per-exercise location, when this session pins one. Returning undefined (or
   * omitting the callback entirely) falls back to `currentLocationId`, so the
   * common case — no overrides anywhere — behaves exactly as before.
   */
  locationForExercise?: (exerciseId: string) => string | null | undefined;
  legacy?: LegacyAttribution;
}

/**
 * Count non-warmup sets per location across the history blocks. Used both to
 * pick the most-used location for legacy attribution and to report how many
 * null-location sets the attribution touches (rule 6).
 */
function summarizeLocationUsage(blocks: HistoryBlockRow[]): {
  usageCounts: Record<string, number>;
  nullLocationSetCount: number;
} {
  const usageCounts: Record<string, number> = {};
  let nullLocationSetCount = 0;
  for (const block of blocks) {
    for (const s of block.set_logs ?? []) {
      if (s.is_warmup) continue;
      if (s.location_id) usageCounts[s.location_id] = (usageCounts[s.location_id] ?? 0) + 1;
      else nullLocationSetCount++;
    }
  }
  return { usageCounts, nullLocationSetCount };
}

/**
 * Group the batched exercise-history query result by exercise and compute
 * per-exercise history (limited to 10 most recent blocks each). Pure.
 *
 * With `scopeOptions`, each `local`-scope exercise's history is narrowed to the
 * current location's calibration track (rules 4–6); without it, behavior is the
 * legacy full-history read.
 */
export function buildExerciseHistories(
  allHistoryBlocks: HistoryBlockRow[],
  scopeOptions?: HistoryScopeOptions,
  /**
   * Modality per exercise_id (from today's session blocks). Duration
   * exercises get no e1RM anchor and a heaviest-load/longest-hold PR.
   * Omitted or missing an id → rep_based.
   */
  modalityByExercise?: Record<string, ExerciseType | undefined>
): Record<string, ExerciseHistoryData> {
  // Derive legacy null-location attribution once from the whole result set
  // (most-used location wins; ties stay ambiguous → global-visible).
  let legacy: LegacyAttribution | undefined = scopeOptions?.legacy;
  if (scopeOptions && !scopeOptions.confirmedOnly && !legacy) {
    const { usageCounts, nullLocationSetCount } = summarizeLocationUsage(allHistoryBlocks || []);
    legacy = resolveLegacyLocationAttribution(usageCounts);
    if (nullLocationSetCount > 0) {
      // Report how many sets the legacy assumption touches (rule 6).
      console.info(
        `[progressionScope] ${nullLocationSetCount} null-location set(s) attributed to ` +
          (legacy.ambiguous
            ? 'no single location (ambiguous) — kept visible across all locations'
            : `most-used location ${legacy.legacyLocationId}`)
      );
    }
  }

  // Group results by exercise_id, then trim each exercise to the last-N
  // window counted in SIGNAL blocks (non-deload, ≥1 non-warmup set). Blocks
  // from sessions where the exercise was skipped, or from deload sessions,
  // must not spend window slots: ten skipped sessions in a row otherwise
  // starve the window into a false cold start while real history sits just
  // past it (the query's `set_logs!inner` already drops fully set-less
  // blocks server-side; this is the client half, and the reason the fetch
  // limit carries headroom above HISTORY_SESSIONS_PER_EXERCISE).
  const groupedByExercise: Record<string, HistoryBlockRow[]> = {};
  for (const block of allHistoryBlocks || []) {
    (groupedByExercise[block.exercise_id] ??= []).push(block);
  }

  const histories: Record<string, ExerciseHistoryData> = {};

  for (const [exerciseId, allBlocks] of Object.entries(groupedByExercise)) {
    // An exercise whose blocks ALL lack signal still gets its (empty-shape)
    // entry — same as before, so callers don't refetch it mid-session.
    const scopeConfig: HistoryScopeConfig | undefined = scopeOptions
      ? {
          scope: scopeOptions.scopeForExercise(exerciseId),
          confirmedOnly: scopeOptions.confirmedOnly,
          // A per-exercise override wins over the session's location: this
          // exercise's sets are being logged there, so its history must be
          // read from there too. Reading one track while writing another is
          // exactly the conflation the location key exists to prevent.
          currentLocationId:
            scopeOptions.locationForExercise?.(exerciseId) ?? scopeOptions.currentLocationId,
          legacy,
        }
      : undefined;
    histories[exerciseId] = computeHistoryFromBlocks(
      allBlocks,
      scopeConfig,
      modalityByExercise?.[exerciseId]
    );
  }

  return histories;
}

/**
 * Fetch exercise history for a specific exercise ID.
 * Used when adding a new exercise mid-workout that wasn't in the original query.
 *
 * `scope` (optional) narrows a local-scope exercise to the current location's
 * calibration track; omit for the legacy full-history read. Legacy null-location
 * attribution is derived from this exercise's own recent rows.
 */
export async function fetchExerciseHistory(
  exerciseId: string,
  userId: string,
  scope?: { progressionScope: ProgressionScope; currentLocationId: string | null; confirmedOnly?: boolean },
  /** Exercise modality — duration exercises get no e1RM anchor (seconds ≠ reps). */
  exerciseType?: ExerciseType,
  /**
   * Supabase client to read through. Optional so the existing UI call site is
   * unchanged; pass one to run against a client the caller already owns — this
   * is the only way a headless/simulated run can reach this query, since the
   * default builds the module-singleton browser client.
   */
  client?: ReturnType<typeof createUntypedClient>
): Promise<ExerciseHistoryData | null> {
  const supabase = client ?? createUntypedClient();

  const { data: historyBlocks, error } = await supabase
    .from('exercise_blocks')
    .select(`
      id,
      exercise_id,
      location_id,
      workout_sessions!inner (
        id,
        location_id,
        completed_at,
        started_at,
        state,
        user_id,
        is_deload
      ),
      set_logs!inner (
        weight_kg,
        reps,
        rpe,
        is_warmup,
        set_number,
        set_type,
        logged_at,
        location_id,
        bodyweight_data
      )
    `)
    .eq('exercise_id', exerciseId)
    .eq('workout_sessions.user_id', userId)
    .eq('workout_sessions.state', 'completed')
    .order('workout_sessions(completed_at)', { ascending: false })
    // `set_logs!inner` + headroom above the window size: set-less blocks
    // (planned-but-skipped sessions) never reach the client, and deload /
    // warmup-only blocks that do are dropped by the signal trim below
    // instead of spending window slots (the false-cold-start starvation).
    .limit(HISTORY_BLOCK_FETCH_LIMIT);

  if (error || !historyBlocks || (historyBlocks.length === 0 && !scope?.confirmedOnly)) {
    return null;
  }

  const blocks = historyBlocks as HistoryBlockRow[];
  const scopeConfig: HistoryScopeConfig | undefined = scope
    ? {
        scope: scope.progressionScope,
        confirmedOnly: scope.confirmedOnly,
        currentLocationId: scope.currentLocationId,
        legacy: resolveLegacyLocationAttribution(summarizeLocationUsage(blocks).usageCounts),
      }
    : undefined;

  return computeHistoryFromBlocks(blocks, scopeConfig, exerciseType);
}

// Generate coach message based on workout structure and user context
export function generateCoachMessage(
  blocks: ExerciseBlockWithExercise[],
  userProfile?: UserProfileForWeights,
  userContext?: UserContext,
  unit: 'kg' | 'lb' = 'kg',
  exerciseHistories?: Record<string, ExerciseHistoryData>,
  transferCandidates?: TransferCandidate[]
): CoachMessage {
  if (blocks.length === 0) {
    return {
      greeting: "Let's get started!",
      overview: "Your workout is ready.",
      exerciseNotes: [],
      tips: [],
    };
  }

  // Analyze workout structure
  const muscles = Array.from(new Set(blocks.map(b => b.exercise.primaryMuscle)));
  const compoundCount = blocks.filter(b => b.exercise.mechanic === 'compound').length;
  const isolationCount = blocks.filter(b => b.exercise.mechanic === 'isolation').length;
  const totalSets = blocks.reduce((sum, b) => sum + b.targetSets, 0);

  // Determine workout type
  let workoutType = '';
  if (muscles.length >= 5) workoutType = 'Full Body';
  else if (muscles.includes('chest') && muscles.includes('back')) workoutType = 'Upper Body';
  else if (muscles.includes('quads') && muscles.includes('hamstrings')) workoutType = 'Lower Body';
  else if (muscles.includes('chest') && muscles.includes('shoulders') && muscles.includes('triceps')) workoutType = 'Push';
  else if (muscles.includes('back') && muscles.includes('biceps')) workoutType = 'Pull';
  else workoutType = muscles.map(m => m.charAt(0).toUpperCase() + m.slice(1)).join(' & ');

  // Generate greeting based on time of day and goal
  const hour = clockNow().getHours();
  let timeGreeting = 'Hey';
  if (hour < 12) timeGreeting = 'Good morning';
  else if (hour < 17) timeGreeting = 'Good afternoon';
  else timeGreeting = 'Good evening';

  // Personalize greeting based on goal
  let goalPhrase = '';
  if (userContext?.goal === 'bulk') {
    goalPhrase = 'Time to build! 💪';
  } else if (userContext?.goal === 'cut') {
    goalPhrase = 'Stay strong in your cut! 🔥';
  } else if (userContext?.goal === 'recomp') {
    goalPhrase = 'Building while leaning out! 💎';
  }

  const greetings = goalPhrase
    ? [`${timeGreeting}! ${goalPhrase} Today's ${workoutType} workout is ready.`]
    : [
        `${timeGreeting}! Ready to crush this ${workoutType} session? 💪`,
        `${timeGreeting}! Today's ${workoutType} workout is designed for maximum gains.`,
        `${timeGreeting}! Let's make this ${workoutType} session count!`,
      ];

  // Generate personalized insight based on context
  let personalizedInsight: string | undefined;
  const insights: string[] = [];

  // Goal-specific insights
  if (userContext?.goal === 'bulk') {
    insights.push(`Since you're bulking, prioritize progressive overload—try to add a rep or small weight increase today.`);
    if (totalSets > 20) {
      insights.push(`High volume today (${totalSets} sets) is perfect for your bulk. Make sure you're eating enough to recover!`);
    }
  } else if (userContext?.goal === 'cut') {
    insights.push(`During your cut, maintaining intensity is key to preserving muscle. Don't drop the weight—keep it heavy, just manage volume.`);
    if (compoundCount > 2) {
      insights.push(`The compound focus helps maintain strength while in a deficit. If energy is low, prioritize these over isolation work.`);
    }
  }

  // Lagging area insights
  if (userContext?.laggingAreas && userContext.laggingAreas.length > 0) {
    const laggingMusclesInWorkout = userContext.laggingAreas.filter(area => {
      const areaLower = area.toLowerCase();
      return muscles.some(m => {
        if (areaLower.includes('arm')) return m === 'biceps' || m === 'triceps';
        if (areaLower.includes('leg')) return m === 'quads' || m === 'hamstrings' || m === 'glutes' || m === 'calves';
        if (areaLower.includes('trunk')) return m === 'chest' || m === 'back' || m === 'shoulders';
        return areaLower.includes(m);
      });
    });

    if (laggingMusclesInWorkout.length > 0) {
      insights.push(`📊 Your DEXA showed ${laggingMusclesInWorkout.join(', ')} as areas to bring up. Focus on mind-muscle connection and full ROM on those exercises today.`);
    }
  }

  // Plateau insights
  if (userContext?.recentPlateaus && userContext.recentPlateaus.length > 0) {
    const plateauExercisesInWorkout = userContext.recentPlateaus.filter(ex =>
      blocks.some(b => b.exercise.name.toLowerCase().includes(ex.toLowerCase()))
    );

    if (plateauExercisesInWorkout.length > 0) {
      insights.push(`⚠️ You've hit a plateau on ${plateauExercisesInWorkout.join(', ')}. Today, try a slightly different rep range or tempo to break through.`);
    }
  }

  // Week in mesocycle insights
  if (userContext?.weekInMesocycle) {
    if (userContext.weekInMesocycle === 1) {
      insights.push(`Week 1 of your ${userContext.mesocycleName || 'training block'}—find your working weights and focus on form. Leave 2-3 reps in reserve.`);
    } else if (userContext.weekInMesocycle >= 4) {
      insights.push(`Week ${userContext.weekInMesocycle}—you should be approaching peak intensity. Push close to failure on your last sets!`);
    }
  }

  // Combine insights
  if (insights.length > 0) {
    personalizedInsight = insights.slice(0, 2).join(' ');  // Max 2 insights to avoid overwhelm
  }

  // Generate overview
  let overviewBase = `${totalSets} total sets across ${blocks.length} exercises. `;
  if (compoundCount > 0) {
    overviewBase += `Starting with ${compoundCount} compound movement${compoundCount > 1 ? 's' : ''} for strength, `;
  }
  if (isolationCount > 0) {
    overviewBase += `then ${isolationCount} isolation exercise${isolationCount > 1 ? 's' : ''} for targeted work.`;
  }

  const overviews = [overviewBase];

  // Generate exercise-specific notes
  const exerciseNotes: { name: string; reason: string; weightRec?: WorkingWeightRecommendation }[] = [];

  blocks.forEach((block, idx) => {
    const ex = block.exercise;
    const repRange = block.targetRepRange;
    const isFirst = idx === 0;
    const isCompound = ex.mechanic === 'compound';
    const isDuration = ex.exerciseType === 'duration_based';

    let reason = '';

    if (isDuration) {
      // Timed exercise: the range is SECONDS and no load is estimated from
      // bodyweight/e1RM heuristics (there is no capacity curve for holds).
      reason = `Timed ${isCompound ? 'carry' : 'hold'} for ${ex.primaryMuscle}: target ${repRange[0]}–${repRange[1]} seconds per set at the prescribed effort.`;
      if (!ex.isBodyweight && !exerciseHistories?.[block.exerciseId]?.lastWorkoutSets?.length) {
        reason +=
          ' No load prescription yet — pick a weight you can hold for the low end of the time range, and the engine will progress it from what you log.';
      }
      exerciseNotes.push({ name: ex.name, reason });
      return;
    }

    if (isFirst && isCompound) {
      reason = `Leading with this compound to maximize neural drive while fresh. ${repRange[0]}-${repRange[1]} reps keeps intensity high for strength gains.`;
    } else if (isCompound) {
      reason = `Heavy compound for overall ${ex.primaryMuscle} development. Rep range of ${repRange[0]}-${repRange[1]} balances strength and hypertrophy.`;
    } else if (idx >= blocks.length - 2) {
      reason = `Finishing with isolation to fully fatigue the ${ex.primaryMuscle}. Higher reps (${repRange[0]}-${repRange[1]}) for metabolic stress and pump.`;
    } else {
      reason = `Targeted ${ex.primaryMuscle} work. ${repRange[0]}-${repRange[1]} reps optimized for muscle fiber type.`;
    }

    // Add specific notes based on muscle
    if (ex.primaryMuscle === 'calves') {
      reason += ' Calves are slow-twitch dominant—higher reps with controlled tempo work best.';
    } else if (ex.primaryMuscle === 'hamstrings') {
      reason += ' Hamstrings are fast-twitch dominant—heavier loads with full stretch.';
    }

    // Get weight recommendation if user profile available
    let weightRec: WorkingWeightRecommendation | undefined;
    if (userProfile && userProfile.weightKg > 0 && userProfile.heightCm > 0) {
      try {
        // Get known E1RM from exercise history if available
        // This provides much more accurate suggestions than bodyweight-based estimation
        const exerciseHistory = exerciseHistories?.[block.exerciseId];
        // A machine new to this gym has no e1RM here; its softened e1RM at
        // another gym makes the starting guess (history stays this gym's).
        const knownE1RM = exerciseHistory?.estimatedE1RM || exerciseHistory?.otherLocationE1RMKg;

        // Cold-start transfer inputs: with no direct history, the engine can
        // seed this exercise from the user's logged e1RM on a related one
        // (same muscle/pattern/equipment class) instead of profile heuristics.
        const estimateOpts = {
          transferCandidates,
          targetMeta: {
            primaryMuscle: ex.primaryMuscle,
            movementPattern: ex.movementPattern,
            equipmentRequired: ex.equipmentRequired,
          },
        };

        // Use calibration data if available for more accurate estimates
        if (userProfile.calibratedLifts && userProfile.calibratedLifts.length > 0) {
          weightRec = quickWeightEstimateWithCalibration(
            ex.name,
            { min: repRange[0], max: repRange[1] },
            block.targetRir || 2,
            userProfile.weightKg,
            userProfile.heightCm,
            userProfile.bodyFatPercent || 20,
            userProfile.experience,
            userProfile.calibratedLifts,
            userProfile.regionalData,
            unit,
            knownE1RM,
            estimateOpts
          );
        } else {
          weightRec = quickWeightEstimate(
            ex.name,
            { min: repRange[0], max: repRange[1] },
            block.targetRir || 2,
            userProfile.weightKg,
            userProfile.heightCm,
            userProfile.bodyFatPercent || 20,
            userProfile.experience,
            userProfile.regionalData,
            unit,
            knownE1RM,
            estimateOpts
          );
        }
      } catch (e) {
        // Silently fail if weight estimation fails
      }
    }

    // Location-scoped calibration: a local-scope exercise with no history at
    // this gym is seeded (softened) from another location — surface that so the
    // user knows the suggestion is a starting point to calibrate today (rule 4).
    const historyForNote = exerciseHistories?.[block.exerciseId];
    if (historyForNote?.estimatedFromOtherLocation && historyForNote.calibrationNote) {
      reason += ` 📍 ${historyForNote.calibrationNote}`;
    }

    exerciseNotes.push({ name: ex.name, reason, weightRec });
  });

  // Generate tips based on goal and workout
  const tips: string[] = [];

  // Goal-specific tips
  if (userContext?.goal === 'cut') {
    tips.push('💡 In a cut: Keep intensity high but listen to your body. Lower energy is normal—prioritize compounds if needed.');
  } else if (userContext?.goal === 'bulk') {
    tips.push('💡 In a bulk: Push for progressive overload—even one extra rep counts toward gains!');
  }

  if (compoundCount > 0) {
    tips.push('Take full rest (2-3 min) between compound sets to maintain strength.');
  }
  if (isolationCount > 0) {
    tips.push('Shorter rest (60-90 sec) for isolation work to keep metabolic stress high.');
  }
  if (blocks.some(b => b.exercise.primaryMuscle === 'back')) {
    tips.push('Focus on initiating pulls with your elbows, not your hands—better lat activation.');
  }
  if (blocks.some(b => b.exercise.primaryMuscle === 'chest')) {
    tips.push('Squeeze at the top of each rep and control the eccentric for chest exercises.');
  }
  if (blocks.some(b => b.exercise.primaryMuscle === 'biceps' || b.exercise.primaryMuscle === 'triceps')) {
    if (userContext?.laggingAreas?.some(a => a.toLowerCase().includes('arm'))) {
      tips.push('🎯 Arms are a focus area—slow eccentrics (3 sec) boost time under tension for growth.');
    }
  }
  if (blocks.some(b => b.exercise.primaryMuscle === 'quads' || b.exercise.primaryMuscle === 'hamstrings')) {
    if (userContext?.laggingAreas?.some(a => a.toLowerCase().includes('leg'))) {
      tips.push('🎯 Legs are a focus area—full depth and controlled negatives maximize stimulus.');
    }
  }
  tips.push('Log your RPE honestly—it helps the app optimize your future workouts.');

  return {
    greeting: greetings[Math.floor(Math.random() * greetings.length)],
    overview: overviews[0],  // Use the personalized overview
    personalizedInsight,
    exerciseNotes,
    tips: tips.slice(0, 4), // Limit to 4 tips
  };
}
