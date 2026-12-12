'use client';

import { IconBarbell, IconCheck, IconChevronRight, IconTarget, IconTrendingUp, IconTrophy } from '@tabler/icons-react';
import { useState, useMemo } from 'react';
import { Button, Card, Badge } from '@/components/ui';
import type {
  WorkoutSession,
  SetLog,
  ExerciseBlock,
  WeightUnit,
  FormRating,
  StandardMuscleGroup,
  PumpRating0to3,
  WorkloadRating,
  JointPainJoint,
} from '@/types/schema';
import {
  DETAILED_TO_STANDARD_MAP,
  isDetailedMuscle,
  isStandardMuscle,
  legacyToStandardMuscles,
  JOINT_PAIN_JOINTS,
} from '@/types/schema';
import { getJointDisplayName } from '@/services/discomfortTracker';
import {
  deriveWorkoutLabel,
  muscleDisplayName,
  resolveWorkoutDurationSeconds,
  sumDisplayVolume,
} from '@/lib/utils';
import { e1rmValueFromRpe } from '@/services/shared/e1rm';
import { isAlreadyLifted, PR_COMPARABLE_LOAD_FRACTION } from '@/services/livePrDetector';
import {
  displaySetQuality,
  SET_QUALITY_DISPLAY_META,
  type SetQualityDisplay,
} from '@/lib/training/setQualityDisplay';
import { getCalibrationVerdict, type CalibrationMethod } from '@/services/rpeCalibration';
import type { ShareExercise, WorkoutShareTextInput } from '@/services/workoutShareText';
import { ShareWorkoutText } from './ShareWorkoutText';
import { successHaptic } from '@/lib/integrations/notifications';

/**
 * Per-muscle end-of-session feedback. Captured in the finish popup
 * (MuscleGroupFeedbackModal, shown on the "Finish workout" tap) and passed in
 * via initialMuscleRatings — the finish card itself no longer asks; it only
 * forwards the answers on submit. `pump` is optional: unanswered muscles
 * submit no pump and the default workload.
 */

/** "<1 min", "26 min", "1h 05m" — a summary tile should never read like a clock. */
export function formatSummaryDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 60) return '<1 min';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

export interface SessionMuscleFeedbackEntry {
  muscleGroup: StandardMuscleGroup;
  pump?: PumpRating0to3;
  workload: WorkloadRating;
}

const DEFAULT_WORKLOAD: WorkloadRating = 1;

/** Breakdown rows ordered by stimulus credit; colors match the set table. */
const QUALITY_BREAKDOWN_ROWS: ReadonlyArray<{
  bucket: SetQualityDisplay;
  name: string;
  dotClass: string;
}> = [
  { bucket: 'stimulative', name: 'Stimulative', dotClass: 'bg-status-ok' },
  { bucket: 'maxed', name: 'Maxed', dotClass: 'bg-orange-500' },
  { bucket: 'effective', name: 'Effective', dotClass: 'bg-action' },
  { bucket: 'easy', name: 'Easy', dotClass: 'bg-ink-3' },
  { bucket: 'junk', name: 'Junk', dotClass: 'bg-ink-3' },
  { bucket: 'excessive', name: 'Excessive', dotClass: 'bg-status-bad' },
];

/** Set-table quality cell: text class + short label per display bucket. */
const QUALITY_CELL: Readonly<
  Record<SetQualityDisplay, { textClass: string; shortLabel: string }>
> = {
  stimulative: { textClass: 'text-status-ok', shortLabel: '✓ Stim' },
  maxed: { textClass: 'text-orange-400', shortLabel: 'Max' },
  effective: { textClass: 'text-action', shortLabel: '○ Eff' },
  easy: { textClass: 'text-ink-2', shortLabel: '– Easy' },
  junk: { textClass: 'text-ink-2', shortLabel: '— Junk' },
  excessive: { textClass: 'text-status-bad', shortLabel: '⚠ Excess' },
};

/** Resolve a raw primaryMuscle string (detailed/standard/legacy) to a StandardMuscleGroup. */
function resolveStandardMuscle(raw: string | undefined): StandardMuscleGroup | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (isDetailedMuscle(lower)) return DETAILED_TO_STANDARD_MAP[lower];
  if (isStandardMuscle(lower)) return lower;
  const legacy = legacyToStandardMuscles(lower);
  return legacy.length > 0 ? legacy[0] : null;
}

interface ExerciseWithHistory {
  exerciseId: string;
  exerciseName: string;
  previousBest?: {
    weight: number;
    reps: number;
    e1rm: number;
    /** Sets already lifted (count = reps, or seconds for duration exercises). */
    liftedSets?: { weightKg: number; count: number }[];
  };
}

interface AMRAPCalibration {
  exerciseName: string;
  /** Fatigue-adjusted expectation on 'fatigue_adjusted_v2' records; naive on legacy rows. */
  predictedMaxReps: number;
  actualMaxReps: number;
  bias: number;
  biasInterpretation: string;
  confidenceLevel: 'low' | 'medium' | 'high';
  lastCalibrated: Date;
  dataPoints: number;
  rawPredictedMaxReps?: number;
  method?: CalibrationMethod;
  exerciseId?: string;
  weightKg: number;
}

export interface SessionSummarySubmitData {
  sessionRpe: number;
  notes: string;
  /** Per-muscle feedback from the finish popup (unanswered → default workload 1). */
  muscleFeedback: SessionMuscleFeedbackEntry[];
  /** Whether the user marked this as a deload session. */
  isDeload: boolean;
  /**
   * "Any joint issues today?" — the only place joint pain is proactively
   * asked, once per session. null = not answered (skipped).
   */
  jointReport: { severity: 'minor' | 'significant'; joints: JointPainJoint[] } | null;
}

interface SessionSummaryProps {
  session: WorkoutSession;
  exerciseBlocks: ExerciseBlock[];
  /** Blocks the user skipped entirely — omitted from the text share. */
  skippedBlocks?: ExerciseBlock[];
  allSets: SetLog[];
  exerciseHistories?: Record<string, ExerciseWithHistory>;
  amrapCalibrations?: AMRAPCalibration[];
  enhancedAthleteMode?: boolean;
  unit?: WeightUnit;
  /**
   * Frozen workout duration in seconds, snapshotted once at finish (excludes
   * paused time). The summary renders THIS — never a live clock. Omit only for
   * legacy completed sessions with no snapshot; then the wall-clock span
   * (completedAt - startedAt) is used as a fallback.
   */
  durationSeconds?: number | null;
  onSubmit?: (data: SessionSummarySubmitData) => void;
  /**
   * Save with the same payload as onSubmit, but land on this workout's full
   * report (the read-only analytics view) instead of the dashboard. Drives
   * the "View full report →" link and the noteworthy PR/calibration chip.
   */
  onSaveAndViewReport?: (data: SessionSummarySubmitData) => void;
  /**
   * Per-muscle pump/workload answers from the finish popup (plus any legacy
   * per-exercise chip answers rolled up by the caller). Not asked again here —
   * they ride the submit payload so the learner receives them through
   * session_muscle_feedback.
   */
  initialMuscleRatings?: Partial<
    Record<StandardMuscleGroup, { pump?: PumpRating0to3; workload?: WorkloadRating }>
  >;
  readOnly?: boolean;
}

// Convert kg to lbs
const kgToLbs = (kg: number) => Math.round(kg * 2.20462 * 10) / 10;

// Estimate calories burned (rough estimate based on duration, sets, and intensity)
function estimateCaloriesBurned(durationMinutes: number, totalSets: number, avgRpe: number): number {
  // Base rate: ~5-8 cal/min for weight training
  const baseRate = 5 + (avgRpe / 10) * 3; // Higher RPE = more calories
  const setBonus = totalSets * 3; // ~3 extra calories per set
  return Math.round(durationMinutes * baseRate + setBonus);
}

export function SessionSummary({
  session,
  exerciseBlocks,
  skippedBlocks = [],
  allSets,
  exerciseHistories,
  amrapCalibrations = [],
  enhancedAthleteMode,
  unit = 'kg',
  durationSeconds,
  onSubmit,
  onSaveAndViewReport,
  initialMuscleRatings,
  readOnly = false,
}: SessionSummaryProps) {
  // Helper to display weight in user's preferred unit
  const displayWeight = (kg: number, decimals: number = 0) => {
    if (unit === 'lb') {
      const lbs = kgToLbs(kg);
      return decimals > 0 ? lbs.toFixed(decimals) : Math.round(lbs);
    }
    return decimals > 0 ? kg.toFixed(decimals) : Math.round(kg);
  };

  const weightUnit = unit === 'lb' ? 'lbs' : 'kg';

  // Duration blocks store SECONDS in each set's reps field — they contribute
  // sets (and hold time) but never rep counts or tonnage.
  const durationBlockIds = new Set(
    exerciseBlocks
      .filter(
        (b) =>
          (b as ExerciseBlock & { exercise?: { exerciseType?: string } }).exercise?.exerciseType ===
          'duration_based'
      )
      .map((b) => b.id)
  );
  const isDurationSet = (s: SetLog) => durationBlockIds.has(s.exerciseBlockId);

  // Calculate stats (before state hooks — the set-derived average seeds the
  // session-RPE prefill).
  const workingSets = allSets.filter((s) => !s.isWarmup);
  const totalSets = workingSets.length;
  const totalReps = workingSets.reduce((sum, s) => sum + (isDurationSet(s) ? 0 : s.reps), 0);
  const totalVolume = workingSets.reduce(
    (sum, s) => sum + (isDurationSet(s) ? 0 : s.weightKg * s.reps),
    0
  );
  const avgRpe = totalSets > 0
    ? Math.round((workingSets.reduce((sum, s) => sum + s.rpe, 0) / totalSets) * 10) / 10
    : 0;

  // Session RPE prefill: stored value first (completed sessions), otherwise
  // the computed set average. The user's manual pick sticks — this only seeds
  // the initial state.
  const prefillSessionRpe = session.sessionRpe
    ?? (totalSets > 0 ? Math.min(10, Math.max(1, Math.round(avgRpe))) : 7);
  const [sessionRpe, setSessionRpe] = useState(prefillSessionRpe);
  const [notes, setNotes] = useState(session.sessionNotes || '');
  // Notes stay collapsed to a "+ Add note" line unless the session already has
  // notes (e.g. resumed finish).
  const [notesOpen, setNotesOpen] = useState(!!session.sessionNotes);
  // "This was a deload session" — seeded from the stored flag (auto-set for
  // programmed deload weeks) so an already-flagged session shows the toggle on.
  // Drives PR suppression + the share tag live, and is persisted on submit.
  const [isDeload, setIsDeload] = useState<boolean>(session.isDeload ?? false);
  // "Any joint issues today?" — null until the user taps a chip (skippable).
  const [jointIssueSeverity, setJointIssueSeverity] = useState<
    'none' | 'minor' | 'significant' | null
  >(null);
  const [jointIssueJoints, setJointIssueJoints] = useState<JointPainJoint[]>([]);
  const [showAllPRs, setShowAllPRs] = useState(false);
  const [showExerciseDetails, setShowExerciseDetails] = useState(true);
  const [expandedExercises, setExpandedExercises] = useState<Set<string>>(new Set());
  // Guards against double-submits; navigation away happens right after
  // onSubmit, so the "Finishing…" state is only briefly visible.
  const [submitting, setSubmitting] = useState(false);

  // Duration is the frozen snapshot taken at finish (excludes paused time).
  // Never derived from Date.now(), so this screen shows a fixed value rather
  // than a live-ticking clock. Legacy completed sessions with no snapshot fall
  // back to the wall-clock span.
  const duration = resolveWorkoutDurationSeconds(
    durationSeconds,
    session.startedAt,
    session.completedAt
  );
  const durationMinutes = Math.round(duration / 60);

  // Estimated calories burned
  const caloriesBurned = estimateCaloriesBurned(durationMinutes, totalSets, avgRpe);

  // Set quality breakdown — DISPLAY buckets (RIR-derived via
  // displaySetQuality), so the breakdown, the per-set table badges and the
  // effective-volume credit tiers all tell the same story.
  const qualityBreakdown = workingSets.reduce(
    (acc, set) => {
      const bucket = displaySetQuality({
        quality: set.quality,
        rir: set.feedback?.repsInTank,
        rpe: set.rpe,
      });
      acc[bucket] = (acc[bucket] || 0) + 1;
      return acc;
    },
    {} as Partial<Record<SetQualityDisplay, number>>
  );

  // Calculate quality score (0-100). Maxed scores like stimulative: it earns
  // the same 1.0× volume credit, so the score must not read as a discount.
  const qualityScore = useMemo(() => {
    if (totalSets === 0) return 0;
    const stimulative = (qualityBreakdown.stimulative || 0) + (qualityBreakdown.maxed || 0);
    const effective = qualityBreakdown.effective || 0;
    const easy = qualityBreakdown.easy || 0;
    const junk = qualityBreakdown.junk || 0;
    // Stimulative/Maxed = 100pts, Effective = 75pts, Easy = 40pts,
    // Junk = 25pts, Excessive = 0pts
    const score = (stimulative * 100 + effective * 75 + easy * 40 + junk * 25) / totalSets;
    return Math.round(score);
  }, [totalSets, qualityBreakdown]);

  // Detect Personal Records (PRs) - now incorporates form quality
  const personalRecords = useMemo(() => {
    const prs: {
      blockId: string;
      exerciseName: string;
      type: 'weight' | 'reps' | 'e1rm' | 'volume' | 'form' | 'duration';
      value: number;
      improvement: number;
      form?: FormRating;
      formNote?: string;
    }[] = [];

    // A deload session is intentionally light — no PR can fire from it, even if
    // reps happen to exceed a stale e1RM. Excluded so a light week never reads
    // as a record.
    if (isDeload) return prs;

    // Group sets by exercise
    const setsByExercise = new Map<string, SetLog[]>();
    workingSets.forEach((set) => {
      const block = exerciseBlocks.find((b) => b.id === set.exerciseBlockId);
      if (block) {
        const existing = setsByExercise.get(block.id) || [];
        existing.push(set);
        setsByExercise.set(block.id, existing);
      }
    });

    // Check each exercise for PRs
    exerciseBlocks.forEach((block) => {
      const sets = setsByExercise.get(block.id) || [];
      if (sets.length === 0) return;

      const history = exerciseHistories?.[block.exerciseId || ''];
      if (!history?.previousBest) return;

      const isDurationBlock = durationBlockIds.has(block.id);

      // Every PR candidate is a WHOLE row — one real set whose fields are
      // compared and reported together. Independent per-column maxes spliced
      // a light set's rep count with a heavy set's load, so the "reps at
      // comparable weight" gate passed on two different sets and fired PRs
      // for performances that never happened. Ugly-form sets can't set a
      // record; each PR's form note describes the set that actually won it.
      const setForm = (s: SetLog): FormRating => s.feedback?.form || 'clean';
      // A set an earlier one already matched or beat on BOTH weight and
      // reps/seconds is not a record of any kind (same rule as the live
      // celebration, services/livePrDetector).
      const lifted = history.previousBest.liftedSets ?? [];
      const eligible = sets.filter(
        (s) =>
          setForm(s) !== 'ugly' &&
          !isAlreadyLifted({ weightKg: s.weightKg, count: s.reps }, lifted)
      );
      if (eligible.length === 0) return;

      // Heaviest set (ties: most reps).
      const heaviestSet = eligible.reduce((best, s) =>
        s.weightKg > best.weightKg ||
        (s.weightKg === best.weightKg && s.reps > best.reps)
          ? s
          : best
      );

      // Reps/duration record candidate: the previous best's count must be
      // beaten AT a comparable load — both conditions on the SAME set (reps
      // carry seconds for duration blocks). Ties: heavier load.
      const repsAtLoadSet = eligible
        .filter((s) => s.weightKg >= history.previousBest!.weight * PR_COMPARABLE_LOAD_FRACTION)
        .reduce<SetLog | null>(
          (best, s) =>
            !best ||
            s.reps > best.reps ||
            (s.reps === best.reps && s.weightKg > best.weightKg)
              ? s
              : best,
          null
        );

      const exerciseName = (block as any).exercise?.name || 'Exercise';

      // Duration exercise: the record is max seconds at (>=) weight — never
      // e1RM/reps.
      if (isDurationBlock) {
        if (heaviestSet.weightKg > history.previousBest.weight) {
          prs.push({
            blockId: block.id,
            exerciseName,
            type: 'weight',
            value: heaviestSet.weightKg,
            improvement: Math.round(
              ((heaviestSet.weightKg - history.previousBest.weight) / history.previousBest.weight) * 100
            ),
            form: setForm(heaviestSet),
            formNote: setForm(heaviestSet) === 'clean' ? 'Clean form' : 'Some breakdown',
          });
        } else if (repsAtLoadSet && repsAtLoadSet.reps > history.previousBest.reps) {
          prs.push({
            blockId: block.id,
            exerciseName,
            type: 'duration',
            value: repsAtLoadSet.reps,
            improvement: repsAtLoadSet.reps - history.previousBest.reps,
            form: setForm(repsAtLoadSet),
            formNote: setForm(repsAtLoadSet) === 'clean' ? 'Clean form' : 'Some breakdown',
          });
        }
        return;
      }

      // Best-e1RM set, whole row (ties: heavier, then more reps). e1RM is
      // explicitly excluded for duration blocks: seconds through the rep
      // formula fabricate a 1RM. Canonical estimator with the set's logged
      // RPE; 0 = no estimate (never displayed as a value).
      let bestE1rmSet: SetLog | null = null;
      let bestE1RM = 0;
      eligible.forEach((s) => {
        const e1rm = e1rmValueFromRpe(s.weightKg, s.reps, s.rpe);
        if (e1rm <= 0) return;
        if (
          !bestE1rmSet ||
          e1rm > bestE1RM ||
          (e1rm === bestE1RM &&
            (s.weightKg > bestE1rmSet.weightKg ||
              (s.weightKg === bestE1rmSet.weightKg && s.reps > bestE1rmSet.reps)))
        ) {
          bestE1rmSet = s;
          bestE1RM = e1rm;
        }
      });

      // Check for E1RM PR (most meaningful)
      if (bestE1rmSet && bestE1RM > history.previousBest.e1rm) {
        prs.push({
          blockId: block.id,
          exerciseName,
          type: 'e1rm',
          value: bestE1RM,
          improvement: Math.round(
            ((bestE1RM - history.previousBest.e1rm) / history.previousBest.e1rm) * 100
          ),
          form: setForm(bestE1rmSet),
          formNote: setForm(bestE1rmSet) === 'clean' ? 'Clean form' : 'Some breakdown',
        });
      }
      // Check for weight PR
      else if (heaviestSet.weightKg > history.previousBest.weight) {
        prs.push({
          blockId: block.id,
          exerciseName,
          type: 'weight',
          value: heaviestSet.weightKg,
          improvement: Math.round(
            ((heaviestSet.weightKg - history.previousBest.weight) / history.previousBest.weight) * 100
          ),
          form: setForm(heaviestSet),
          formNote: setForm(heaviestSet) === 'clean' ? 'Clean form' : 'Some breakdown',
        });
      }
      // Check for reps PR (same set beat the count at comparable weight)
      else if (repsAtLoadSet && repsAtLoadSet.reps > history.previousBest.reps) {
        prs.push({
          blockId: block.id,
          exerciseName,
          type: 'reps',
          value: repsAtLoadSet.reps,
          improvement: repsAtLoadSet.reps - history.previousBest.reps,
          form: setForm(repsAtLoadSet),
          formNote: setForm(repsAtLoadSet) === 'clean' ? 'Clean form' : 'Some breakdown',
        });
      }
    });

    return prs;
  }, [workingSets, exerciseBlocks, exerciseHistories, isDeload]);

  // Wordle-style text share input (performed order; the formatter drops
  // skipped blocks so the share shows only performed work)
  const shareInput = useMemo<Omit<WorkoutShareTextInput, 'cryptic'>>(() => {
    const entries: { order: number; exercise: ShareExercise }[] = [];

    exerciseBlocks.forEach((block) => {
      const exercise = (block as any).exercise;
      const name = exercise?.name || 'Exercise';
      const sets = workingSets.filter((s) => s.exerciseBlockId === block.id);
      const amrap = amrapCalibrations.find((c) =>
        c.exerciseId ? c.exerciseId === block.exerciseId : c.exerciseName === name
      );
      // The AMRAP set is the last performed set matching the calibration record.
      const amrapIndex = amrap
        ? sets.map((s) => s.weightKg === amrap.weightKg && s.reps === amrap.actualMaxReps).lastIndexOf(true)
        : -1;

      entries.push({
        order: block.order,
        exercise: {
          name,
          primaryMuscle: exercise?.primaryMuscle,
          secondaryMuscles: exercise?.secondaryMuscles,
          targetSets: block.targetSets,
          skipped: sets.length === 0,
          // Match by block, not name — the same exercise can appear in
          // multiple blocks and only the record-setting one gets the 🏆.
          hasPR: personalRecords.some((pr) => pr.blockId === block.id),
          isDuration: durationBlockIds.has(block.id),
          sets: sets.map((set, index) => ({
            reps: set.reps,
            weightKg: set.weightKg,
            rpe: set.rpe,
            isDropset: set.setType === 'dropset',
            isAmrap: index === amrapIndex,
          })),
        },
      });
    });

    skippedBlocks.forEach((block) => {
      const exercise = (block as any).exercise;
      entries.push({
        order: block.order,
        exercise: {
          name: exercise?.name || 'Exercise',
          primaryMuscle: exercise?.primaryMuscle,
          targetSets: block.targetSets,
          skipped: true,
          sets: [],
        },
      });
    });

    entries.sort((a, b) => a.order - b.order);

    const performedMuscles = exerciseBlocks
      .filter((block) => workingSets.some((s) => s.exerciseBlockId === block.id))
      .map((block) => (block as any).exercise?.primaryMuscle)
      .filter((m): m is string => !!m);

    const completedDate = session.completedAt ? new Date(session.completedAt) : new Date();

    const dateLabel = completedDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

    return {
      title: deriveWorkoutLabel(performedMuscles),
      // Tag deload sessions so a light week doesn't read as a failed week to
      // the group chat.
      subtitle: isDeload ? `${dateLabel} · Deload` : dateLabel,
      exercises: entries.map((e) => e.exercise),
      durationSeconds: duration,
      unit,
    };
  }, [
    exerciseBlocks,
    skippedBlocks,
    workingSets,
    amrapCalibrations,
    personalRecords,
    session.completedAt,
    duration,
    unit,
    isDeload,
  ]);

  // Volume by muscle group (muscles with zero logged sets are dropped — a
  // skipped exercise must not render an empty 0-set row).
  const volumeByMuscle = useMemo(() => {
    const volumes: Record<string, { sets: number; volume: number }> = {};

    exerciseBlocks.forEach(block => {
      const sets = workingSets.filter(s => s.exerciseBlockId === block.id);
      if (sets.length === 0) return;
      const muscle = (block as any).exercise?.primaryMuscle || 'other';

      if (!volumes[muscle]) {
        volumes[muscle] = { sets: 0, volume: 0 };
      }

      sets.forEach(set => {
        volumes[muscle].sets += 1;
        // Duration sets count toward the muscle's set tally, never tonnage.
        if (!durationBlockIds.has(block.id)) {
          volumes[muscle].volume += set.weightKg * set.reps;
        }
      });
    });

    // Sort by volume
    return Object.entries(volumes)
      .map(([muscle, data]) => ({ muscle, ...data }))
      .filter((entry) => entry.sets > 0)
      .sort((a, b) => b.volume - a.volume);
  }, [exerciseBlocks, workingSets]);

  // Intensity distribution (RPE breakdown)
  const rpeDistribution = useMemo(() => {
    const distribution = { easy: 0, moderate: 0, hard: 0, maximal: 0 };
    workingSets.forEach(set => {
      if (set.rpe <= 6) distribution.easy++;
      else if (set.rpe <= 7) distribution.moderate++;
      else if (set.rpe <= 8) distribution.hard++;
      else distribution.maximal++;
    });
    return distribution;
  }, [workingSets]);

  // Effort timeline (RPE per set in order)
  const effortTimeline = useMemo(() => {
    return workingSets.map((set, index) => ({
      setNumber: index + 1,
      rpe: set.rpe,
      exercise: exerciseBlocks.find(b => b.id === set.exerciseBlockId),
    }));
  }, [workingSets, exerciseBlocks]);

  // Exercise details with sets
  const exerciseDetails = useMemo(() => {
    return exerciseBlocks.map(block => {
      const exercise = (block as any).exercise;
      const sets = workingSets.filter(s => s.exerciseBlockId === block.id);
      const warmupSets = allSets.filter(s => s.exerciseBlockId === block.id && s.isWarmup);

      const isDuration = durationBlockIds.has(block.id);

      // Calculate stats for this exercise. Duration sets: reps carry seconds —
      // no tonnage, no e1RM; maxReps is the longest hold.
      const totalVolume = isDuration
        ? 0
        : sets.reduce((sum, s) => sum + s.weightKg * s.reps, 0);
      const maxWeight = sets.length > 0 ? Math.max(...sets.map(s => s.weightKg)) : 0;
      const maxReps = sets.length > 0 ? Math.max(...sets.map(s => s.reps)) : 0;
      const avgRpe = sets.length > 0
        ? Math.round((sets.reduce((sum, s) => sum + s.rpe, 0) / sets.length) * 10) / 10
        : 0;
      const bestE1RM = !isDuration && sets.length > 0
        ? Math.max(...sets.map(s => e1rmValueFromRpe(s.weightKg, s.reps, s.rpe)))
        : 0;

      // Longest-hold set as a WHOLE row (duration only) — its seconds and
      // load render together; never the pool max of each column, which reads
      // as a hold that was never performed. Ties: heavier load.
      const bestHoldSet = isDuration && sets.length > 0
        ? sets.reduce((best, s) =>
            s.reps > best.reps || (s.reps === best.reps && s.weightKg > best.weightKg)
              ? s
              : best
          )
        : null;

      // Check if this exercise had a PR (never on a deload session). Duration
      // blocks defer to the modality-aware personalRecords list.
      const history = exerciseHistories?.[block.exerciseId || ''];
      const hasPR = isDuration
        ? personalRecords.some((pr) => pr.blockId === block.id)
        : !isDeload && history?.previousBest && bestE1RM > history.previousBest.e1rm;

      // The PR this block earned, if any — the comparison row renders the
      // record's own value, not a pool-wide column max.
      const pr = personalRecords.find((p) => p.blockId === block.id) ?? null;

      return {
        blockId: block.id,
        exerciseId: block.exerciseId,
        name: exercise?.name || 'Unknown exercise',
        muscle: exercise?.primaryMuscle || 'other',
        isDuration,
        sets,
        warmupSets,
        totalVolume,
        maxWeight,
        maxReps,
        avgRpe,
        bestE1RM,
        bestHoldSet,
        pr,
        hasPR,
        targetSets: block.targetSets,
        targetRepsMin: (block as any).targetRepsMin,
        targetRepsMax: (block as any).targetRepsMax,
      };
    }).filter(e => e.sets.length > 0); // Only show exercises with completed sets
  }, [exerciseBlocks, workingSets, allSets, exerciseHistories, isDeload, personalRecords]);

  // Muscles trained this session (blocks with at least one working set),
  // resolved to standard muscle groups — drives the per-muscle feedback rows
  // of the submit payload.
  const trainedMuscles = useMemo<StandardMuscleGroup[]>(() => {
    const seen = new Set<StandardMuscleGroup>();
    const muscles: StandardMuscleGroup[] = [];
    exerciseBlocks.forEach((block) => {
      const hasWorkingSets = workingSets.some((s) => s.exerciseBlockId === block.id);
      if (!hasWorkingSets) return;
      const raw = (block as ExerciseBlock & { exercise?: { primaryMuscle?: string } })
        .exercise?.primaryMuscle;
      const muscle = resolveStandardMuscle(raw);
      if (muscle && !seen.has(muscle)) {
        seen.add(muscle);
        muscles.push(muscle);
      }
    });
    return muscles;
  }, [exerciseBlocks, workingSets]);

  const toggleExerciseExpanded = (blockId: string) => {
    setExpandedExercises(prev => {
      const next = new Set(prev);
      if (next.has(blockId)) {
        next.delete(blockId);
      } else {
        next.add(blockId);
      }
      return next;
    });
  };

  const buildSubmitData = (): SessionSummarySubmitData => ({
    sessionRpe,
    notes,
    // Pump/workload were asked once per muscle in the finish popup and arrive
    // via initialMuscleRatings — forwarded here so the learner receives them
    // through session_muscle_feedback. The pump key is omitted entirely when
    // nothing was rated; workload defaults to "just right".
    muscleFeedback: trainedMuscles.map((muscle) => {
      const pump = initialMuscleRatings?.[muscle]?.pump;
      return {
        muscleGroup: muscle,
        ...(pump !== undefined ? { pump } : {}),
        workload: initialMuscleRatings?.[muscle]?.workload ?? DEFAULT_WORKLOAD,
      };
    }),
    isDeload,
    jointReport:
      jointIssueSeverity === 'minor' || jointIssueSeverity === 'significant'
        ? { severity: jointIssueSeverity, joints: jointIssueJoints }
        : null,
  });

  const handleSubmit = () => {
    if (onSubmit && !submitting) {
      void successHaptic();
      setSubmitting(true);
      onSubmit(buildSubmitData());
    }
  };

  const handleSaveAndViewReport = () => {
    if (onSaveAndViewReport && !submitting) {
      void successHaptic();
      setSubmitting(true);
      onSaveAndViewReport(buildSubmitData());
    }
  };

  // Compact single-row stat strip: sets · reps · duration · volume · kcal.
  // The one place session totals render on either layer.
  const summaryVolume = (() => {
    // Native-unit volume (Phase 3): per-set conversion, not a kg-sum
    // roundtrip that loses storage precision.
    const vol = sumDisplayVolume(
      workingSets.filter((s) => !isDurationSet(s)),
      unit,
      null // Already filtered duration sets
    );
    return vol >= 1000 ? `${(vol / 1000).toFixed(1)}k` : Math.round(vol);
  })();
  const statTiles: Array<{ label: string; value: string | number; tone?: 'warn' }> = [
    { label: 'Duration', value: formatSummaryDuration(duration) },
    { label: 'Sets', value: totalSets },
    { label: 'Reps', value: totalReps },
    { label: `Volume (${weightUnit})`, value: summaryVolume },
    { label: 'kcal burned', value: caloriesBurned },
    ...(personalRecords.length > 0
      ? [{ label: personalRecords.length === 1 ? 'Record' : 'Records', value: personalRecords.length, tone: 'warn' as const }]
      : []),
  ];

  // Session totals as design-system stat tiles (3 per row). The one place
  // session totals render on either layer.
  const statStrip = (
    <div data-testid="session-stat-strip" className="grid grid-cols-3 gap-2">
      {statTiles.map((tile) => (
        <div key={tile.label} className="rounded-card bg-card px-2 py-3 text-center shadow-card">
          <p className={`text-title font-bold leading-7 tabular-nums ${tile.tone === 'warn' ? 'text-status-warn' : 'text-ink'}`}>
            {tile.value}
          </p>
          <p className="text-caption text-ink-2">{tile.label}</p>
        </div>
      ))}
    </div>
  );

  const recap = (() => {
    if (!exerciseDetails.length) return null;
    const flagged = exerciseDetails.find(row => row.sets.some(set => set.feedback?.discomfort));
    const short = exerciseDetails.find(row => row.sets.length < row.targetSets);
    const best = exerciseDetails.find(row => row.pr);
    const next = flagged ? 'Review the discomfort logged for ' + flagged.name + ' before changing targets.'
      : session.isDeload ? 'Deload recorded. Keep this session separate from regular performance comparisons.'
      : short ? short.name + ' finished at ' + short.sets.length + '/' + short.targetSets + ' sets. Check time and recovery before repeating it.'
      : skippedBlocks.length ? 'Review the skipped work before your next session.'
      : 'Confirm your effort on a repeat set next time to make comparisons more useful.';
    return <div className="rounded-xl p-3 bg-fill space-y-1 text-subhead">
      <p className="font-semibold">{best && !session.isDeload ? best.name + ' · personal record' : 'Session recap'}</p>
      <p>{exerciseDetails.filter(row => row.sets.length >= row.targetSets).length} of {exerciseDetails.length} started exercises reached their set targets.</p>
      <p className="text-ink-2">{next}</p>
    </div>;
  })();

  // ---------------------------------------------------------------------------
  // Layer 1: FINISH CARD — one compact screen of capturable-now inputs.
  // All analytics live on the full report (the saved workout's read-only view).
  // ---------------------------------------------------------------------------
  if (!readOnly) {
    const calibrationCount = amrapCalibrations.length;
    const noteworthyParts: string[] = [];
    if (personalRecords.length > 0) {
      noteworthyParts.push(
        `${personalRecords.length} personal record${personalRecords.length > 1 ? 's' : ''}`
      );
    }
    if (calibrationCount > 0) {
      noteworthyParts.push('effort calibration updated');
    }

    return (
      <div className="max-w-lg mx-auto space-y-3" data-testid="finish-card">
        {/* Header: check (or trophy on a PR day) · title · share */}
        <div className="flex flex-col items-center pt-2 text-center">
          <div
            className={`mb-2 flex h-14 w-14 items-center justify-center rounded-full ${
              personalRecords.length > 0 ? 'bg-status-warn-tint text-status-warn' : 'bg-status-ok-tint text-status-ok'
            }`}
            aria-hidden="true"
          >
            {personalRecords.length > 0 ? <IconTrophy size={28} /> : <IconCheck size={28} stroke={2.4} />}
          </div>
          <h2 className="text-title text-ink">Workout complete</h2>
          {onSubmit && (
            <p className="text-subhead text-ink-2" data-testid="summary-saved-note">
              Saved — the questions below are optional.
            </p>
          )}
          <div className="mt-3">
            <ShareWorkoutText input={shareInput} />
          </div>
        </div>

        {/* One compact stat strip */}
        {statStrip}
        {recap}

        {/* Noteworthy one-liner → links into the full report */}
        {noteworthyParts.length > 0 && (
          <button
            type="button"
            data-testid="noteworthy-chip"
            onClick={handleSaveAndViewReport}
            disabled={submitting || !onSaveAndViewReport}
            className="flex w-full items-center gap-3 rounded-card bg-card px-4 py-3 text-left shadow-card disabled:opacity-60"
          >
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[9px] bg-status-warn-tint text-status-warn" aria-hidden="true">
              <IconTrophy size={18} />
            </span>
            <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">
              {noteworthyParts.join(' · ')}
            </span>
            <IconChevronRight size={16} className="flex-shrink-0 text-ink-3" aria-hidden="true" />
          </button>
        )}

        {/* Session RPE — prefilled from the set-derived average */}
        <Card className="!p-4">
          <h3 className="text-body font-semibold text-ink mb-2.5">How hard was this session?</h3>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((rpe) => (
              <button
                key={rpe}
                onClick={() => setSessionRpe(rpe)}
                aria-pressed={sessionRpe === rpe}
                className={`flex-1 min-h-[40px] rounded-[10px] text-subhead font-semibold tabular-nums transition-colors ${
                  sessionRpe === rpe ? 'bg-action text-on-action' : 'bg-fill text-ink hover:brightness-110'
                }`}
              >
                {rpe}
              </button>
            ))}
          </div>
          <p className="text-caption text-ink-2 mt-2 text-center">
            Guessed from your sets — adjust if it felt different
          </p>
        </Card>

        {/* Joint issues — the ONLY proactive joint-pain ask, once per session.
            Skippable by not tapping; a "none" tap records nothing but confirms. */}
        <Card className="!p-4" data-testid="joint-issues-card">
          <h3 className="text-body font-semibold text-ink mb-0.5">
            Any joint issues today?
          </h3>
          <div className="flex items-center gap-1.5 mt-2">
            {(['none', 'minor', 'significant'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  setJointIssueSeverity(option);
                  if (option === 'none') setJointIssueJoints([]);
                }}
                aria-pressed={jointIssueSeverity === option}
                className={`min-h-[36px] rounded-full px-3.5 text-subhead font-medium capitalize transition-colors ${
                  jointIssueSeverity === option ? 'bg-action-tint text-action font-semibold' : 'bg-fill text-ink'
                }`}
                data-testid={`joint-issue-${option}`}
              >
                {option}
              </button>
            ))}
          </div>
          {(jointIssueSeverity === 'minor' || jointIssueSeverity === 'significant') && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-caption text-ink-2">Which:</span>
              {JOINT_PAIN_JOINTS.map((joint) => {
                const selected = jointIssueJoints.includes(joint);
                return (
                  <button
                    key={joint}
                    type="button"
                    onClick={() =>
                      setJointIssueJoints((prev) =>
                        selected ? prev.filter((j) => j !== joint) : [...prev, joint]
                      )
                    }
                    aria-pressed={selected}
                    className={`min-h-[32px] rounded-full px-3 text-caption font-medium transition-colors ${
                      selected ? 'bg-status-bad-tint text-status-bad font-semibold' : 'bg-fill text-ink'
                    }`}
                  >
                    {getJointDisplayName(joint)}
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {/* Deload toggle — mark a light session so it's excluded from
            progression suggestions, e1RM/PR trends and stagnation baselines
            (but still counts toward volume, history and streaks). */}
        <Card className="!p-4">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="flex-1">
              <span className="block text-body font-semibold text-ink">
                This was a deload session
              </span>
              <span className="block text-subhead text-ink-2 mt-0.5">
                Holds light — still counts toward volume, but won&apos;t set PRs or
                anchor next session&apos;s weights.
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isDeload}
              aria-label="This was a deload session"
              onClick={() => setIsDeload((v) => !v)}
              className={`relative inline-flex h-[31px] w-[51px] flex-shrink-0 items-center rounded-full transition-colors ${
                isDeload ? 'bg-action' : 'bg-ink-3/40'
              }`}
            >
              <span
                className={`inline-block h-[27px] w-[27px] transform rounded-full bg-white shadow transition-transform ${
                  isDeload ? 'translate-x-[22px]' : 'translate-x-0.5'
                }`}
              />
            </button>
          </label>
        </Card>

        {/* Notes — collapsed to a single line until tapped */}
        {notesOpen ? (
          <Card className="!p-4">
            <h3 className="text-body font-semibold text-ink mb-2">Session notes</h3>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="How did you feel? Any issues? Wins to celebrate?"
              rows={2}
              autoFocus
              className="w-full px-3 py-2 bg-fill border border-transparent rounded-input text-body text-ink placeholder:text-ink-3 focus:ring-2 focus:ring-action resize-none"
            />
          </Card>
        ) : (
          <button
            type="button"
            onClick={() => setNotesOpen(true)}
            className="w-full min-h-[50px] rounded-card bg-card px-4 text-left text-body font-semibold text-action shadow-card"
          >
            + Add note
          </button>
        )}

        <Button onClick={handleSubmit} size="lg" className="w-full" disabled={submitting}>
          {submitting ? 'Finishing…' : 'Done'}
        </Button>

        {onSaveAndViewReport && (
          <button
            type="button"
            onClick={handleSaveAndViewReport}
            disabled={submitting}
            className="w-full min-h-[44px] text-body font-semibold text-action disabled:opacity-60"
          >
            View full report →
          </button>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Layer 2: FULL REPORT — the saved workout's permanent analytics view
  // (rendered from history / post-save).
  // ---------------------------------------------------------------------------
  return (
    <div className="max-w-lg mx-auto space-y-6" data-testid="session-full-report">
      {/* Header */}
      <div className="text-center relative">
        <div className={`w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center ${
          personalRecords.length > 0
            ? 'bg-status-warn-tint text-status-warn'
            : 'bg-status-ok-tint'
        }`}>
          {personalRecords.length > 0 ? (
            <IconTrophy size={32} aria-hidden="true" />
          ) : (
            <svg className="w-8 h-8 text-status-ok" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          )}
        </div>
        <h2 className="text-title font-bold text-ink">Workout summary</h2>
        <p className="text-ink-2 mt-1">
          {session.completedAt
            ? `Completed ${new Date(session.completedAt).toLocaleDateString()}`
            : 'Viewing past workout'}
        </p>
        <div className="mt-4 flex justify-center">
          <ShareWorkoutText input={shareInput} />
        </div>
      </div>

      {/* Personal Records Celebration */}
      {personalRecords.length > 0 && (
        <Card >
          <div className="flex items-center gap-2 mb-3">
            <IconTrophy size={20} className="text-status-warn" aria-hidden="true" />
            <h3 className="font-semibold text-status-warn">Personal records</h3>
          </div>
          <div className="space-y-2">
            {(showAllPRs ? personalRecords : personalRecords.slice(0, 3)).map((pr, idx) => (
              <div key={idx} className="flex items-center justify-between p-3 bg-card/50 rounded-lg">
                <div>
                  <p className="font-medium text-ink">{pr.exerciseName}</p>
                  <p className="text-caption text-ink-2">
                    {pr.type === 'e1rm' && `New Est. 1RM: ${displayWeight(pr.value)}${weightUnit}`}
                    {pr.type === 'weight' && `New Weight PR: ${displayWeight(pr.value)}${weightUnit}`}
                    {pr.type === 'reps' && `New Reps PR: ${pr.value} reps`}
                    {pr.type === 'duration' && `New Hold PR: ${pr.value}s`}
                    {pr.type === 'form' && 'Form PR: Cleaner technique!'}
                  </p>
                  {pr.formNote && (
                    <p className={`text-caption mt-0.5 ${pr.form === 'clean' ? 'text-status-ok' : 'text-status-warn'}`}>
                      {pr.formNote}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <Badge variant="warning" className="bg-status-warn-tint text-status-warn">
                    {pr.type === 'reps' ? `+${pr.improvement}` : pr.type === 'duration' ? `+${pr.improvement}s` : pr.type === 'form' ? 'Form' : `+${pr.improvement}%`}
                  </Badge>
                </div>
              </div>
            ))}
            {personalRecords.length > 3 && (
              <button
                onClick={() => setShowAllPRs(!showAllPRs)}
                className="text-subhead text-status-warn hover:text-status-warn"
              >
                {showAllPRs ? 'Show less' : `+${personalRecords.length - 3} more PRs`}
              </button>
            )}
          </div>
        </Card>
      )}

      {/* AMRAP Calibration Results */}
      {amrapCalibrations.length > 0 && (
        <Card >
          <div className="flex items-center gap-2 mb-3">
            <IconTarget size={20} className="text-action" aria-hidden="true" />
            <h3 className="font-semibold text-action">RPE calibration results</h3>
          </div>
          <p className="text-caption text-ink-2 mb-4">
            AMRAP sets help calibrate your RPE perception for more accurate training prescriptions.
          </p>
          <div className="space-y-3">
            {amrapCalibrations.map((cal, idx) => {
              // Judgment is confidence-gated; the raw numbers below always show.
              const verdict = getCalibrationVerdict(cal, enhancedAthleteMode);
              const colorClasses = {
                gray: { bg: 'bg-fill/30', text: 'text-ink', border: 'border-sep/50' },
                green: { bg: 'bg-status-ok/20', text: 'text-status-ok', border: 'border-status-ok/30' },
                yellow: { bg: 'bg-status-warn/20', text: 'text-status-warn', border: 'border-status-warn/30' },
                red: { bg: 'bg-status-bad/20', text: 'text-status-bad', border: 'border-status-bad/30' },
              };
              const colors = colorClasses[verdict.color];

              return (
                <div key={idx} className={`p-3 rounded-lg border ${colors.border} ${colors.bg}`}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-medium text-ink">{cal.exerciseName}</span>
                    <Badge variant={verdict.badgeVariant} size="sm">
                      {verdict.badgeLabel}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center mb-2">
                    <div>
                      <p className="text-caption text-ink-2">Predicted</p>
                      <p className="text-headline font-semibold text-ink">{cal.predictedMaxReps.toFixed(0)}</p>
                    </div>
                    <div>
                      <p className="text-caption text-ink-2">Actual</p>
                      <p className="text-headline font-semibold text-ink">{cal.actualMaxReps}</p>
                    </div>
                    <div>
                      <p className="text-caption text-ink-2">Bias</p>
                      <p className={`text-headline font-semibold ${colors.text}`}>
                        {cal.bias >= 0 ? '+' : ''}{cal.bias.toFixed(1)}
                      </p>
                    </div>
                  </div>
                  <p className={`text-caption ${colors.text}`}>{verdict.message}</p>
                  <div className="flex items-center gap-2 mt-2 text-caption text-ink-2">
                    <span>@ {displayWeight(cal.weightKg)}{weightUnit}</span>
                    <span>•</span>
                    <span className="capitalize">{cal.confidenceLevel} confidence</span>
                    <span>•</span>
                    <span>{cal.dataPoints} data points</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Session totals — the single stat strip (same one the finish card shows) */}
      {statStrip}
        {recap}

      {/* Quality Score Ring */}
      {totalSets > 0 && (
        <Card>
          <div className="flex items-center gap-6">
            {/* Circular quality score */}
            <div className="relative w-24 h-24 flex-shrink-0">
              <svg className="w-24 h-24 transform -rotate-90" viewBox="0 0 36 36">
                <path
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  className="text-ink-3"
                />
                <path
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeDasharray={`${qualityScore}, 100`}
                  className={
                    qualityScore >= 80 ? 'text-status-ok' :
                    qualityScore >= 60 ? 'text-action' :
                    qualityScore >= 40 ? 'text-status-warn' : 'text-status-bad'
                  }
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className={`text-title font-bold ${
                  qualityScore >= 80 ? 'text-status-ok' :
                  qualityScore >= 60 ? 'text-action' :
                  qualityScore >= 40 ? 'text-status-warn' : 'text-status-bad'
                }`}>
                  {qualityScore}
                </span>
                <span className="text-caption text-ink-2">Quality</span>
              </div>
            </div>

            {/* Quality breakdown — one row per display bucket, ordered by
                stimulus credit (see lib/training/setQualityDisplay) */}
            <div className="flex-1 space-y-2">
              <p className="text-subhead font-medium text-ink mb-2">Set quality breakdown</p>
              {QUALITY_BREAKDOWN_ROWS.map(({ bucket, name, dotClass }) => {
                const count = qualityBreakdown[bucket] || 0;
                if (count === 0) return null;
                return (
                  <div
                    key={bucket}
                    className="flex items-center gap-2"
                    title={SET_QUALITY_DISPLAY_META[bucket].description}
                  >
                    <div className={`w-3 h-3 rounded-full ${dotClass}`} />
                    <span className="text-subhead text-ink">{count} {name}</span>
                    <span className="text-caption text-ink-2 ml-auto">
                      {Math.round((count / totalSets) * 100)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* Volume by Muscle Group */}
      {volumeByMuscle.length > 0 && (
        <Card>
          <h3 className="text-subhead font-medium text-ink mb-3 flex items-center gap-2">
            <IconBarbell size={16} className="text-ink-2" aria-hidden="true" /> Volume by Muscle
          </h3>
          <div className="space-y-3">
            {volumeByMuscle.slice(0, 5).map(({ muscle, sets, volume }) => {
              const maxVolume = volumeByMuscle[0].volume;
              const percentage = (volume / maxVolume) * 100;
              return (
                <div key={muscle}>
                  <div className="flex justify-between text-subhead mb-1">
                    <span className="text-ink">{muscleDisplayName(muscle)}</span>
                    <span className="text-ink-2">{sets} sets · {displayWeight(volume)}{weightUnit}</span>
                  </div>
                  <div className="h-2 bg-fill rounded-full overflow-hidden">
                    <div
                      className="h-full bg-action rounded-full transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Effort Timeline */}
      {effortTimeline.length > 0 && (
        <Card>
          <h3 className="text-subhead font-medium text-ink mb-3 flex items-center gap-2">
            <IconTrendingUp className="h-4 w-4" stroke={1.75} aria-hidden="true" /> Effort timeline
          </h3>
          <div className="h-20 flex items-end gap-1">
            {effortTimeline.map((point, idx) => {
              const height = (point.rpe / 10) * 100;
              return (
                <div
                  key={idx}
                  className="flex-1 min-w-[4px] rounded-t transition-all duration-300 hover:opacity-80"
                  style={{
                    height: `${height}%`,
                    backgroundColor: point.rpe >= 9 ? '#ef4444' :
                                    point.rpe >= 8 ? '#f97316' :
                                    point.rpe >= 7 ? '#eab308' : '#22c55e'
                  }}
                  title={`Set ${point.setNumber}: RPE ${point.rpe}`}
                />
              );
            })}
          </div>
          <div className="flex justify-between mt-2 text-caption text-ink-2">
            <span>Set 1</span>
            <span>Avg: {avgRpe}</span>
            <span>Set {effortTimeline.length}</span>
          </div>
        </Card>
      )}

      {/* Intensity Distribution */}
      <Card>
        <h3 className="text-subhead font-medium text-ink mb-3 flex items-center gap-2">
          <IconTarget size={16} className="text-ink-2" aria-hidden="true" /> Intensity distribution
        </h3>
        <div className="grid grid-cols-4 gap-2">
          <div className="text-center p-2 bg-status-ok/10 rounded-lg border border-status-ok/20">
            <p className="text-headline font-bold text-status-ok">{rpeDistribution.easy}</p>
            <p className="text-caption text-ink-2">Easy</p>
            <p className="text-caption text-ink-3">RPE 1-6</p>
          </div>
          <div className="text-center p-2 bg-status-warn-tint rounded-lg border border-status-warn/20">
            <p className="text-headline font-bold text-status-warn">{rpeDistribution.moderate}</p>
            <p className="text-caption text-ink-2">Moderate</p>
            <p className="text-caption text-ink-3">RPE 7</p>
          </div>
          <div className="text-center p-2 bg-orange-500/10 rounded-lg border border-orange-500/20">
            <p className="text-headline font-bold text-orange-400">{rpeDistribution.hard}</p>
            <p className="text-caption text-ink-2">Hard</p>
            <p className="text-caption text-ink-3">RPE 8</p>
          </div>
          <div className="text-center p-2 bg-status-bad-tint rounded-lg border border-status-bad/20">
            <p className="text-headline font-bold text-status-bad">{rpeDistribution.maximal}</p>
            <p className="text-caption text-ink-2">Max</p>
            <p className="text-caption text-ink-3">RPE 9-10</p>
          </div>
        </div>
      </Card>

      {/* Exercise Details */}
      {exerciseDetails.length > 0 && (
        <Card>
          <button
            onClick={() => setShowExerciseDetails(!showExerciseDetails)}
            className="w-full flex items-center justify-between mb-3"
          >
            <h3 className="text-subhead font-medium text-ink flex items-center gap-2">
              Exercise Details ({exerciseDetails.length})
            </h3>
            <svg
              className={`w-5 h-5 text-ink-2 transition-transform ${showExerciseDetails ? 'rotate-180' : ''}`}
              fill="none" viewBox="0 0 24 24" stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {showExerciseDetails && (
            <div className="space-y-3">
              {exerciseDetails.map((exercise) => {
                const isExpanded = expandedExercises.has(exercise.blockId);
                return (
                  <div
                    key={exercise.blockId}
                    className="bg-fill/50 rounded-lg overflow-hidden"
                  >
                    {/* Exercise header */}
                    <button
                      onClick={() => toggleExerciseExpanded(exercise.blockId)}
                      className="w-full p-3 flex items-center gap-3 hover:bg-fill transition-colors"
                    >
                      <div className="flex-1 text-left">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-ink">{exercise.name}</span>
                          {exercise.hasPR && (
                            <Badge variant="warning" size="sm" className="bg-status-warn-tint text-status-warn">
                              <IconTrophy size={12} className="inline -mt-0.5" aria-hidden="true" /> PR
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-3 mt-1 text-caption text-ink-2">
                          <span>{muscleDisplayName(exercise.muscle)}</span>
                          <span>•</span>
                          <span>{exercise.sets.length} sets</span>
                          <span>•</span>
                          {exercise.isDuration ? (
                            <span>{exercise.sets.reduce((sum, s) => sum + s.reps, 0)}s total</span>
                          ) : (
                            <span>{displayWeight(exercise.totalVolume)}{weightUnit} vol</span>
                          )}
                          <span>•</span>
                          <span>RPE {exercise.avgRpe}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-headline font-bold text-action">
                          {displayWeight(exercise.maxWeight)}{weightUnit}
                        </p>
                        <p className="text-caption text-ink-2">top weight</p>
                      </div>
                      <svg
                        className={`w-4 h-4 text-ink-2 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        fill="none" viewBox="0 0 24 24" stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    {/* Expanded set details */}
                    {isExpanded && (
                      <div className="px-3 pb-3 border-t border-sep">
                        {/* Quick stats — duration exercises track max seconds
                            at weight, never an e1RM or tonnage */}
                        <div className="grid grid-cols-4 gap-2 py-3">
                          {exercise.isDuration ? (
                            <div className="text-center">
                              {/* One real set: the hold and the load it was
                                  held at come from the same row (a pool-max
                                  pair beside "Top Wt" read as a hold that
                                  never happened). */}
                              <p className="text-subhead font-bold text-ink">
                                {exercise.bestHoldSet ? `${exercise.bestHoldSet.reps}s` : '—'}
                              </p>
                              <p className="text-caption text-ink-2">
                                {exercise.bestHoldSet && exercise.bestHoldSet.weightKg > 0
                                  ? `Best Hold @ ${displayWeight(exercise.bestHoldSet.weightKg)}${weightUnit}`
                                  : 'Best hold'}
                              </p>
                            </div>
                          ) : (
                            <div className="text-center">
                              {/* 0 = no estimate (canonical estimator has no
                                  answer beyond 15 effective reps) — render
                                  absent, never a zero. */}
                              <p className="text-subhead font-bold text-ink">
                                {exercise.bestE1RM > 0 ? <>{displayWeight(exercise.bestE1RM)}{weightUnit}</> : '—'}
                              </p>
                              <p className="text-caption text-ink-2">Est. 1RM</p>
                            </div>
                          )}
                          {exercise.isDuration ? (
                            <div className="text-center">
                              <p className="text-subhead font-bold text-ink">
                                {exercise.sets.reduce((sum, s) => sum + s.reps, 0)}s
                              </p>
                              <p className="text-caption text-ink-2">Total time</p>
                            </div>
                          ) : (
                            <div className="text-center">
                              <p className="text-subhead font-bold text-ink">{exercise.maxReps}</p>
                              <p className="text-caption text-ink-2">Max reps</p>
                            </div>
                          )}
                          {exercise.isDuration ? (
                            <div className="text-center">
                              <p className="text-subhead font-bold text-ink">{displayWeight(exercise.maxWeight)}</p>
                              <p className="text-caption text-ink-2">Top Wt ({weightUnit})</p>
                            </div>
                          ) : (
                            <div className="text-center">
                              <p className="text-subhead font-bold text-ink">{displayWeight(exercise.totalVolume)}</p>
                              <p className="text-caption text-ink-2">Vol ({weightUnit})</p>
                            </div>
                          )}
                          <div className="text-center">
                            <p className="text-subhead font-bold text-ink">{exercise.avgRpe}</p>
                            <p className="text-caption text-ink-2">Avg RPE</p>
                          </div>
                        </div>

                        {/* Set table */}
                        <div className="bg-card/50 rounded-lg overflow-hidden">
                          <table className="w-full text-subhead">
                            <thead>
                              <tr className="text-ink-2 text-caption">
                                <th className="px-2 py-1.5 text-left">Set</th>
                                <th className="px-2 py-1.5 text-center">Weight</th>
                                <th className="px-2 py-1.5 text-center">{exercise.isDuration ? 'Sec' : 'Reps'}</th>
                                <th className="px-2 py-1.5 text-center">RPE</th>
                                <th className="px-2 py-1.5 text-right">Quality</th>
                              </tr>
                            </thead>
                            <tbody>
                              {exercise.warmupSets.length > 0 && (
                                <tr className="text-ink-2 bg-fill/30">
                                  <td colSpan={5} className="px-2 py-1 text-caption">
                                    Warmup: {exercise.warmupSets.length} sets
                                  </td>
                                </tr>
                              )}
                              {exercise.sets.map((set, idx) => {
                                const bucket = displaySetQuality({
                                  quality: set.quality,
                                  rir: set.feedback?.repsInTank,
                                  rpe: set.rpe,
                                });
                                return (
                                <tr
                                  key={set.id}
                                  className={`border-t border-sep ${
                                    bucket === 'stimulative' ? 'bg-status-ok/5' :
                                    bucket === 'maxed' ? 'bg-orange-500/5' :
                                    bucket === 'excessive' ? 'bg-status-bad/5' : ''
                                  }`}
                                >
                                  <td className="px-2 py-1.5 text-ink-2">{idx + 1}</td>
                                  <td className="px-2 py-1.5 text-center font-medium text-ink">
                                    {displayWeight(set.weightKg)}{weightUnit}
                                  </td>
                                  <td className="px-2 py-1.5 text-center text-ink">
                                    {set.reps}
                                  </td>
                                  <td className="px-2 py-1.5 text-center">
                                    <span className={`px-1.5 py-0.5 rounded text-caption font-medium ${
                                      set.rpe >= 9 ? 'bg-status-bad-tint text-status-bad' :
                                      set.rpe >= 8 ? 'bg-orange-500/20 text-orange-400' :
                                      set.rpe >= 7 ? 'bg-status-warn-tint text-status-warn' :
                                      'bg-status-ok-tint text-status-ok'
                                    }`}>
                                      {set.rpe}
                                    </span>
                                  </td>
                                  <td className="px-2 py-1.5 text-right">
                                    <span
                                      className={`text-caption ${QUALITY_CELL[bucket].textClass}`}
                                      title={SET_QUALITY_DISPLAY_META[bucket].description}
                                    >
                                      {QUALITY_CELL[bucket].shortLabel}
                                    </span>
                                  </td>
                                </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* PR comparison: hold time for duration, e1RM otherwise */}
                        {exercise.hasPR && exerciseHistories?.[exercise.exerciseId || '']?.previousBest && (
                          <div className="mt-2 p-2 bg-status-warn-tint rounded-lg">
                            <div className="flex items-center justify-between text-subhead">
                              <span className="flex items-center gap-1 text-status-warn"><IconTrophy size={14} aria-hidden="true" /> New personal record</span>
                              {exercise.isDuration ? (
                                // The progression line shows the winning
                                // record's own value (a weight PR compares
                                // loads, a hold PR compares seconds) — not a
                                // pool-wide column max at an unstated load.
                                exercise.pr?.type === 'weight' ? (
                                  <span className="text-ink">
                                    {displayWeight(exerciseHistories[exercise.exerciseId || ''].previousBest?.weight || 0)}{weightUnit} → <span className="font-bold text-status-warn">{displayWeight(exercise.pr.value)}{weightUnit}</span>
                                  </span>
                                ) : (
                                  <span className="text-ink">
                                    {exerciseHistories[exercise.exerciseId || ''].previousBest?.reps || 0}s → <span className="font-bold text-status-warn">{exercise.pr ? exercise.pr.value : exercise.bestHoldSet?.reps ?? 0}s</span>
                                  </span>
                                )
                              ) : (
                                <span className="text-ink">
                                  {displayWeight(exerciseHistories[exercise.exerciseId || ''].previousBest?.e1rm || 0)}{weightUnit} → <span className="font-bold text-status-warn">{displayWeight(exercise.bestE1RM)}{weightUnit}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* Session RPE */}
      <Card>
        <h3 className="text-subhead font-medium text-ink mb-3">Session RPE</h3>
        <div className="flex items-center gap-3">
          <div className={`px-4 py-2 rounded-lg font-bold text-headline ${
            sessionRpe >= 9
              ? 'bg-status-bad/20 text-status-bad'
              : sessionRpe >= 7
              ? 'bg-status-warn/20 text-status-warn'
              : 'bg-action/20 text-action'
          }`}>
            {sessionRpe}/10
          </div>
          <span className="text-ink-2 text-subhead">
            {sessionRpe >= 9 ? 'Maximum effort' : sessionRpe >= 7 ? 'Hard' : sessionRpe >= 5 ? 'Moderate' : 'Easy'}
          </span>
        </div>
      </Card>

      {/* Notes */}
      {notes && (
        <Card>
          <h3 className="text-subhead font-medium text-ink mb-3">Session notes</h3>
          <p className="text-ink">{notes}</p>
        </Card>
      )}

      {/* Deload flag */}
      {isDeload && (
        <Card>
          <div className="flex items-center gap-2">
            <Badge variant="info" size="sm">Deload</Badge>
            <span className="text-subhead text-ink-2">
              Logged as a deload session — held light on purpose.
            </span>
          </div>
        </Card>
      )}
    </div>
  );
}
