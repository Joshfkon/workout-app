'use client';

import React, { useState, useEffect, useMemo, memo, useRef, useCallback } from 'react';
import { Card, Button, ConfirmModal, InfoTooltip } from '@/components/ui';
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from '@/components/ui/Accordion';
import type { Exercise, ExerciseBlock, SetLog, WeightUnit, SetFeedback, BodyweightData, ExercisePerformanceSnapshot, StandardMuscleGroup, SorenessRating, SetDiscomfort, RepsInTank, SleepQuality, SetType } from '@/types/schema';
import { rpeToRir, rirToRpe } from '@/types/schema';
import { setActiveLogger, clearActiveLogger } from '@/lib/watch/activeLogger';
import {
  displaySetQuality,
  SET_QUALITY_DISPLAY_META,
  type SetQualityDisplay,
} from '@/lib/training/setQualityDisplay';
import { formatSetHistoryLine } from '@/lib/formatSetHistory';
import { SorenessChipRow, JointPainPicker } from './FeedbackChips';
import { filterExercises, dedupeExercisesById } from '@/services/exerciseFilter';
import { convertWeight, formatMuscleName, formatWeightValue, convertWeightForDisplay, inputWeightToKg, roundToPlateIncrement, sumDisplayVolume } from '@/lib/utils';
import { recommendSessionStart, estimateRepsForWeight, fatigueAdjustedE1RM, predictAmrapReps, recommendSeedForSlot, resolveLastRir, isRirLogged, withinSessionAnchor, prescribe, seedRepsAtTarget, type SeedRecommendation } from '@/services/setRecommender';
import {
  nextSetPrescription,
  sessionBestE1RM as sessionBestE1RMKg,
  lastSessionE1RM as lastSessionE1RMKg,
  coldStartE1RM as coldStartE1RMKg,
  toPrevSessionSets,
  repTotalNextSetAt as repTotalNextTargetAt,
  weightEditAnchorE1RM,
  effortBasisIsColdStartOnly,
} from '@/services/prescription/sessionPrescription';
import { framePositionalDelta } from '@/services/suggestionEngine/deltaFraming';
import { inferSetRole, type SetRole } from '@/services/suggestionEngine/setRoles';
import {
  resolveProgressionModel,
  recommendRepTotalSessionStart,
} from '@/services/suggestionEngine/repTotalPolicy';
import { RAMP_LOAD_FRACTION, WORKING_WEIGHT_CLAMP_FRACTION, FATIGUE_E1RM_PER_SET, FATIGUE_E1RM_FLOOR } from '@/services/suggestionEngine/constants';
import { findSimilarExercises, calculateSimilarityScore } from '@/services/exerciseSwapper';
import { filterExercisesByEquipment } from '@/services/equipmentFilter';
import { deriveEquipmentClass } from '@/services/equipmentClass';
import { loadGridForDisplay, suggestedLoadForDisplay } from '@/lib/workout/loadableWeight';
import { useExplicitSmallestPlate } from '@/hooks/useSmallestPlate';
import { detectPlateau, type PlateauDetectionResult, type PlateauGoal } from '@/services/plateauDetector';
import {
  detectProgressionStall,
  detectLoadUnderprescribed,
  type ProgressionHealthSession,
} from '@/services/progressionHealth';
import { getExerciseProgression, type ExerciseProgressionInsight } from '@/services/progressionInsights';
import { generateWarmupProtocol } from '@/services/progressionEngine';
import { resolveIsBodyweight } from '@/services/bodyweightClassification';
import { resolveWarmupLoad, type WarmupLoadMode } from '@/services/warmupEngine';
import { formatSessionTimeOfDay } from '@/services/sessionContext';
import { formatSleepHours, SLEEP_QUALITY_LABELS } from '@/lib/sleep/formatSleep';
import { useUserStore } from '@/stores';
import { useWorkoutStore } from '@/stores/workoutStore';
import type { AdjustedRIRResult } from '@/services/rpeCalibration';
import type { ReadinessModulation } from '@/services/fatigueEngine';
import { lightHaptic } from '@/lib/integrations/notifications';
// setLogTiming: TEMPORARY latency instrumentation (docs/SET_LOGGING_LATENCY_DIAGNOSIS.md)
import { beginSetTiming } from '@/lib/debug/setLogTiming';
import { Input } from '@/components/ui';
import { IconActivity, IconAlertTriangle, IconBarbell, IconBone, IconBook, IconCheck, IconChevronDown, IconCloudPause, IconGripVertical, IconInfoCircle, IconStarFilled } from '@tabler/icons-react';
import { RowOverflowMenu, type RowMenuItem } from './RowOverflowMenu';
import { StabilizerWarningBanner, type StabilizerWarningView } from './StabilizerWarningBanner';
import { InlineRestTimerBar } from './InlineRestTimerBar';
import { DropsetPrompt } from './DropsetPrompt';
import { BodyweightSetEditRow } from './BodyweightSetEditRow';
import { SegmentedControl } from './SegmentedControl';
import { SetLoggerRow, clampToChip, type StickyHint } from './SetLoggerRow';
import { ExerciseHistorySparkline } from './ExerciseHistorySparkline';
import { SuggestionBanner } from './SuggestionBanner';
import {
  accuracyLine,
  expectLine,
  expectedRepsFromLabel,
  nextTimeLine,
  predictionAccuracy,
  predictionOutcome,
  type SetPrediction,
} from './setPrediction';
import { FirstSetGuide } from './FirstSetGuide';
import {
  whyThisWeightLine,
  setChangeLine,
  emptyBarStartLine,
  coldStartSourceLine,
  newEquipmentGuessLine,
  injuryLoadNote,
  isEmptyBarLoad,
  withoutUnbackedHistoryClaims,
  type SetChangeCause,
  type WhyThisWeight,
} from './whyThisWeight';
import { useBeginnerMode } from '@/hooks/useBeginnerMode';
import { injuryNoteFromReason } from '@/services/suggestedWorkout';
import { BEGINNER_WARMUP_EXPLAINER, plainWorkoutText } from '@/lib/beginnerMode';
import { composeNextSetCall, loggedEffortVerdict, type NextSetCall } from '@/services/setRecommendationLine';
import { MOTION_SET_CONFIG, type EffortZone } from '@/services/shared/motion/motionSetConfig';
import { velocityTargetFit, type VelocityTargetFit } from '@/services/shared/motion/setSummary';
import { getSetReps, getSetDuration } from '@/services/shared/setModality';
import { BottomSheet } from './BottomSheet';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';

const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'traps', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'adductors', 'calves', 'abs', 'erectors'];

// Logged-set tint from motion capture: velocity loss vs the target RIR.
const MOTION_FIT_TEXT: Record<VelocityTargetFit, string> = {
  'on-target': 'text-status-ok',
  easier: 'text-ink-2',
  harder: 'text-status-warn',
};
const MOTION_FIT_BAR: Record<Exclude<VelocityTargetFit, 'easier'>, string> = {
  'on-target': 'bg-status-ok',
  harder: 'bg-status-warn',
};
const MOTION_FIT_LABEL: Record<VelocityTargetFit, string> = {
  'on-target': 'slowed about as much as the target',
  easier: 'slowed less than the target',
  harder: 'slowed more than the target',
};

// Compact RIR chips for the inline set editor — discrete values for each RIR level.
const EDIT_RIR_OPTIONS: { value: RepsInTank; label: string }[] = [
  { value: 0, label: '0' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4+' },
];

// Read an exercise's primary muscle defensively: different call sites feed
// ExerciseCard either camelCase (primaryMuscle, mapped) or raw snake_case
// (primary_muscle) data, and DB casing can vary — normalize to lowercase so the
// swap muscle filter matches reliably.
function exercisePrimaryMuscle(ex: { primaryMuscle?: string; primary_muscle?: string }): string {
  return String(ex.primaryMuscle ?? ex.primary_muscle ?? '').toLowerCase();
}

interface ExerciseHistory {
  lastWorkoutDate: string;
  /**
   * When this exercise was worked in that session (ISO) — the first working
   * set's stamp, not the session's completion. Renders as the time of day on
   * the Last Workout block; absent on legacy/queued rows with no stamp.
   */
  lastWorkoutStartedAt?: string | null;
  lastWorkoutSets: {
    weightKg: number;
    reps: number;
    rpe?: number;
    /** ISO stamp of when this set was logged, when recorded. */
    loggedAt?: string | null;
    /** Bodyweight composition, when recorded — drives the "BW+25" display. */
    bw?: { modification: 'none' | 'weighted' | 'assisted'; addedWeightKg?: number; assistanceWeightKg?: number };
  }[];
  /** Working sets from the session BEFORE last — regression-path evidence (Fix 4). */
  priorWorkoutSets?: { weightKg: number; reps: number; rpe?: number }[];
  estimatedE1RM: number;
  personalRecord: { weightKg: number; reps: number; e1rm: number; date: string } | null;
  totalSessions: number;
  /**
   * Estimability of recent normal sets (ADD 2 rep_total auto-classification).
   * "Estimable" = a HIGH-confidence canonical estimate (≤ 12 effective reps);
   * above-cap sets (capped floors that can't track rep progress) count
   * inestimable alongside beyond-domain sets.
   */
  estimableSetCount?: number;
  inestimableSetCount?: number;
  /** Location-scoped calibration (services/progressionScope). */
  progressionScope?: 'global' | 'local';
  /** True when this history was seeded (softened) from another location. */
  estimatedFromOtherLocation?: boolean;
}

interface WarmupSetData {
  setNumber: number;
  percentOfWorking: number;
  targetReps: number;
  purpose: string;
  restSeconds?: number;  // Rest time after this warmup set
  /** Why this set exists (targeted ramp sets name their unpaid dimension) */
  reason?: string;
}

/**
 * Warmup decision from services/warmupEngine — when provided it supersedes
 * the legacy warmupSets prop, and the card ALWAYS renders the decision:
 * protocol table, targeted ramp set with its reason, or the explicit null
 * decision line ("No warmup needed — …"). Never silent empty space.
 */
interface WarmupDecisionData {
  kind: 'full_protocol' | 'partial_protocol' | 'targeted_ramp' | 'none';
  reason: string;
  sets: WarmupSetData[];
}

import {
  getInjuryRisk,
  INJURY_LABELS,
  type InjuryArea,
  type InjuryRisk
} from '@/services/injuryAwareSwapper';
import { getFailureSafetyTier, getRIRFloor } from '@/services/exerciseSafety';
import { getBodyPartDisplayName, getJointDisplayName, jointToBodyPart } from '@/services/discomfortTracker';
import { CONNECTIVE_TISSUE_CAP_NOTE } from '@/services/setPrescription';

interface TemporaryInjury {
  area: string;
  severity: 1 | 2 | 3;
}

// Wrapper to use the intelligent injury swapper service
function getExerciseInjuryRiskFromService(
  exercise: { name: string; primaryMuscle: string },
  injuries: TemporaryInjury[]
): { isRisky: boolean; severity: number; reasons: string[]; risk: InjuryRisk } {
  if (injuries.length === 0) return { isRisky: false, severity: 0, reasons: [], risk: 'safe' };
  
  let worstRisk: InjuryRisk = 'safe';
  let maxSeverity = 0;
  const reasons: string[] = [];
  
  for (const injury of injuries) {
    const risk = getInjuryRisk(
      { 
        id: '', 
        name: exercise.name, 
        primaryMuscle: exercise.primaryMuscle,
        secondaryMuscles: [],
        mechanic: 'compound',
        defaultRepRange: [8, 12] as [number, number],
        defaultRir: 2,
        minWeightIncrementKg: 2.5,
        formCues: [],
        commonMistakes: [],
        setupNote: '',
        movementPattern: '',
        equipmentRequired: [],
      }, 
      injury.area as InjuryArea
    );
    
    if (risk === 'avoid') {
      worstRisk = 'avoid';
      maxSeverity = Math.max(maxSeverity, injury.severity);
      reasons.push(`May aggravate ${INJURY_LABELS[injury.area] || injury.area.replace('_', ' ')}`);
    } else if (risk === 'caution' && worstRisk !== 'avoid') {
      worstRisk = 'caution';
      maxSeverity = Math.max(maxSeverity, injury.severity);
      reasons.push(`Use caution (${INJURY_LABELS[injury.area] || injury.area.replace('_', ' ')})`);
    }
  }
  
  return {
    isRisky: worstRisk !== 'safe',
    severity: maxSeverity,
    reasons: Array.from(new Set(reasons)),
    risk: worstRisk
  };
}

/**
 * The injured area a prefilled load should be cautioned for, in words
 * ("Shoulder"): a check-in injury this exercise may aggravate, else the area
 * the suggested-workout sheet picked around ("For your shoulder: …").
 * Null when neither applies. Pure; exported for tests.
 */
export function injuryAreaForPrefill(
  exercise: { name: string; primaryMuscle: string },
  injuries: TemporaryInjury[],
  injuryNote: string | null
): string | null {
  for (const injury of injuries) {
    if (getExerciseInjuryRiskFromService(exercise, [injury]).isRisky) {
      return INJURY_LABELS[injury.area] || injury.area.replace(/_/g, ' ');
    }
  }
  return injuryNote?.match(/^For your ([^:]+):/)?.[1]?.trim() ?? null;
}

/**
 * Entered load (kg + display label) from the logger's CURRENT stepper values,
 * for the live effort check. Bodyweight modes resolve to the effective load
 * (BW ± modification) — the same basis the logged e1RMs use.
 */
function parseEnteredLoad(args: {
  weightStr: string;
  bwLoadStr: string;
  isBodyweight: boolean;
  weightMode: 'bodyweight' | 'weighted' | 'assisted';
  userBodyweightKg?: number;
  unit: WeightUnit;
  unitLabel: string;
}): { kg: number; label: string } | null {
  const { unit, unitLabel } = args;
  if (args.isBodyweight) {
    if (!args.userBodyweightKg) return null;
    const load = parseFloat(args.bwLoadStr);
    const loadKg = isNaN(load) ? 0 : inputWeightToKg(load, unit);
    if (args.weightMode === 'weighted') {
      return {
        kg: args.userBodyweightKg + loadKg,
        label: `BW +${args.bwLoadStr || '0'} ${unitLabel}`,
      };
    }
    if (args.weightMode === 'assisted') {
      return {
        kg: args.userBodyweightKg - loadKg,
        label: `BW -${args.bwLoadStr || '0'} ${unitLabel}`,
      };
    }
    return { kg: args.userBodyweightKg, label: 'BW' };
  }
  const w = parseFloat(args.weightStr);
  if (isNaN(w) || w <= 0) return null;
  return { kg: inputWeightToKg(w, unit), label: `${args.weightStr} ${unitLabel}` };
}

interface SetCompleteData {
  weightKg: number;
  reps: number;
  rpe: number;
  note?: string;
  setType?: SetType;
  parentSetId?: string;  // For dropsets: the ID of the parent set
  feedback?: SetFeedback;  // New feedback data
  bodyweightData?: BodyweightData;  // Bodyweight-specific data for bodyweight exercises
}

interface ExerciseCardProps {
  exercise: Exercise;
  block: ExerciseBlock;
  sets: SetLog[];
  onSetComplete?: (setData: SetCompleteData) => Promise<string | null> | void;  // Returns set ID for feedback
  onSetEdit?: (setId: string, data: { weightKg: number; reps: number; rpe: number; repsInTank?: RepsInTank; bodyweightData?: BodyweightData }) => void;
  onSetDelete?: (setId: string) => void;
  onSetFeedbackUpdate?: (setId: string, feedback: SetFeedback) => void;  // Update feedback on existing set
  onTargetSetsChange?: (newTargetSets: number) => void;  // Callback to add/remove planned sets
  onExerciseSwap?: (newExercise: Exercise) => void;  // Callback to swap exercise
  onCreateCustomSwap?: (initialName?: string) => void;  // Open custom-exercise creation as part of a swap
  onExerciseDelete?: () => void;  // Callback to delete entire exercise from workout
  onBlockNoteUpdate?: (note: string | null) => void;  // Callback to update exercise block note
  onWarmupComplete?: (restSeconds: number) => void;  // Callback when a warmup set is completed
  availableExercises?: Exercise[];  // All exercises for swap suggestions
  unavailableEquipmentIds?: string[];  // Location equipment blocklist — swap suggestions must respect it
  frequentExerciseIds?: Map<string, number>;  // Exercise usage counts for sorting
  isActive?: boolean;
  unit?: WeightUnit;
  recommendedWeight?: number;  // AI-suggested weight in kg
  previousSets?: { weightKg: number; reps: number; rpe?: number }[];  // Previous workout's sets for this exercise
  exerciseHistory?: ExerciseHistory;  // Historical data for this exercise
  /**
   * Sleep logged for the night BEFORE the last session (services/sessionContext
   * picks the night). Null when that night wasn't logged; undefined when sleep
   * lookup didn't run.
   */
  lastWorkoutSleep?: { hours: number; quality: SleepQuality } | null;
  /**
   * Whether the user logs sleep at all. Only then is a missing night worth
   * saying out loud ("sleep not logged") — a user who never touches the sleep
   * log shouldn't get a nag line on every exercise.
   */
  sleepLoggingActive?: boolean;
  warmupSets?: WarmupSetData[];  // Warmup protocol for this exercise (legacy path)
  warmupDecision?: WarmupDecisionData;  // Per-dimension warmup decision (supersedes warmupSets)
  workingWeight?: number;  // Working weight in kg for warmup calculations
  showSwapOnMount?: boolean;  // Auto-show swap modal when mounted (for injury-related swaps)
  currentInjuries?: TemporaryInjury[];  // Current injuries to filter swap suggestions
  onExerciseNameClick?: () => void;  // Callback when exercise name is clicked
  /** Opens the exercise's form guide (info view, About tab): the "How to do it" link. */
  onHowToClick?: () => void;
  /**
   * Shown-once first-set walkthrough (FirstSetGuide), keyed per user. The
   * page passes it to the active card only while the user has never logged
   * a working set; null/absent = no guide.
   */
  firstSetGuideTourId?: string | null;
  // Rest timer state for inline display
  showRestTimer?: boolean;
  timerSeconds?: number;
  timerInitialSeconds?: number;
  timerIsRunning?: boolean;
  timerIsFinished?: boolean;
  timerIsSkipped?: boolean;
  timerRestedSeconds?: number;
  onShowTimerControls?: () => void;
  // Dropset state from parent (auto-triggered after main set completion)
  pendingDropset?: {
    parentSetId: string;
    parentWeight: number;
    blockId: string;
    dropNumber: number;
    totalDrops: number;
  } | null;
  onDropsetCancel?: () => void;
  onDropsetStart?: () => void;  // Called when manual dropset is started (to stop timer)
  // Bodyweight exercise support
  userBodyweightKg?: number;  // User's current bodyweight for bodyweight exercises
  // Mid-workout weigh-in for the no-bodyweight-on-record state: the card
  // collects the number, the parent persists it (today's weight_log row) and
  // hands it back down as userBodyweightKg, which unlocks Weighted/Assisted.
  // Must be identity-stable (the memo comparator ignores callbacks).
  onBodyweightLogged?: (weightKg: number) => Promise<void> | void;
  // RPE calibration - full adjustment result (prescribed RIR + reason) based on user's bias
  adjustedRir?: AdjustedRIRResult;
  // Readiness easing for this session (rirDelta + banner copy), from applyReadinessModulation
  readinessModulation?: ReadinessModulation | null;
  // Per-session performance history for plateau detection (services/plateauDetector)
  performanceSnapshots?: ExercisePerformanceSnapshot[];
  // Per-session summaries for the stall / load-appropriateness detectors
  // (services/progressionHealth) — snapshot-independent, so rep_total
  // exercises with no estimable e1RM are covered. Oldest first.
  progressionHealthSessions?: ProgressionHealthSession[];
  // User-marked "different equipment" session dates for this exercise —
  // explicit trend-segment boundaries both analyzers must honor even when
  // the level shift is below the detection heuristic.
  equipmentBoundaries?: string[];
  // Name of the machine/location this exercise is pinned to, when it differs
  // from the session's (exercise_blocks.location_id). Present only for a real
  // override, so the last-session line can say "at Annex" instead of the
  // session-relative "here", which would be wrong.
  locationOverrideName?: string | null;
  // Where this exercise is being performed (block override, else the
  // session's gym). Machine lifts' history sparkline plots only this gym's
  // track, so another gym's machine never draws as a regression.
  currentLocationId?: string | null;
  machineLocationName?: string | null;
  // Diet phase for plateau detection: gains expected on a bulk, holding
  // strength counts as progress on a cut
  userGoal?: PlateauGoal;
  // One-tap plateau action: update the block's target rep range
  onRepRangeChange?: (range: [number, number]) => void;
  // AMRAP suggestion - indicates this is the last set and user should push to failure
  isAmrapSuggested?: boolean;  // If true, pre-fill RPE with 9.5 as a target
  /**
   * Show the quiet one-line "last set: as many reps as you can" note under
   * the active set's logger (replaces the page's loud AMRAP card). OK keeps
   * the AMRAP prefill for the set; Skip drops the suggestion.
   */
  amrapPrompt?: boolean;
  onAmrapAccept?: () => void;
  onAmrapDismiss?: () => void;
  // Plate calculator
  onPlateCalculatorOpen?: (initialWeightKg?: number) => void;  // Callback to open plate calculator modal
  // Per-set write status (P0-2): drives the saved/saving/queued glyph on
  // completed set lines. Sets absent from the map (loaded from DB) are saved.
  setSyncStatus?: Record<string, SetSyncStatus>;
  /**
   * Optional extra node rendered under each COMPLETED set's history row
   * (e.g. the motion-capture Observations block). Never rendered on the
   * active set card. Must be referentially stable (the card is memoized).
   */
  completedSetExtra?: (set: SetLog) => React.ReactNode;
  /**
   * Motion capture (experimental): the Start/Stop control, rendered under
   * the active set's logger row.
   */
  motionCaptureSlot?: React.ReactNode;
  /**
   * Identity of the slot's visible state (e.g. "recording:7"). The slot is a
   * fresh element every page render, so the memo comparator keys on this
   * instead of the node.
   */
  motionCaptureSlotKey?: string;
  /**
   * Sensor-counted reps from the last capture Stop (`nonce` changes per
   * capture). Prefills the active rep field unless the lifter already typed
   * one — then it is offered instead. The field stays editable and the
   * typed number is what gets logged. `rir` (when the capture supports an
   * estimate) preselects the RIR chip the same way — see SetLoggerRow.
   */
  motionRepPrefill?: { nonce: number; reps: number; rir?: RepsInTank | null } | null;
  /**
   * Motion capture per completed set id: the row's sensor-icon tint and the
   * optional muted cue line (top coach cue, severity ≥ 2 only). Memoized
   * per block by the page.
   */
  motionSets?: Record<string, { tone: 'ok' | 'low' | 'raw'; cue: string | null; zone?: EffortZone | null }>;
  /**
   * Coach read of the MOST RECENT completed set: merged into the banner
   * ("{verdict} → W × R"); the effort finding may hold an engine "add".
   */
  motionLatest?: {
    setId: string;
    verdictShort: string | null;
    effort: { zone: 'easy' | 'moderate' | 'hard' | 'near-failure'; disagreement: 'more_than_logged' | 'harder_than_logged' | null } | null;
  } | null;
  /** Full coach feedback sheet for a set (opened from its sensor icon / cue line). */
  renderMotionSheet?: (args: { setId: string; nextSetCall: string | null; onClose: () => void }) => React.ReactNode;
  // Reports the active set's live suggestion (the SuggestionBanner values,
  // e.g. "60 kg × 7") so the page's sticky rest bar shows the same target
  // instead of the block's stale planned weight. Called with null when no
  // active suggestion is shown.
  onActiveSuggestionChange?: (label: string | null) => void;
  // Enhanced Athlete Mode: does NOT change any prescription here — only
  // surfaces an inline note when the joint-stress RIR floor binds (the
  // floor itself never reads this flag; see services/exerciseSafety.ts).
  enhancedAthleteMode?: boolean;
  // Deload session: the banner holds the reduced deload load instead of
  // prescribing progression, and the rationale copy says so
  // ("deload — reduced load this session").
  isDeloadSession?: boolean;
  // Start-of-session soreness prompt for this exercise's primary muscle
  // (first exercise per muscle only; parent enforces the once-per-session cap).
  // `answered` renders the collapsed ✓ line instead of the chips.
  sorenessPrompt?: {
    muscle: StandardMuscleGroup;
    displayName: string;
    answered?: SorenessRating | null;
  } | null;
  onSorenessAnswer?: (muscle: StandardMuscleGroup, rating: SorenessRating) => void;
  // Recovery status for all involved muscles (primary + secondaries) with recent
  // training. Shows muscles that are recovering or fatigued.
  muscleReadiness?: Array<{ muscle: StandardMuscleGroup; displayName: string; status: string }>;
  // Exercise-level pain pattern notice (≥3 flags in 6 weeks): one-time,
  // dismissible, links to the swap picker's Similar tab.
  painNotice?: { joint: string; count: number } | null;
  onPainNoticeDismiss?: () => void;
  // Pre-set stabilizer-fatigue warning (services/muscleRecovery stabilizer
  // channel): the page owns detection, event logging and per-session
  // dismissal (workoutStore.stabilizerWarnings); the card only renders it.
  stabilizerWarning?: StabilizerWarningView | null;
  onStabilizerWarningDismiss?: (muscle: StandardMuscleGroup) => void;
  // Set-level joint pain on COMPLETED rows: parent persists the feedback and
  // records the pain event.
  onSetJointPain?: (setId: string, discomfort: SetDiscomfort) => void;
  // Cold start (no logged history for this exercise): the transfer-aware
  // estimate computed by the page. Supersedes the block's stored target (which
  // may predate transfer estimation) and names its source rung in the banner
  // ("estimated from your Lying Leg Curl strength" vs "from your training
  // profile"), so the user knows where the number came from.
  coldStartSuggestion?: ColdStartSuggestion;
  // --- Compact title-row chrome (the page's old standalone header row folded
  // into the card's own title row). All of these are page-owned wiring; the
  // card only positions them. The old position badge / set-count badge /
  // superset slot letter render in the exercise info view (and the page's
  // collapsed row) instead of this title row. ---
  // This block's index in the page's block array, passed back to the drag and
  // menu callbacks below.
  listIndex?: number;
  // True while the page shows this block as a collapsed list row and hides the
  // card with CSS (kept mounted so in-progress set inputs survive collapse).
  // Gates the controls that would otherwise duplicate the collapsed row's
  // (row-menu-trigger testid).
  isCollapsed?: boolean;
  // Drag-activation handlers for the title-row grip. Must be identity-stable
  // (latest-ref wrappers in the page): the memo comparator ignores them.
  onDragHandleStart?: (index: number, clientY: number) => void;
  onDragHandleEnd?: () => void;
  onDragHandleCancel?: () => void;
  // Builds the row overflow (⋮) menu items. Identity-stable, called at render.
  getMenuItems?: (index: number) => RowMenuItem[];
  // Collapse chevron handler (page collapse UI state). Identity-stable.
  onToggleCollapse?: (blockId: string) => void;
}

/** Cold-start estimate + provenance for a no-history exercise. */
export interface ColdStartSuggestion {
  weightKg: number;
  /** Short banner reason naming the estimation source. */
  reason: string;
  /** Full rationale sentence for the info sheet. */
  explanation: string;
  /** Name of the logged lift the estimate transferred from, when it did. */
  transferFrom?: string;
  /** Which estimation rung produced the number, so the source line can name it plainly. */
  estimateSource?: 'direct_history' | 'related_exercise' | 'strength_standards' | 'bodyweight_ratio' | 'calibration' | 'exercise_transfer';
  /**
   * The engine made this number lighter on purpose (cold-start headroom /
   * low-confidence discount — WorkingWeightRecommendation.startsLight). Only
   * then may the card say the estimate is on the light side.
   */
  startsLight?: boolean;
  /**
   * Set when this is a machine with no confirmed sets at this gym: the
   * number is an educated guess on new equipment, and the card says so.
   * `fromGym` names the other gym the estimate came from, when it did.
   */
  newEquipment?: { gymName: string | null; fromGym: string | null };
}

/** Write status of a logged set (offline outbox, P0-2). */
/**
 * 'failed' = the server refused the write and the outbox parked it: the set
 * is still on this phone, but it is NOT on the server and will not get there
 * by waiting. Never rendered as saved.
 */
export type SetSyncStatus = 'saving' | 'saved' | 'queued' | 'failed';

// PERFORMANCE: Memoized component to prevent unnecessary re-renders

/**
 * Past this many reps a weight edit stops refilling the reps field. The
 * rep-max curve is only trustworthy to ~15 effective reps; well beyond it
 * (a 45 lb edit against a 123 lb est. max read "~50 reps") the number is
 * noise, so the field keeps its value and the note says why. A block whose
 * own target range goes higher keeps refilling up to that range.
 */
const WEIGHT_EDIT_MAX_REPS = 20;

/** A shown load more than this fraction above the engine's counts as rounded up. */
const GRID_ROUND_UP_TOLERANCE = 0.005;

/** Plain words for what a cold-start estimate rests on (weightEstimationEngine sources). */
const COLD_START_BASIS: Record<string, string> = {
  related_exercise: 'similar lifts you’ve logged',
  strength_standards: 'typical strength for your experience and bodyweight',
  bodyweight_ratio: 'your bodyweight',
  calibration: 'your strength test',
};

export const ExerciseCard = memo(function ExerciseCard({
  exercise,
  block,
  sets,
  onSetComplete,
  onExerciseNameClick,
  onHowToClick,
  firstSetGuideTourId = null,
  onSetEdit,
  onSetDelete,
  onSetFeedbackUpdate,
  onTargetSetsChange,
  onExerciseSwap,
  onCreateCustomSwap,
  onExerciseDelete,
  onBlockNoteUpdate,
  onWarmupComplete,
  warmupDecision,
  availableExercises = [],
  unavailableEquipmentIds = [],
  frequentExerciseIds = new Map(),
  isActive = false,
  unit = 'kg',
  recommendedWeight,
  previousSets = [],
  exerciseHistory,
  lastWorkoutSleep,
  sleepLoggingActive = false,
  warmupSets = [],
  workingWeight = 0,
  showSwapOnMount = false,
  currentInjuries = [],
  showRestTimer = false,
  timerSeconds = 0,
  timerInitialSeconds = 0,
  timerIsRunning = false,
  timerIsFinished = false,
  timerIsSkipped = false,
  timerRestedSeconds = 0,
  onShowTimerControls,
  pendingDropset = null,
  onDropsetCancel,
  onDropsetStart,
  userBodyweightKg,
  onBodyweightLogged,
  adjustedRir,
  readinessModulation,
  setSyncStatus,
  completedSetExtra,
  motionCaptureSlot,
  motionRepPrefill = null,
  motionSets,
  motionLatest = null,
  renderMotionSheet,
  performanceSnapshots,
  progressionHealthSessions,
  equipmentBoundaries,
  locationOverrideName,
  currentLocationId,
  machineLocationName,
  userGoal,
  onRepRangeChange,
  isAmrapSuggested = false,
  amrapPrompt = false,
  onAmrapAccept,
  onAmrapDismiss,
  onPlateCalculatorOpen,
  onActiveSuggestionChange,
  enhancedAthleteMode = false,
  isDeloadSession = false,
  coldStartSuggestion,
  sorenessPrompt = null,
  onSorenessAnswer,
  muscleReadiness = [],
  painNotice = null,
  onPainNoticeDismiss,
  stabilizerWarning = null,
  onStabilizerWarningDismiss,
  onSetJointPain,
  listIndex,
  isCollapsed = false,
  onDragHandleStart,
  onDragHandleEnd,
  onDragHandleCancel,
  getMenuItems,
  onToggleCollapse,
}: ExerciseCardProps) {
  // Prescribed RIR: calibration-adjusted target when available, eased further
  // by the session's readiness modulation (Phase 1.3/1.5 fold-in).
  const baseTargetRir = adjustedRir?.hasAdjustment ? adjustedRir.prescribedRIR : block.targetRir;
  const effectiveTargetRir = Math.max(
    0,
    Math.min(4, baseTargetRir + (readinessModulation?.rirDelta ?? 0))
  );

  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  // Inline "How to do it": the exercise's own form cues, opened in place.
  const [showHowTo, setShowHowTo] = useState(false);
  const [jointPickerSetId, setJointPickerSetId] = useState<string | null>(null);
  // Warmup checkmarks live in the workout store (persisted) so switching
  // exercises, remounting, or reloading never wipes them; they expire only
  // once ~15 min stale (expireStaleWarmupCompletions). Keyed by block AND
  // exercise: a mid-workout swap keeps the block id while changing the
  // exercise, and the replacement's protocol must start unchecked. The
  // rendered Set is derived below, after warmupRows, so checkmarks recorded
  // for set numbers a recomputed protocol no longer prescribes are ignored.
  const warmupStoreKey = `${block.id}:${exercise.id}`;
  const warmupCompletionTimes = useWorkoutStore((s) => s.warmupCompletions[warmupStoreKey]);
  const toggleWarmupCompletion = useWorkoutStore((s) => s.toggleWarmupCompletion);
  const completeAllWarmupsInStore = useWorkoutStore((s) => s.completeAllWarmups);
  const expireStaleWarmupCompletions = useWorkoutStore((s) => s.expireStaleWarmupCompletions);
  const [editingWarmupId, setEditingWarmupId] = useState<number | null>(null);
  const [customWarmupWeights, setCustomWarmupWeights] = useState<Map<number, number>>(new Map());
  const [warmupWeightInput, setWarmupWeightInput] = useState('');
  const [isWarmupExpanded, setIsWarmupExpanded] = useState(false);
  const [showRpeGuide, setShowRpeGuide] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const { inset: swapKeyboardInset, scrollContainerRef: swapSheetRef } =
    useKeyboardInset<HTMLDivElement>(showSwapModal);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [swapTab, setSwapTab] = useState<'similar' | 'browse'>('similar');
  const [swapSearch, setSwapSearch] = useState('');
  const [isCompletingSet, setIsCompletingSet] = useState(false); // Prevent double-clicks
  // Synchronous twin of isCompletingSet, shared by every path that logs a set
  // (normal, auto dropset prompt, manual dropset): state only flips on the
  // next render, a ref flips now.
  const setLogLockRef = useRef(false);
  const [dropsetMode, setDropsetMode] = useState<{ parentSetId: string; parentWeight: number } | null>(null);
  // Plateau suggestions bottom sheet (opened from the header pill)
  const [showPlateauSheet, setShowPlateauSheet] = useState(false);
  // Expanded last-session history detail (behind the header meta line)
  const [showHistory, setShowHistory] = useState(false);

  // Note editing state
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteText, setNoteText] = useState(block.note || '');

  // Sync noteText when block.note changes
  useEffect(() => {
    setNoteText(block.note || '');
  }, [block.note]);

  // Auto-show swap modal when showSwapOnMount is true
  useEffect(() => {
    if (showSwapOnMount) {
      setShowSwapModal(true);
    }
  }, [showSwapOnMount]);
  
  // When this exercise becomes active, EXPIRE stale warmup checkmarks rather
  // than wiping them: switching exercises and coming back within the ~15 min
  // warmth window (services/warmupEngine.WARMTH_HALF_LIFE_MINUTES) keeps the
  // ramp progress; only a block whose freshest checkmark has gone stale
  // resets, because the muscle has cooled and the ramp is worth redoing.
  const prevIsActiveRef = useRef(isActive);
  useEffect(() => {
    if (isActive) {
      expireStaleWarmupCompletions(warmupStoreKey);
      // Only re-expand on an inactive -> active transition, preserving the
      // collapsed-by-default initial mount.
      if (!prevIsActiveRef.current) {
        setIsWarmupExpanded(true);
      }
    }
    prevIsActiveRef.current = isActive;
  }, [isActive, warmupStoreKey, expireStaleWarmupCompletions]);

  const [swapMuscleFilter, setSwapMuscleFilter] = useState('');
  const [editWeight, setEditWeight] = useState('');
  const [editReps, setEditReps] = useState('');
  const [editRpe, setEditRpe] = useState('');
  const [editRir, setEditRir] = useState<RepsInTank | null>(null);
  // RIR shown when editing began — RPE/feedback only change if the user taps
  // a different chip, so weight/reps-only edits never mutate effort data.
  const editInitialRirRef = useRef<RepsInTank | null>(null);
  
  // Swipe to delete state
  const [swipeState, setSwipeState] = useState<{
    setId: string | null;
    startX: number;
    currentX: number;
    isSwiping: boolean;
  }>({ setId: null, startX: 0, currentX: 0, isSwiping: false });
  // Set armed for deletion: the row stays slid open revealing a Delete button
  // that must be tapped to confirm. Swiping alone never deletes.
  const [confirmDeleteSetId, setConfirmDeleteSetId] = useState<string | null>(null);
  // Suppress the click some browsers fire on the row right after a swipe ends,
  // which would otherwise instantly dismiss the just-revealed Delete button.
  const justSwipedRef = useRef(false);

  // Shared, de-duped candidate pool for BOTH swap tabs. The page feeds
  // availableExercises as blocks.map(b => b.exercise).concat(fullLibrary), so an
  // exercise both in the workout and the library appears twice — de-dupe by id
  // once here so neither the Similar nor the Browse list can render a row (or a
  // React key) twice.
  const swapCandidates = useMemo(
    () => dedupeExercisesById(availableExercises).filter(ex => ex.id !== exercise.id),
    [availableExercises, exercise.id]
  );

  // Calculate similar exercises for swap suggestions, filtering out injury-risky
  // ones and exercises the current location has no equipment for
  const similarExercises = useMemo(() => {
    if (swapCandidates.length === 0) return [];

    const equipmentFeasible = filterExercisesByEquipment(
      swapCandidates.map(ex => ({ ...ex, equipment: ex.equipmentRequired })),
      unavailableEquipmentIds
    );

    const similar = findSimilarExercises(exercise, equipmentFeasible)
      .slice(0, 15) // Get more to filter
      .map(ex => {
        const injuryRisk = getExerciseInjuryRiskFromService({ name: ex.name, primaryMuscle: ex.primaryMuscle }, currentInjuries);
        return {
          exercise: ex,
          score: calculateSimilarityScore(exercise, ex),
          injuryRisk
        };
      });
    
    // Sort: safe exercises first, then by similarity score
    return similar.sort((a, b) => {
      // Safe exercises come first
      if (!a.injuryRisk.isRisky && b.injuryRisk.isRisky) return -1;
      if (a.injuryRisk.isRisky && !b.injuryRisk.isRisky) return 1;
      // Then by severity (lower is better)
      if (a.injuryRisk.severity !== b.injuryRisk.severity) {
        return a.injuryRisk.severity - b.injuryRisk.severity;
      }
      // Then by similarity score
      return b.score - a.score;
    }).slice(0, 8);
  }, [exercise, swapCandidates, unavailableEquipmentIds, currentInjuries]);
  
  // Count safe alternatives
  const safeAlternatives = similarExercises.filter(s => !s.injuryRisk.isRisky);
  const hasInjuries = currentInjuries.length > 0;

  // Browse-tab results: the shared filter (query composes with the muscle chip;
  // query matches name/muscles/equipment case-insensitively), then frequency /
  // A-Z sort. Fed from the de-duped pool so rows and keys stay unique. An empty
  // result renders a proper empty state — never the unfiltered list.
  const swapBrowseResults = filterExercises(swapCandidates, {
    query: swapSearch,
    muscleGroup: swapMuscleFilter || null,
  }).sort((a, b) => {
    const freqA = frequentExerciseIds.get(a.id) || 0;
    const freqB = frequentExerciseIds.get(b.id) || 0;
    if (freqA !== freqB) return freqB - freqA;
    return a.name.localeCompare(b.name);
  });

  // State for pending set inputs (one per pending set)
  const [pendingInputs, setPendingInputs] = useState<{
    weight: string;
    reps: string;
    rpe: string;
  }[]>([]);

  const completedSets = sets.filter((s) => !s.isWarmup && s.setType !== 'warmup');
  const pendingSetsCount = Math.max(0, block.targetSets - completedSets.length);

  // Within-session next-set recommendation (services/setRecommender.ts).
  // Anchor on the freshest/strongest E1RM this exercise so late-set predictions
  // aren't double-fatigued.
  const sessionBestE1RM = useMemo(
    () => sessionBestE1RMKg(completedSets, effectiveTargetRir, exercise.exerciseType),
    [completedSets, effectiveTargetRir, exercise.exerciseType]
  );

  // Prescription e1RM ladder (unified prescribe() contract, services/setRecommender):
  //   1. session-best — a set logged THIS session (sessionBestE1RM above);
  //   2. last-session resolved — best Epley e1RM from the previous session's
  //      sets at their logged effort;
  //   3. cold-start estimate — the e1RM implied by the transfer/profile
  //      ladder's suggested weight at the mid of the rep range.
  // The stored all-time estimatedE1RM is for display and the session-start
  // WEIGHT pick only: it can disagree with the on-screen suggestion (older
  // era, other implement, different formula), so it never answers a weight
  // edit — that inconsistency is what saturated the rep estimate into the
  // constant "× 20". With no rung available, weight edits leave reps untouched.
  const lastSessionE1RM = useMemo(
    () => lastSessionE1RMKg(previousSets, effectiveTargetRir, exercise.exerciseType),
    [previousSets, effectiveTargetRir, exercise.exerciseType]
  );

  const coldStartE1RM = useMemo(
    () =>
      coldStartE1RMKg(
        coldStartSuggestion?.weightKg,
        block.targetRepRange,
        effectiveTargetRir,
        exercise.exerciseType
      ),
    [coldStartSuggestion, block.targetRepRange, effectiveTargetRir, exercise.exerciseType]
  );

  // Grade the next set against the effort ACTUALLY logged on `last` — read from
  // the persisted set record (feedback.repsInTank first, then rpe), never the
  // prescribed/target RIR. `resolveLastRir` is the single read-path source.
  // Cold start = first-ever session of this exercise (no logged history). The
  // starting weight was an estimate, so within-session adaptation is aggressive:
  // an easy-rated set bumps the load even mid-range (services/setRecommender).
  const isColdStartExercise = (exerciseHistory?.totalSessions ?? 0) === 0;

  // `positionOffset` = which pending slot is being prescribed, relative to the
  // next set (0 = next). Position matching (Phase A) targets each slot from
  // the SAME set position last session, so later pending slots get their own
  // positional target instead of a copy of the next set's.
  const recommendNext = (
    last: { weightKg: number; reps: number; rpe?: number; feedback?: SetFeedback },
    positionOffset = 0
  ) =>
    nextSetPrescription({
      last,
      positionOffset,
      targetRepRange: block.targetRepRange,
      targetRir: effectiveTargetRir,
      completedSets,
      previousSets,
      plannedSetCount: block.targetSets,
      exercise: {
        exerciseType: exercise.exerciseType,
        // Resolved, not the raw flag — see isBodyweightExercise below.
        isBodyweight: isBodyweightExercise,
        minWeightIncrementKg: exercise.minWeightIncrementKg,
        availableIncrementsKg: exercise.availableIncrementsKg,
      },
      coldStart: isColdStartExercise,
      repTotal: repTotalMode ? { plan: repTotalPlan } : undefined,
    });

  // RPE→RIR adapter for the recommender's AMRAP prediction.
  const amrapReps = (last: { reps: number; rpe?: number }) =>
    predictAmrapReps(
      // Single RPE→RIR conversion app-wide (rpeToRir), not a linear 10 − rpe.
      { reps: last.reps, rir: last.rpe != null ? Math.max(0, rpeToRir(last.rpe)) : undefined },
      block.targetRepRange
    );

  // Check if this is a bodyweight exercise
  // Use type assertion to access bodyweight properties that may exist on the exercise
  const exerciseWithBodyweight = exercise as any;
  // Shared classifier (services/bodyweightClassification#resolveIsBodyweight): the
  // is_bodyweight flag is a positive signal only, with equipment class and —
  // for timed holds — the absence of any external-load signal as the fallback.
  // Without that fallback a dead hang asks for a load it doesn't have.
  const isBodyweightExercise = resolveIsBodyweight({
    isBodyweight: exerciseWithBodyweight.isBodyweight,
    equipment: exerciseWithBodyweight.equipment,
    equipmentRequired: exerciseWithBodyweight.equipmentRequired,
    name: exercise.name,
    exerciseType: exercise.exerciseType,
  });
  // For bodyweight exercises without a specific bodyweightType set, default to allowing both weighted and assisted
  // This handles exercises like pull-ups, dips that can be done weighted or with assistance
  const bodyweightType = exerciseWithBodyweight.bodyweightType;
  const canAddWeight = isBodyweightExercise && (bodyweightType === 'weighted_possible' || bodyweightType === 'both' || !bodyweightType);
  const canUseAssistance = isBodyweightExercise && (bodyweightType === 'assisted_possible' || bodyweightType === 'both' || !bodyweightType);
  const isPureBodyweight = isBodyweightExercise && bodyweightType === 'pure';

  // Check if this is a duration-based exercise (plank, hold, etc.)
  // These exercises track seconds instead of reps
  const isDurationBased = exercise.exerciseType === 'duration_based';

  // Warmup fallback weight: with no calibrated working weight for this
  // exercise (cold start in the "find working weight" state), fall back to
  // the weight typed into the active set input so the warmup protocol can
  // still render as percentages of the load the user is about to attempt.
  const typedFirstSetWeightKg = useMemo(() => {
    if (isBodyweightExercise) return 0;
    const typed = parseFloat(pendingInputs[0]?.weight ?? '');
    return Number.isFinite(typed) && typed > 0 ? inputWeightToKg(typed, unit) : 0;
  }, [isBodyweightExercise, pendingInputs, unit]);

  // Externally loaded basis. Bodyweight exercises rebase this onto BW ±
  // modification below (warmupWorkingWeightKg) — for them the page's
  // target_weight_kg is an estimator number that isn't the load they lift.
  const externalWarmupWorkingWeightKg = workingWeight > 0 ? workingWeight : typedFirstSetWeightKg;

  // A protocol the page generated with workingWeight 0 collapsed to the
  // single <20 kg "light activation" set — rebuild it from the typed weight
  // so the set count and percentages match the actual load. A non-empty
  // warmupSets prop is the page's eligibility signal (first exercise for a
  // not-yet-warm muscle), so an empty prop stays empty here.
  //
  // When a warmupDecision is provided it is authoritative: its sets render
  // as-is (including an intentionally empty list — the null decision).
  //
  // One exception, mirroring the legacy fallback below: a protocol-shaped
  // decision computed with NO known working weight was step-shaped for the
  // engine's 60 kg placeholder. Once the user types their actual first-set
  // weight, rebuild the step ladder from that load (a 30 kg load needs the
  // two-step 50/75 ramp, not the 60 kg three-step one). The decision's kind
  // and reason stand; only the ladder is re-derived. Targeted ramp sets are
  // single percentage sets and rescale cleanly — they pass through.
  const effectiveWarmupSets = useMemo(() => {
    if (warmupDecision) {
      const isProtocolShaped =
        warmupDecision.kind === 'full_protocol' || warmupDecision.kind === 'partial_protocol';
      if (isProtocolShaped && workingWeight <= 0 && typedFirstSetWeightKg > 0) {
        const rebuilt = generateWarmupProtocol({
          workingWeight: typedFirstSetWeightKg,
          exercise,
          isFirstExercise: listIndex === 0,
        });
        if (warmupDecision.kind === 'partial_protocol') {
          // Re-apply the engine's shortening (drop the general-warmup set
          // and sub-40% steps) so partial credit keeps its meaning.
          const shortened = rebuilt
            .filter((s, i) => !(i === 0 && rebuilt.length > 2) && s.percentOfWorking >= 40)
            .map((s, i) => ({ ...s, setNumber: i + 1 }));
          return shortened.length > 0 ? shortened : rebuilt;
        }
        return rebuilt;
      }
      return warmupDecision.sets;
    }
    if (workingWeight > 0 || typedFirstSetWeightKg <= 0 || warmupSets.length === 0) {
      return warmupSets;
    }
    return generateWarmupProtocol({
      workingWeight: typedFirstSetWeightKg,
      exercise,
      isFirstExercise: listIndex === 0,
    });
  }, [warmupDecision, warmupSets, workingWeight, typedFirstSetWeightKg, exercise, listIndex]);


  // Weight mode state for bodyweight exercises (header-level selection)
  const [weightMode, setWeightMode] = useState<'bodyweight' | 'weighted' | 'assisted'>(
    isPureBodyweight ? 'bodyweight' : 'bodyweight'
  );

  // Added/assistance load input (display units) for weighted/assisted bodyweight
  // modes. Kept separate from pendingInputs because those seed EFFECTIVE loads.
  const [bwLoadInput, setBwLoadInput] = useState('');

  // Mid-workout weigh-in entry (display units) for the no-bodyweight-on-record
  // state. Once saved, the parent hands the value back as userBodyweightKg and
  // this whole branch unmounts in favor of the mode control.
  const [bwEntryInput, setBwEntryInput] = useState('');
  const [bwEntrySaving, setBwEntrySaving] = useState(false);
  const [bwEntryError, setBwEntryError] = useState<string | null>(null);

  const handleBodyweightEntrySubmit = async () => {
    if (!onBodyweightLogged || bwEntrySaving) return;
    const typed = parseFloat(bwEntryInput);
    const kg = Number.isFinite(typed) && typed > 0 ? inputWeightToKg(typed, unit) : NaN;
    // Sanity bounds, not a hard schema limit: a typo'd weigh-in would silently
    // become the anchor for every weighted/assisted effective load.
    if (!Number.isFinite(kg) || kg < 20 || kg > 400) {
      setBwEntryError(
        unit === 'lb' ? 'Enter a weight between 45 and 880 lbs' : 'Enter a weight between 20 and 400 kg'
      );
      return;
    }
    setBwEntrySaving(true);
    setBwEntryError(null);
    try {
      await onBodyweightLogged(kg);
    } catch {
      setBwEntryError("Couldn't save your bodyweight — try again.");
    } finally {
      setBwEntrySaving(false);
    }
  };

  // Plateau detection for this exercise (services/plateauDetector, Phase 1.7).
  // History snapshots are threaded from the page's already-loaded exercise history.
  // referenceDate keeps stale history (an exercise resumed after months off)
  // from triggering the badge off old, no-longer-representative sessions.
  const plateau: PlateauDetectionResult | null = useMemo(() => {
    if (!performanceSnapshots || performanceSnapshots.length === 0) return null;
    const result = detectPlateau({
      exerciseId: exercise.id,
      snapshots: performanceSnapshots,
      referenceDate: new Date(),
      goal: userGoal,
      knownDiscontinuities: equipmentBoundaries,
    });
    return result.isPlateaued ? result : null;
  }, [performanceSnapshots, equipmentBoundaries, exercise.id, userGoal]);

  // Progression pace vs what's expected for the user's experience level
  // (services/progressionInsights). Complements the plateau badge: the pace
  // pill covers the non-plateaued states (ahead / on track / behind).
  const experience = useUserStore((s) => s.user?.experience ?? 'intermediate');
  // Beginner mode (Settings → Preferences): hides the trend / stall pills
  // and the tonnage line, and says effort in words. Display only.
  const beginner = useBeginnerMode();
  const progressionInsight: ExerciseProgressionInsight | null = useMemo(() => {
    if (!performanceSnapshots || performanceSnapshots.length === 0) return null;
    return getExerciseProgression({
      exerciseId: exercise.id,
      snapshots: performanceSnapshots,
      experience,
      referenceDate: new Date(),
      goal: userGoal,
      knownDiscontinuities: equipmentBoundaries,
    });
  }, [performanceSnapshots, equipmentBoundaries, exercise.id, experience, userGoal]);

  // One-tap "Try X-Y reps" action: first rep range embedded in the suggestions.
  const plateauRepRange: [number, number] | null = useMemo(() => {
    if (!plateau) return null;
    for (const suggestion of plateau.suggestions) {
      const match = suggestion.match(/\((\d+)\s*-\s*(\d+) reps\)/);
      if (match) return [parseInt(match[1]), parseInt(match[2])];
    }
    return null;
  }, [plateau]);

  // What last session's TOP set on this bodyweight exercise actually was, in
  // the dimension the lifter controls. Two sources, in order:
  //   1. the recorded composition (bodyweight_data) — exact;
  //   2. failing that, the effective load minus today's bodyweight — derived,
  //      and flagged as such. Legacy rows (logged before compositions were
  //      stored, or migration rows flagged _needsReview) carry only a blended
  //      effective load, and "216 lbs" on a bodyweight movement is a number
  //      the lifter cannot act on: it hides whether they added 0 or 40.
  const lastSessionBodyweight = useMemo(() => {
    if (!isBodyweightExercise) return null;
    // The TOP set is the heaviest EFFECTIVE load, not set 1: lastWorkoutSets
    // is ordered by set_number (suggestions.ts workingSetsOf), so on an
    // ascending session (BW+10, BW+15, BW+20) set 1 is the lightest and
    // seeding from it would under-prescribe both the working load and the
    // warmup basis. Ties keep the earlier set.
    const top = (exerciseHistory?.lastWorkoutSets ?? []).reduce<
      NonNullable<typeof exerciseHistory>['lastWorkoutSets'][number] | null
    >((best, s) => (best === null || s.weightKg > best.weightKg ? s : best), null);
    if (!top) return null;
    if (top.bw) {
      return {
        modification: top.bw.modification,
        addedKg: top.bw.addedWeightKg ?? 0,
        assistanceKg: top.bw.assistanceWeightKg ?? 0,
        derived: false,
      };
    }
    if (!userBodyweightKg || userBodyweightKg <= 0 || !(top.weightKg > 0)) return null;
    const diff = top.weightKg - userBodyweightKg;
    // Within a plate of bodyweight → read as plain bodyweight, not a 1.2 kg
    // "added" figure invented by day-to-day bodyweight drift.
    if (Math.abs(diff) < 2.5) {
      return { modification: 'none' as const, addedKg: 0, assistanceKg: 0, derived: true };
    }
    return diff > 0
      ? { modification: 'weighted' as const, addedKg: diff, assistanceKg: 0, derived: true }
      : { modification: 'assisted' as const, addedKg: 0, assistanceKg: -diff, derived: true };
  }, [isBodyweightExercise, exerciseHistory, userBodyweightKg]);

  // Open a bodyweight exercise in the mode it was last trained in. Without
  // this the card always opened on "Bodyweight" and prescribed BW+0 even when
  // the last session was BW+40 — the added load was invisible AND unseeded.
  // Only an explicitly recorded composition may flip the control (a derived
  // one is an inference, not a record); the user's own choice always wins.
  const weightModeTouchedRef = useRef(false);
  useEffect(() => {
    if (weightModeTouchedRef.current) return;
    if (!isBodyweightExercise || isPureBodyweight || !userBodyweightKg) return;
    if (completedSets.length > 0) return;
    const mod = lastSessionBodyweight?.derived === false ? lastSessionBodyweight.modification : null;
    if (mod === 'weighted' && canAddWeight) setWeightMode('weighted');
    else if (mod === 'assisted' && canUseAssistance) setWeightMode('assisted');
  }, [
    isBodyweightExercise,
    isPureBodyweight,
    userBodyweightKg,
    completedSets.length,
    lastSessionBodyweight,
    canAddWeight,
    canUseAssistance,
  ]);

  // Seed the bodyweight load input from the most recent set logged in the
  // same mode (added load for weighted, assistance for assisted), falling back
  // to last SESSION's load in that mode — otherwise the first set of every
  // session is prescribed at BW+0 regardless of what was carried last time.
  useEffect(() => {
    if (!isBodyweightExercise) return;
    const lastBw = [...completedSets].reverse().find((s) => s.bodyweightData)?.bodyweightData;
    const prev = lastSessionBodyweight;
    if (weightMode === 'weighted') {
      const kg =
        lastBw?.modification === 'weighted'
          ? lastBw.addedWeightKg ?? 0
          : !lastBw && prev?.modification === 'weighted'
            ? prev.addedKg
            : 0;
      setBwLoadInput(kg > 0 ? String(convertWeightForDisplay(kg, unit)) : '');
    } else if (weightMode === 'assisted') {
      const kg =
        lastBw?.modification === 'assisted'
          ? lastBw.assistanceWeightKg ?? 0
          : !lastBw && prev?.modification === 'assisted'
            ? prev.assistanceKg
            : 0;
      setBwLoadInput(kg > 0 ? String(convertWeightForDisplay(kg, unit)) : '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weightMode, isBodyweightExercise, completedSets.length, unit, lastSessionBodyweight]);

  // The load this exercise's warmup ramps toward, in kg.
  //   • external exercises: the page's working weight (or the typed first set);
  //   • bodyweight exercises: BW ± the modification actually in play — the
  //     lifter's own weight is the load, and target_weight_kg (an estimator
  //     number) is not it.
  const bwWarmupAddedKg = useMemo(() => {
    if (!isBodyweightExercise || weightMode === 'bodyweight') return 0;
    const typed = parseFloat(bwLoadInput);
    if (Number.isFinite(typed) && typed > 0) return inputWeightToKg(typed, unit);
    return 0;
  }, [isBodyweightExercise, weightMode, bwLoadInput, unit]);

  const warmupLoadMode: WarmupLoadMode = !isBodyweightExercise
    ? 'external'
    : weightMode === 'weighted'
      ? 'weighted'
      : weightMode === 'assisted'
        ? 'assisted'
        : 'bodyweight';

  const warmupWorkingWeightKg = useMemo(() => {
    if (!isBodyweightExercise || !userBodyweightKg || userBodyweightKg <= 0) {
      return externalWarmupWorkingWeightKg;
    }
    if (warmupLoadMode === 'weighted') return userBodyweightKg + bwWarmupAddedKg;
    if (warmupLoadMode === 'assisted') return Math.max(0, userBodyweightKg - bwWarmupAddedKg);
    return userBodyweightKg;
  }, [
    isBodyweightExercise,
    userBodyweightKg,
    externalWarmupWorkingWeightKg,
    warmupLoadMode,
    bwWarmupAddedKg,
  ]);

  // Each warmup step resolved into something the lifter can actually set up
  // (services/warmupEngine.resolveWarmupLoad). On a bodyweight movement a
  // percentage of the EFFECTIVE load is not loadable — "60% of 98 kg" asks a
  // 98 kg lifter to weigh 59 kg — so the percentage is resolved onto the
  // dimension they control (added plate / assistance) and floors at plain
  // bodyweight. Steps that all floor to bodyweight collapse into one row
  // (counted in the note below, never silently dropped).
  const warmupRows = useMemo(() => {
    const isBw =
      warmupLoadMode !== 'external' && !!userBodyweightKg && userBodyweightKg > 0;
    const rows = effectiveWarmupSets.map((warmup) => {
      const custom = customWarmupWeights.get(warmup.setNumber);
      const hasCustom = custom !== undefined;
      const resolved = resolveWarmupLoad({
        percentOfWorking: warmup.percentOfWorking,
        workingLoadKg: warmupWorkingWeightKg,
        mode: warmupLoadMode,
        userBodyweightKg,
      });
      const dimensionKg = hasCustom ? custom : roundToPlateIncrement(resolved.dimensionKg, unit);
      const value = parseFloat(convertWeight(dimensionKg, 'kg', unit).toFixed(1));

      let label: string;
      if (!isBw) {
        label = value === 0 ? (isBodyweightExercise ? 'BW' : 'Empty') : String(value);
      } else if (value <= 0) {
        label = 'BW';
      } else {
        label = warmupLoadMode === 'assisted' ? `BW −${value}` : `BW +${value}`;
      }

      return {
        warmup,
        label,
        // The inline editor edits the dimension the row is prescribed in:
        // added/assistance load on bodyweight movements, absolute load
        // otherwise. Bodyweight-only rows have nothing to type.
        editable: !isBw || warmupLoadMode !== 'bodyweight',
        editSeed: String(value),
        // What that row actually loads the body with — the tooltip's number.
        effectiveKg: !isBw
          ? dimensionKg
          : warmupLoadMode === 'assisted'
            ? Math.max(0, (userBodyweightKg ?? 0) - dimensionKg)
            : (userBodyweightKg ?? 0) + dimensionKg,
        floored: isBw && resolved.clamped && !hasCustom,
        isBw,
      };
    });

    // Collapse the run of below-bodyweight steps into a single bodyweight row.
    const kept: typeof rows = [];
    let collapsed = 0;
    for (const row of rows) {
      if (row.floored && kept.some((k) => k.floored)) {
        collapsed++;
        continue;
      }
      kept.push(row);
    }
    return { rows: kept, collapsed, anyFloored: kept.some((r) => r.floored) };
  }, [
    effectiveWarmupSets,
    customWarmupWeights,
    warmupWorkingWeightKg,
    warmupLoadMode,
    userBodyweightKg,
    isBodyweightExercise,
    unit,
  ]);

  // Store-backed checkmarks resolved against the CURRENT protocol: a
  // completion recorded for a set number the recomputed protocol no longer
  // prescribes is ignored rather than inflating the count.
  const completedWarmups = useMemo(() => {
    const done = new Set<number>();
    if (!warmupCompletionTimes) return done;
    const valid = new Set(warmupRows.rows.map((r) => r.warmup.setNumber));
    for (const key of Object.keys(warmupCompletionTimes)) {
      const n = Number(key);
      if (valid.has(n)) done.add(n);
    }
    return done;
  }, [warmupCompletionTimes, warmupRows]);

  // Auto-collapse warmup sets when all are completed
  useEffect(() => {
    if (warmupRows.rows.length > 0 && completedWarmups.size === warmupRows.rows.length) {
      setIsWarmupExpanded(false);
    }
  }, [completedWarmups.size, warmupRows.rows.length]);

  // Determine suggested weight. On a cold start, the page's transfer-aware
  // estimate supersedes the block's stored target — the stored number may be a
  // stale profile-only guess from when the workout was built.
  const suggestedWeight = currentLocationId && exerciseHistory?.progressionScope === 'local'
    ? previousSets[0]?.weightKg ??
      (coldStartSuggestion?.newEquipment && coldStartSuggestion.weightKg > 0 ? coldStartSuggestion.weightKg : 0)
    : isColdStartExercise && coldStartSuggestion && coldStartSuggestion.weightKg > 0
    ? coldStartSuggestion.weightKg
    : block.targetWeightKg > 0
      ? block.targetWeightKg
      : (recommendedWeight && recommendedWeight > 0 ? recommendedWeight : 0);

  // Format weight for display - use exact conversion for completed sets, rounded for suggestions
  // For completed sets, preserve exact user input; for suggestions, round to plate increments
  const displayWeight = useCallback((kg: number, preserveExact: boolean = false) => {
    return preserveExact ? convertWeightForDisplay(kg, unit) : formatWeightValue(kg, unit);
  }, [unit]);
  const weightLabel = unit === 'lb' ? 'lbs' : 'kg';

  // The smallest load change the lifter can make here, in their unit: the
  // exercise's recorded increments, else their plate-calculator plate choice
  // (plate-pair equipment), else the exercise increment / equipment default.
  // Drives both suggestion rounding and the ± stepper so they agree.
  // Live: changing the plate in the plate calculator mid-workout re-grids
  // the mounted cards without a reload.
  const explicitSmallestPlate = useExplicitSmallestPlate(unit);
  const loadGrid = useMemo(
    () =>
      loadGridForDisplay(unit, {
        equipmentClass: deriveEquipmentClass(exercise),
        availableIncrementsKg: exercise.availableIncrementsKg,
        minIncrementKg: exercise.minWeightIncrementKg,
        smallestPlate: explicitSmallestPlate,
      }),
    [unit, exercise, explicitSmallestPlate]
  );
  // A SUGGESTED load in the display unit, on a loadable number (display
  // only — storage stays kg). `exactSourceKg`: the logged set the suggestion
  // repeats verbatim; its typed number is kept unless it is a kg↔lb
  // conversion artifact (27.5 kg → "60.6 lbs").
  const suggestionWeight = useCallback(
    (kg: number, exactSourceKg?: number) => suggestedLoadForDisplay(kg, unit, loadGrid, exactSourceKg),
    [unit, loadGrid]
  );

  // Weight label for a history set: bodyweight sets break out the composition
  // ("BW", "BW+25", "BW−30" in display units) instead of the blended effective
  // load, which reads as a mystery number ("222") on the card. Sets without a
  // recorded breakdown (legacy rows, or migration rows flagged _needsReview)
  // keep the effective-load display. The effective load remains the engine's
  // number everywhere — this is display only.
  const historySetWeightLabel = useCallback(
    (set: { weightKg: number; bw?: { modification: string; addedWeightKg?: number; assistanceWeightKg?: number } }): string => {
      const bw = set.bw;
      if (!bw) {
        // No recorded composition. On a bodyweight exercise the effective load
        // alone ("216") can't be acted on — the lifter cannot tell what they
        // hung off the belt. Derive it from today's bodyweight and mark it
        // approximate with "~"; their bodyweight then is not knowable here.
        if (isBodyweightExercise && userBodyweightKg && userBodyweightKg > 0 && set.weightKg > 0) {
          const diff = set.weightKg - userBodyweightKg;
          if (Math.abs(diff) < 2.5) return '~BW';
          return diff > 0
            ? `~BW+${displayWeight(diff, true)}`
            : `~BW−${displayWeight(-diff, true)}`;
        }
        return String(displayWeight(set.weightKg, true));
      }
      if (bw.modification === 'weighted' && (bw.addedWeightKg ?? 0) > 0) {
        return `BW+${displayWeight(bw.addedWeightKg!, true)}`;
      }
      if (bw.modification === 'assisted' && (bw.assistanceWeightKg ?? 0) > 0) {
        return `BW−${displayWeight(bw.assistanceWeightKg!, true)}`;
      }
      return 'BW';
    },
    [displayWeight, isBodyweightExercise, userBodyweightKg]
  );

  // Seed string for a pending weight input. When the seed comes verbatim from
  // a logged set (recommendation held the weight, or seeding from last
  // session), preserve the user's EXACT input via convertWeightForDisplay —
  // only fresh suggestions round to plate increments (SetInputRow convention).
  const seedWeightString = useCallback(
    (kg: number, exactSourceKg?: number) => {
      if (!(kg > 0)) return '';
      return String(suggestionWeight(kg, exactSourceKg));
    },
    [suggestionWeight]
  );

  // Last session's total tonnage (weight × reps across all sets), in the
  // display unit. Duration sets carry seconds in `reps`, so no volume there.
  // Bodyweight sets use the stored EFFECTIVE load — that's the real tonnage.
  const lastSessionVolume = useMemo(() => {
    if (isDurationBased) return null;
    const lastSets = exerciseHistory?.lastWorkoutSets ?? [];
    if (lastSets.length === 0) return null;
    const vol = sumDisplayVolume(lastSets, unit, null); // guarded: isDurationBased returns above
    return vol > 0 ? vol : null;
  }, [isDurationBased, exerciseHistory, unit]);

  // Time of day the last session's work on THIS exercise happened. Null on
  // legacy rows with no per-set stamp and no session start time.
  const lastWorkoutTimeOfDay = useMemo(
    () => formatSessionTimeOfDay(exerciseHistory?.lastWorkoutStartedAt),
    [exerciseHistory?.lastWorkoutStartedAt]
  );

  // This session's tonnage: `current` sums the logged working sets; `projected`
  // adds an estimate for each remaining programmed set — the pending input's
  // live prefill/typed value when parseable, falling back to the last logged
  // set, then last session's matching set. Display-only, native display units
  // (sumDisplayVolume convention); engine math stays in kg.
  const sessionVolume = useMemo(() => {
    if (isDurationBased) return null;
    const current = sumDisplayVolume(completedSets, unit, null); // guarded: isDurationBased returns above
    let projected = current;
    const lastCompleted = completedSets[completedSets.length - 1];
    for (let i = 0; i < pendingSetsCount; i++) {
      const input = pendingInputs[i];
      const inputWeight = input ? parseFloat(input.weight) : NaN;
      const inputReps = input ? parseInt(input.reps, 10) : NaN;
      const fallback =
        lastCompleted ??
        previousSets[completedSets.length + i] ??
        previousSets[previousSets.length - 1];
      // Bodyweight modes log an EFFECTIVE load that differs from the typed
      // add/assist number, so those estimate from history instead.
      const weight =
        !isBodyweightExercise && Number.isFinite(inputWeight) && inputWeight > 0
          ? inputWeight
          : fallback
            ? convertWeightForDisplay(fallback.weightKg, unit)
            : 0;
      const reps = Number.isFinite(inputReps) && inputReps > 0 ? inputReps : fallback?.reps ?? 0;
      projected += weight * reps;
    }
    return { current, projected: Math.round(projected) };
  }, [isDurationBased, completedSets, pendingSetsCount, pendingInputs, previousSets, isBodyweightExercise, unit]);

  // The previous session's FULL set list (performed order) for the all-sets
  // bump gate: a session-to-session load increase is earned only when every
  // working set cleared the top of the range, not by one strong set
  // (services/setRecommender.earnedSessionBump; ramp/back-off sets excluded
  // by role inference).
  const prevSessionSetsForGating = useMemo(
    () => toPrevSessionSets(previousSets),
    [previousSets]
  );

  // The session BEFORE last, for the regression path (Fix 4): a load
  // decrement requires TWO consecutive below-floor sessions; one bad session
  // holds. Undefined when the history shape doesn't carry it (legacy) —
  // the recommender then keeps its legacy reduce behavior.
  const priorSessionSetsForGating = useMemo(
    () =>
      exerciseHistory?.priorWorkoutSets
        ? exerciseHistory.priorWorkoutSets
            .filter((s) => s.weightKg > 0 && s.reps > 0)
            .map((s) => ({
              weightKg: s.weightKg,
              reps: s.reps,
              rir: s.rpe != null ? Math.max(0, rpeToRir(s.rpe)) : undefined,
            }))
        : undefined,
    [exerciseHistory?.priorWorkoutSets]
  );

  // Weight+reps seed for a not-yet-started exercise, anchored to the previous
  // session's set INCLUDING its effort (services/setRecommender). Holds the
  // weight when that set landed in range at roughly the target effort; steps
  // it on a clear miss — e.g. 20 reps left at 4 RIR against a 10-15 @ 2 RIR
  // target, or a rep range moved by the one-tap plateau switch — so a
  // mis-loaded session doesn't get replayed verbatim.
  //
  // NOTE: the session-list gates (prevSessionSets / priorSessionSets) are
  // deliberately NOT passed here. This seed's only call site is the one-tap
  // plateau REP-RANGE SWITCH — the previous sessions were performed under the
  // OLD range, so grading them against the new range's floor/top would
  // misread the switch as an unearned bump or a confirmed regression and
  // block the proper curve-based repricing.
  const seedFromPreviousSet = useCallback(
    (prevSet: { weightKg: number; reps: number; rpe?: number }, range: [number, number]) =>
      recommendSessionStart({
        prevWeightKg: prevSet.weightKg,
        prevReps: prevSet.reps,
        prevRir: prevSet.rpe != null ? rpeToRir(prevSet.rpe) : undefined,
        targetRepRange: range,
        targetRir: effectiveTargetRir,
        minIncrementKg: exercise.minWeightIncrementKg,
        availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
      }),
    [effectiveTargetRir, exercise.minWeightIncrementKg, exercise.availableIncrementsKg]
  );

  // Best recent WORKING weight last session (the top set). Doubles as the role-
  // inference reference AND the ±clamp anchor for the e1RM working prescription.
  const previousTopSetWeightKg = useMemo(
    () => previousSets.reduce((m, s) => (s.weightKg > m ? s.weightKg : m), 0),
    [previousSets]
  );

  // The exercise's e1RM capacity anchor (kg) — the stored/best est. 1RM. This is
  // the number that was displayed-but-ignored before the roles fix.
  const anchorE1RMKg = exerciseHistory?.estimatedE1RM ?? 0;

  // rep_total routing (ADD 2): explicit progression_model wins; NULL
  // auto-classifies from the recent history's estimability counts (majority
  // of normal sets beyond the canonical estimator's domain → rep_total).
  // On this path NO e1RM is computed, displayed, or fed to calibration.
  const repTotalMode =
    exercise.exerciseType !== 'duration_based' &&
    resolveProgressionModel(
      exercise.progressionModel,
      exerciseHistory?.estimableSetCount ?? 0,
      exerciseHistory?.inestimableSetCount ?? 0
    ) === 'rep_total';

  // Session plan for a rep_total exercise: fixed load (verbatim), per-set rep
  // targets from last session, beat-the-total target. Null = no history →
  // cold-start path unchanged.
  const repTotalPlan = useMemo(
    () =>
      repTotalMode
        ? recommendRepTotalSessionStart({
            prevSessionSets: prevSessionSetsForGating,
            // Session BEFORE last: feeds the overshoot-scaled target
            // increment (a target met with a wide margin grows by more
            // than the +1 baseline).
            priorSessionSets: priorSessionSetsForGating,
            targetRepRange: block.targetRepRange,
            targetRir: effectiveTargetRir,
            minIncrementKg: exercise.minWeightIncrementKg,
            // The bump gate must price the step at the TRUE smallest
            // increment — a rep-floor deferral computed against a coarse
            // legacy increment is the Dumbbell Shrug hold defect.
            availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
            plannedSets: block.targetSets,
          })
        : null,
    [repTotalMode, prevSessionSetsForGating, priorSessionSetsForGating, block.targetRepRange, block.targetSets, effectiveTargetRir, exercise.minWeightIncrementKg, exercise.availableIncrementsKg]
  );

  // Re-derived next-set target for a rep_total exercise (planner parity with
  // recommendSet): recomputed from the sets actually logged this session, so
  // a set that contradicts the session-start plan moves the next prescription
  // instead of the plan being re-served verbatim.
  //
  // `positionOffset` = which pending slot to price (0 = the next set). Later
  // slots are projected by assuming each intervening prescription is met
  // EXACTLY — the same assumption the e1RM path makes when it advances
  // `setsCompletedThisExercise` for a later slot. Before this, the rep_total
  // branch ignored the offset entirely and painted one number across every
  // pending row (audit S6).
  const repTotalNextSetAt = useCallback(
    (positionOffset: number) =>
      repTotalMode && repTotalPlan
        ? repTotalNextTargetAt(repTotalPlan, positionOffset, {
            completedSets,
            targetRepRange: block.targetRepRange,
            targetRir: effectiveTargetRir,
            exercise: {
              minWeightIncrementKg: exercise.minWeightIncrementKg,
              availableIncrementsKg: exercise.availableIncrementsKg,
            },
          })
        : null,
    [repTotalMode, repTotalPlan, completedSets, block.targetRepRange, effectiveTargetRir, exercise.minWeightIncrementKg, exercise.availableIncrementsKg]
  );

  const repTotalNextSet = useMemo(() => repTotalNextSetAt(0), [repTotalNextSetAt]);

  // Progression-health detectors (services/progressionHealth, Step 5): the
  // stall flag and the load-appropriateness flag surface a jammed
  // progression IN-APP instead of letting the engine keep reporting a
  // constraint. Today's completed sets count as the most recent session so
  // an in-progress session can complete the under-load evidence. Only
  // PERSISTED effort signals are mapped (feedback RIR, then RPE) — the
  // resolveLastRir target-RIR fallback would let an unrated set pass for
  // evidence of reserve, which the under-load detector forbids.
  const healthSessionsWithToday: ProgressionHealthSession[] = useMemo(() => {
    const history = progressionHealthSessions ?? [];
    if (completedSets.length === 0) return history;
    return [
      ...history,
      {
        // Detectors read order, not dates — the appended entry is only ever
        // "the most recent session".
        date: 'in-progress',
        sets: completedSets.map((s) => ({
          weightKg: s.weightKg,
          reps: s.reps,
          rir:
            s.feedback?.repsInTank != null
              ? Math.max(0, s.feedback.repsInTank)
              : s.rpe != null
                ? Math.max(0, rpeToRir(s.rpe))
                : undefined,
        })),
      },
    ];
  }, [progressionHealthSessions, completedSets]);

  const progressionStall = useMemo(
    () =>
      isDeloadSession
        ? null
        : detectProgressionStall(healthSessionsWithToday, {
            minIncrementKg: exercise.minWeightIncrementKg,
            availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
            // The "rep-total target creeping" claim only exists for
            // rep_total exercises; everything else gets the generic
            // load-stall check alone.
            repTotal: repTotalMode,
          }),
    [healthSessionsWithToday, isDeloadSession, exercise.minWeightIncrementKg, exercise.availableIncrementsKg, repTotalMode]
  );

  const loadIncreaseFlag = useMemo(
    () =>
      isDeloadSession
        ? null
        : detectLoadUnderprescribed(healthSessionsWithToday, block.targetRepRange[1], {
            minIncrementKg: exercise.minWeightIncrementKg,
            availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
          }),
    [healthSessionsWithToday, isDeloadSession, block.targetRepRange, exercise.minWeightIncrementKg, exercise.availableIncrementsKg]
  );

  // Role-aware session-start seed for one slot (services/setRecommender).
  // The slot's role is inferred from the PREVIOUS session's set in that slot — a
  // feeder stays a feeder — so working-set progression never grades a ramp set.
  // Working slots anchor on the e1RM (clamped ±10% of recent working weight) and
  // carry a rep RANGE; ramp slots take a fixed % of the top working set with no
  // RIR claim.
  const buildSlotSeed = useCallback(
    (setIndex: number): {
      seed: SeedRecommendation;
      prevSet?: { weightKg: number; reps: number; rpe?: number };
      /** The plate grid rounded the shown load UP, so last session's reps are kept (see below). */
      gridRoundedUp?: boolean;
    } => {
      const prevSet = previousSets[setIndex];
      const role: SetRole =
        prevSet && prevSet.weightKg > 0
          ? inferSetRole(prevSet.weightKg, previousTopSetWeightKg)
          : 'working';
      const seed = recommendSeedForSlot({
        role,
        targetRepRange: block.targetRepRange,
        targetRir: effectiveTargetRir,
        minIncrementKg: exercise.minWeightIncrementKg,
        availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
        anchorE1RMKg,
        recentWorkingWeightKg: previousTopSetWeightKg || undefined,
        prevWeightKg: prevSet?.weightKg,
        prevReps: prevSet?.reps,
        prevRir: prevSet?.rpe != null ? rpeToRir(prevSet.rpe) : undefined,
        prevSessionSets: prevSessionSetsForGating,
        priorSessionSets: priorSessionSetsForGating,
        exerciseType: exercise.exerciseType,
        isBodyweight: isBodyweightExercise,
        // Phase A — position-matched seed: this slot targets what the SAME
        // set position did last session (plus the smallest progression) when
        // the sessions are comparable; anchor path otherwise.
        slotIndex: setIndex,
        plannedSetCount: block.targetSets,
      });
      // Don't stack two steps. A position-matched "+1 rep at the same load"
      // is shown on the user's plate grid; when that grid rounds the load UP
      // (40 kg → 90 lb, not 88.2), the set is already heavier than last time,
      // so keep last session's reps instead of also adding one. Stacked,
      // 90 × 11 ran past the lifter's estimated max while the plan claimed
      // 2 RIR, and the readout under it said "0 left in the tank".
      const pm = seed.positionMatch;
      // A load step resets the engine's ask to the range floor; prefill (and
      // headline) the reps the strip's own forecast gives at the target
      // reserve instead, at the load actually shown. Weight is unchanged.
      if (seed.anchorSource === 'position_match' && pm?.progression === 'add_load' && seed.seedReps !== undefined) {
        const shown = suggestionWeight(seed.weightKg, prevSet?.weightKg);
        const shownKg = unit === 'lb' ? convertWeight(shown, 'lb', 'kg') : shown;
        const reps = seedRepsAtTarget(seed, {
          loadKg: shownKg,
          e1rmKg: lastSessionE1RM ?? coldStartE1RM,
          targetRir: effectiveTargetRir,
        });
        return { seed: reps !== undefined ? { ...seed, seedReps: reps } : seed, prevSet };
      }
      if (seed.anchorSource === 'position_match' && pm?.progression === 'add_rep' && seed.seedReps !== undefined) {
        const shown = suggestionWeight(seed.weightKg, prevSet?.weightKg);
        const shownKg = unit === 'lb' ? convertWeight(shown, 'lb', 'kg') : shown;
        if (shownKg > seed.weightKg * (1 + GRID_ROUND_UP_TOLERANCE)) {
          return { seed: { ...seed, seedReps: pm.prevReps }, prevSet, gridRoundedUp: true };
        }
      }
      return { seed, prevSet };
    },
    [suggestionWeight, unit, previousSets, previousTopSetWeightKg, anchorE1RMKg, lastSessionE1RM, coldStartE1RM, block.targetRepRange, block.targetSets, effectiveTargetRir, exercise.minWeightIncrementKg, exercise.availableIncrementsKg, exercise.exerciseType, isBodyweightExercise, prevSessionSetsForGating, priorSessionSetsForGating]
  );

  // Curve-consistent reps for a session-start seed: ONE ANCHOR PER
  // PRESCRIPTION (Phase 4). The reps answer comes from the SAME capacity
  // value that picked the weight — the stored anchor when the seed is
  // e1RM-anchored, the last-session/cold-start rung otherwise. (Pre-Phase-2
  // the stored anchor could sit far off any honest curve, so reps had to be
  // answered from a different, saner anchor — that dual-anchor split is what
  // produced "132.5 × 12-20" with a 10-rep default. The anchor pool is now
  // bounded and pool-validated, so it is safe — and required — to agree.)
  // Ramp slots keep the mid-range plan (no effort target → no curve claim);
  // with no e1RM rung the mid of the range is the plan target, not a curve
  // answer, and later weight edits leave it alone.
  const seedRepsForWeight = useCallback(
    (weightKg: number, seed: SeedRecommendation): number => {
      // Duration exercises: the time-then-load policy already seeded the
      // seconds target — never replace it with a range midpoint.
      if (seed.seedReps !== undefined) return seed.seedReps;
      const midPlan = Math.round((seed.repRange[0] + seed.repRange[1]) / 2);
      if (seed.role === 'ramp' || !(weightKg > 0)) return midPlan;
      const e1rm =
        seed.anchorSource === 'e1rm' && anchorE1RMKg > 0
          ? anchorE1RMKg
          : lastSessionE1RM ?? coldStartE1RM;
      if (!e1rm) return midPlan;
      const p = prescribe({
        e1RMKg: e1rm,
        targetRir: effectiveTargetRir,
        repRange: seed.repRange,
        weightKg,
      });
      return p ? p.reps : midPlan;
    },
    [anchorE1RMKg, lastSessionE1RM, coldStartE1RM, effectiveTargetRir]
  );

  // Capacity anchor for a weight-edit recompute — the prescription e1RM
  // ladder: session-best first (a set logged this session); with no reference
  // set at all, the SAME anchor the on-screen seed derived from (Phase 4
  // single-anchor rule): the stored anchor when one exists, else the
  // last-session rung, else the cold-start estimate. Pre-Phase-2 the stored
  // anchor was excluded here because it could sit far off any honest curve
  // (the "× 20" saturation); the pool is now bounded and validated, and
  // answering an edit from a DIFFERENT anchor than the seed is exactly the
  // two-sources-of-truth bug. A planned target weight is still not an anchor
  // — with no e1RM rung, weight edits leave the reps field untouched.
  // The cold-start estimate is NOT an edit anchor (weightEditAnchorE1RM): it
  // is the app's own rough guess, and refilling a typed 225 from it snapped
  // reps to 1 under a "near max" warning. No logged rung → reps untouched.
  const resolveEditAnchorE1RM = useCallback(
    (hasReferenceSet: boolean): number | undefined =>
      weightEditAnchorE1RM({
        sessionBestE1RM,
        storedE1RMKg: anchorE1RMKg,
        lastSessionE1RM,
        hasReferenceSet,
      }),
    [sessionBestE1RM, anchorE1RMKg, lastSessionE1RM]
  );

  // Rationale line for a weight-edit rep recompute ("35 lbs ⇒ ~6 reps @ 2 RIR
  // (from your 44.5 lbs e1RM)") — the user should see the curve working.
  const [weightEditNote, setWeightEditNote] = useState<{
    weightDisplay: string;
    reps: number;
    rir: number;
    e1rmKg: number;
    /** The weight is so light the rep-max curve can't answer (see WEIGHT_EDIT_MAX_REPS). */
    beyondCurve?: boolean;
  } | null>(null);

  // Track the last known completed sets count to detect changes
  const prevCompletedCountRef = useRef(completedSets.length);

  // Track whether AMRAP prefill has already occurred to avoid overwriting user edits
  const amrapPrefillDoneRef = useRef(false);

  // Track pending reps auto-calculation timeouts per set index
  // This allows canceling the debounced calculation if user manually edits reps
  const repsCalcTimeoutsRef = useRef<Map<number, NodeJS.Timeout>>(new Map());

  // Dirty-field tracking per pending set index (field-edit rules): once the
  // user manually types/steps a field, it is user-owned — no automatic
  // recompute (weight-edit rep estimate, feedback-driven recalc) may overwrite
  // it. Cleared when a set is logged so the next set starts fresh.
  const manualEditsRef = useRef<Map<number, { weight?: boolean; reps?: boolean }>>(new Map());

  // Cleanup pending reps calculation timeouts on unmount
  useEffect(() => {
    return () => {
      repsCalcTimeoutsRef.current.forEach((timeout) => clearTimeout(timeout));
      repsCalcTimeoutsRef.current.clear();
    };
  }, []);

  // Motion capture: sensor-counted reps from a capture Stop. An untouched
  // rep field is prefilled (and becomes user-owned, so no recompute
  // overwrites it); a field the lifter already typed is left alone and the
  // count is offered instead. Duration exercises carry seconds — skipped.
  const [sensorRepOffer, setSensorRepOffer] = useState<number | null>(null);
  // Coach feedback sheet for a completed set (sensor icon / cue line).
  const [motionSheetSetId, setMotionSheetSetId] = useState<string | null>(null);
  const applySensorReps = useCallback((reps: number) => {
    const pendingTimeout = repsCalcTimeoutsRef.current.get(0);
    if (pendingTimeout) {
      clearTimeout(pendingTimeout);
      repsCalcTimeoutsRef.current.delete(0);
    }
    manualEditsRef.current.set(0, { ...(manualEditsRef.current.get(0) ?? {}), reps: true });
    setPendingInputs((prev) =>
      prev.length > 0 ? [{ ...prev[0], reps: String(reps) }, ...prev.slice(1)] : prev
    );
    setSensorRepOffer(null);
  }, []);
  useEffect(() => {
    if (!motionRepPrefill || exercise.exerciseType === 'duration_based') return;
    if (manualEditsRef.current.get(0)?.reps) {
      setSensorRepOffer(motionRepPrefill.reps);
    } else {
      applySensorReps(motionRepPrefill.reps);
    }
    // Keyed on the nonce: each Stop is one prefill.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motionRepPrefill?.nonce]);
  // An offer belongs to the set being logged; logging retires it.
  useEffect(() => {
    setSensorRepOffer(null);
  }, [completedSets.length]);

  // Recalculate pending inputs based on the last completed set
  const recalculatePendingInputs = useCallback(() => {
    if (pendingSetsCount === 0) return;

    const targetRpe = 10 - effectiveTargetRir;
    const lastCompleted = completedSets[completedSets.length - 1];

    if (!lastCompleted) return;

    // Calculate smart defaults using the within-session recommender
    const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };

    // Update all pending inputs. Functional update so fields the user manually
    // edited (dirty-field rules) survive the recalc instead of being clobbered.
    setPendingInputs(prev => {
      const updatedInputs: { weight: string; reps: string; rpe: string }[] = [];
      for (let i = 0; i < pendingSetsCount; i++) {
        // Per-slot recommendation (Phase A): with a comparable previous
        // session, each pending slot targets its OWN set position from last
        // time instead of copying the next set's suggestion.
        const rec = recommendNext(lastSetData, i);
        const smartWeight = rec.weightKg;
        const smartReps = rec.reps;
        const isLastSet = i === pendingSetsCount - 1;
        // If this is the last set and AMRAP is suggested, use 9.5 for RPE
        const setRpe = (isLastSet && isAmrapSuggested) ? 9.5 : targetRpe;

        // For AMRAP sets, use bounded prediction instead of uncapped formula
        let setReps = smartReps;
        if (isLastSet && isAmrapSuggested && lastCompleted?.rpe) {
          setReps = Math.max(amrapReps(lastSetData), smartReps);
        }

        const dirty = manualEditsRef.current.get(i);
        const existing = prev[i];
        updatedInputs.push({
          weight:
            dirty?.weight && existing
              ? existing.weight
              : seedWeightString(smartWeight, lastCompleted.weightKg),
          reps: dirty?.reps && existing ? existing.reps : String(setReps),
          rpe: String(setRpe),
        });
      }
      return updatedInputs;
    });
  }, [completedSets, pendingSetsCount, effectiveTargetRir, block.targetRepRange, seedWeightString, isAmrapSuggested]);
  
  // A gym change can replace the prescription without changing the number
  // of sets. History can also arrive a render after the location changes.
  const historySeedKey = useMemo(() => JSON.stringify([
    block.id, exercise.id, currentLocationId, exerciseHistory?.lastWorkoutDate,
    exerciseHistory?.estimatedE1RM, previousSets, exerciseHistory?.priorWorkoutSets,
    // A new-equipment guess can arrive after the gym does.
    coldStartSuggestion?.newEquipment ? coldStartSuggestion.weightKg : null,
  ]), [block.id, exercise.id, currentLocationId, exerciseHistory, previousSets, coldStartSuggestion]);
  const lastSeedKey = useRef(historySeedKey);
  useEffect(() => {
    const prevCount = prevCompletedCountRef.current;
    const currentCount = completedSets.length;
    prevCompletedCountRef.current = currentCount;
    const reseed = currentCount === 0 && lastSeedKey.current !== historySeedKey;
    lastSeedKey.current = historySeedKey;
    if (reseed) {
      repsCalcTimeoutsRef.current.forEach((timeout) => clearTimeout(timeout));
      repsCalcTimeoutsRef.current.clear();
      setWeightEditNote(null);
    }
    
    // If a set was just completed (count increased), update all pending inputs
    // based on the just-completed set's performance
    if (currentCount > prevCount) {
      // Logging resets the field-edit state for the next set: dirty flags are
      // per-set, and any in-flight weight-edit recalc refers to the old set.
      manualEditsRef.current.clear();
      repsCalcTimeoutsRef.current.forEach((timeout) => clearTimeout(timeout));
      repsCalcTimeoutsRef.current.clear();
      setWeightEditNote(null);

      const targetRpe = 10 - effectiveTargetRir;
      const lastCompleted = completedSets[completedSets.length - 1];

      // Create updated pending inputs - based on the last completed set, with
      // each pending slot targeting its own set position (Phase A).
      const updatedInputs: { weight: string; reps: string; rpe: string }[] = [];
      for (let i = 0; i < pendingSetsCount; i++) {
        let smartWeight: number;
        let smartReps: number;
        if (lastCompleted) {
          const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };
          const rec = recommendNext(lastSetData, i);
          smartWeight = rec.weightKg;
          smartReps = rec.reps;
        } else {
          smartWeight = suggestedWeight;
          smartReps = Math.round((block.targetRepRange[0] + block.targetRepRange[1]) / 2);
        }
        const isLastSet = i === pendingSetsCount - 1;
        // If this is the last set and AMRAP is suggested, use 9.5 for RPE
        const setRpe = (isLastSet && isAmrapSuggested) ? 9.5 : targetRpe;

        // For AMRAP sets, use bounded prediction
        let setReps = smartReps;
        if (isLastSet && isAmrapSuggested && lastCompleted?.rpe) {
          const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };
          setReps = Math.max(amrapReps(lastSetData), smartReps);
        }

        updatedInputs.push({
          weight: seedWeightString(smartWeight, lastCompleted?.weightKg),
          reps: String(setReps),
          rpe: String(setRpe),
        });
      }

      setPendingInputs(updatedInputs);
      return;
    }
    
    // Trim pendingInputs if pendingSetsCount decreased (user removed sets via minus button)
    if (pendingInputs.length > pendingSetsCount) {
      setPendingInputs(pendingInputs.slice(0, pendingSetsCount));
      return;
    }

    // Full initialization only if:
    // - pendingInputs is empty and we need inputs
    // - OR pendingSetsCount increased (new sets were added to the target)
    if (pendingSetsCount > 0 && (reseed || pendingInputs.length < pendingSetsCount)) {
      const newPendingInputs: { weight: string; reps: string; rpe: string }[] = [];
      const targetRpe = 10 - effectiveTargetRir;
      
      for (let i = 0; i < pendingSetsCount; i++) {
        // Keep existing input if available
        if (!reseed && i < pendingInputs.length && pendingInputs[i]) {
          newPendingInputs.push(pendingInputs[i]);
          continue;
        }
        
        const setIndex = completedSets.length + i;
        const prevSet = previousSets[setIndex];
        const lastCompleted = completedSets[completedSets.length - 1];
        const isLastSet = i === pendingSetsCount - 1;
        
        let defaultWeight: number;
        let defaultReps: number;
        let defaultRpe: number;
        
        if (lastCompleted) {
          const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };
          const rec = recommendNext(lastSetData, i);
          defaultWeight = rec.weightKg;
          defaultReps = rec.reps;
        } else if (repTotalMode && repTotalPlan) {
          // rep_total seed: fixed load (verbatim from history), per-set rep
          // target from the session plan — no e1RM curve consulted.
          defaultWeight = repTotalPlan.weightKg;
          defaultReps =
            repTotalPlan.perSetRepTargets[setIndex] ??
            repTotalPlan.perSetRepTargets[repTotalPlan.perSetRepTargets.length - 1] ??
            block.targetRepRange[0];
        } else if (prevSet) {
          // Role-aware seed so the logger prefill matches the banner exactly
          // (working slots anchor on the e1RM; ramp slots take a % of top).
          const { seed } = buildSlotSeed(setIndex);
          defaultWeight = seed.weightKg > 0 ? seed.weightKg : suggestedWeight;
          defaultReps = seedRepsForWeight(defaultWeight, seed);
        } else {
          defaultWeight = suggestedWeight;
          defaultReps = Math.round((block.targetRepRange[0] + block.targetRepRange[1]) / 2);
        }

        // If this is the last set and AMRAP is suggested, pre-fill RPE with 9.5
        if (isLastSet && isAmrapSuggested) {
          defaultRpe = 9.5;
          // For AMRAP sets, use bounded prediction
          if (lastCompleted?.rpe) {
            const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };
            defaultReps = Math.max(amrapReps(lastSetData), defaultReps);
          }
        } else {
          defaultRpe = targetRpe;
        }

        const { weight: keepWeight, reps: keepAmount } = manualEditsRef.current.get(i) ?? {};
        // Preserve the raw field text for both reps and timed holds.
        const { weight: enteredWeight, reps: enteredAmount, rpe } = pendingInputs[i] ?? {};
        newPendingInputs.push({
          weight: keepWeight && enteredWeight != null
            ? enteredWeight : seedWeightString(defaultWeight, lastCompleted?.weightKg ?? prevSet?.weightKg),
          reps: keepAmount && enteredAmount != null ? enteredAmount : String(defaultReps),
          rpe: rpe ?? String(defaultRpe),
        });
      }
      
      setPendingInputs(newPendingInputs);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completedSets.length, pendingSetsCount, isAmrapSuggested, historySeedKey]);
  
  // Update RPE to 9.5 and predicted reps when AMRAP suggestion first appears
  // Only prefill once to avoid overwriting user edits
  useEffect(() => {
    // Reset prefill flag when AMRAP mode is turned off
    if (!isAmrapSuggested) {
      amrapPrefillDoneRef.current = false;
      return;
    }

    // Only prefill once when AMRAP first appears
    if (amrapPrefillDoneRef.current) {
      return;
    }

    if (isAmrapSuggested && pendingInputs.length > 0) {
      const lastIndex = pendingInputs.length - 1;
      const lastInput = pendingInputs[lastIndex];
      const lastCompleted = completedSets[completedSets.length - 1];

      // Check if we need to update RPE
      const currentRpe = parseFloat(lastInput?.rpe || '0');
      const needsRpeUpdate = lastInput && currentRpe !== 9.5;

      // Calculate predicted max reps for AMRAP using bounded prediction
      let predictedReps: number | null = null;
      if (lastCompleted?.rpe) {
        const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };
        predictedReps = amrapReps(lastSetData);
      }

      // Only prefill reps if we have a prediction (don't check current value -
      // this is initial prefill) AND the user hasn't already typed their own.
      const needsRepsUpdate = predictedReps !== null && !manualEditsRef.current.get(lastIndex)?.reps;

      if (needsRpeUpdate || needsRepsUpdate) {
        setPendingInputs(prev => {
          const updated = [...prev];
          const updates: { rpe?: string; reps?: string } = {};
          if (needsRpeUpdate) updates.rpe = '9.5';
          if (needsRepsUpdate && predictedReps !== null) updates.reps = String(predictedReps);
          updated[lastIndex] = { ...updated[lastIndex], ...updates };
          return updated;
        });
      }

      // Mark prefill as done so we don't overwrite user edits
      amrapPrefillDoneRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAmrapSuggested, pendingInputs.length, completedSets]);
  
  // Recalculate suggestions when RPE or Form of the last completed set changes
  const lastCompletedSetRef = useRef<{ id: string; rpe: number | null; form: string | null } | null>(null);
  useEffect(() => {
    const lastCompleted = completedSets[completedSets.length - 1];
    if (lastCompleted && pendingSetsCount > 0) {
      const currentLastSet = {
        id: lastCompleted.id,
        rpe: lastCompleted.rpe || null,
        form: lastCompleted.feedback?.form || null,
      };
      
      const prevLastSet = lastCompletedSetRef.current;
      // Only recalculate if RPE or Form actually changed (not just on mount)
      if (prevLastSet && 
          prevLastSet.id === currentLastSet.id && 
          (prevLastSet.rpe !== currentLastSet.rpe || prevLastSet.form !== currentLastSet.form)) {
        recalculatePendingInputs();
      }
      
      lastCompletedSetRef.current = currentLastSet;
    } else if (!lastCompleted) {
      lastCompletedSetRef.current = null;
    }
  }, [completedSets, pendingSetsCount, recalculatePendingInputs]);

  // Swipe to delete handlers
  const handleTouchStart = (setId: string, e: React.TouchEvent) => {
    // A new touch means any pending after-swipe click has already fired (or never will)
    justSwipedRef.current = false;
    // Touching a different row dismisses any armed Delete button
    setConfirmDeleteSetId(prev => (prev !== null && prev !== setId ? null : prev));
    setSwipeState({
      setId,
      startX: e.touches[0].clientX,
      currentX: e.touches[0].clientX,
      isSwiping: false,
    });
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!swipeState.setId) return;
    const diff = swipeState.startX - e.touches[0].clientX;
    // Only allow left swipe
    if (diff > 10) {
      setSwipeState(prev => ({
        ...prev,
        currentX: e.touches[0].clientX,
        isSwiping: true,
      }));
    }
  };

  const handleTouchEnd = (setId: string, isCompleted: boolean) => {
    if (!swipeState.isSwiping) {
      setSwipeState({ setId: null, startX: 0, currentX: 0, isSwiping: false });
      return;
    }
    
    const swipeDistance = swipeState.startX - swipeState.currentX;
    const threshold = 100; // pixels to reveal the Delete button

    justSwipedRef.current = true;
    if (swipeDistance > threshold) {
      if (isCompleted && onSetDelete) {
        // Don't delete on swipe alone — arm the row so the revealed Delete
        // button must be tapped to confirm.
        setConfirmDeleteSetId(setId);
      } else if (!isCompleted) {
        // Remove pending set by reducing target sets (never below the DB's
        // target_sets >= 1 check constraint)
        if (onTargetSetsChange && Number(block.targetSets) > Math.max(1, completedSets.length)) {
          onTargetSetsChange(Number(block.targetSets) - 1);
        }
      }
    } else {
      // Swiping back under the threshold dismisses an armed Delete button
      setConfirmDeleteSetId(prev => (prev === setId ? null : prev));
    }

    setSwipeState({ setId: null, startX: 0, currentX: 0, isSwiping: false });
  };

  const DELETE_REVEAL_PX = 88; // width of the revealed Delete button

  const getSwipeTransform = (setId: string) => {
    if (swipeState.setId === setId && swipeState.isSwiping) {
      const diff = Math.min(120, Math.max(0, swipeState.startX - swipeState.currentX));
      return {
        transform: `translateX(-${diff}px)`,
        transition: 'none',
      };
    }
    if (confirmDeleteSetId === setId) {
      return {
        transform: `translateX(-${DELETE_REVEAL_PX}px)`,
        transition: 'transform 0.15s ease-out',
      };
    }
    return { transform: 'translateX(0)', transition: 'transform 0.15s ease-out' };
  };

  const updatePendingInput = (index: number, field: 'weight' | 'reps' | 'rpe', value: string) => {
    // Mark the field user-owned before anything else (dirty-field rules).
    if (field === 'weight' || field === 'reps') {
      const dirty = manualEditsRef.current.get(index) ?? {};
      dirty[field] = true;
      manualEditsRef.current.set(index, dirty);
    }

    // A weight keystroke invalidates any recompute note; the debounced
    // estimate re-issues it if (and only if) the reps actually recompute.
    if (field === 'weight' && index === 0) {
      setWeightEditNote(null);
    }

    // If user manually edits reps, cancel any pending debounced reps calculation
    // This prevents overwriting the user's manual input
    if (field === 'reps') {
      const existingTimeout = repsCalcTimeoutsRef.current.get(index);
      if (existingTimeout) {
        clearTimeout(existingTimeout);
        repsCalcTimeoutsRef.current.delete(index);
      }
      // The reps field is user-owned now — the recompute note no longer
      // describes what's in the field.
      if (index === 0) setWeightEditNote(null);
    }

    setPendingInputs(prev => {
      const updated = [...prev];
      if (updated[index]) {
        updated[index] = { ...updated[index], [field]: value };

        // If weight changed, schedule debounced auto-adjust of reps — but only
        // while the reps field still holds the suggested value. Once the user
        // has manually edited reps for this set, weight edits never touch it.
        if (field === 'weight' && value && !manualEditsRef.current.get(index)?.reps) {
          const newWeightDisplay = parseFloat(value);
          if (!isNaN(newWeightDisplay) && newWeightDisplay > 0) {
            const newWeightKg = inputWeightToKg(newWeightDisplay, unit);

            // Get reference data
            const lastCompleted = completedSets[completedSets.length - 1];
            const prevSet = previousSets[completedSets.length + index];

            let refWeight = 0;
            let refReps = 0;
            // Assume on-target effort when the reference has no RPE
            let refRir = effectiveTargetRir;
            let refRirLogged = false;

            if (lastCompleted) {
              refRirLogged = isRirLogged(lastCompleted);
              refWeight = lastCompleted.weightKg;
              refReps = lastCompleted.reps;
              // Same persisted-RIR read as the banner (resolveLastRir), so the
              // weight-edit rep estimate can't disagree with the suggestion.
              refRir = resolveLastRir(lastCompleted, effectiveTargetRir);
            } else if (prevSet) {
              refWeight = prevSet.weightKg;
              refReps = prevSet.reps;
              refRir = resolveLastRir(prevSet, effectiveTargetRir);
            }

            const anchorE1RM = resolveEditAnchorE1RM(refWeight > 0 && refReps > 0);
            const hasE1RM = anchorE1RM !== undefined || (refWeight > 0 && refReps > 0);

            // An AMRAP row predicts reps to failure (RIR 0) — matching its
            // prescribed 9.5 RPE — not reps at the working-set RIR target.
            const rowTargetRir =
              isAmrapSuggested && index === pendingSetsCount - 1 ? 0 : effectiveTargetRir;

            const weightChanged =
              refWeight > 0 ? Math.abs(newWeightKg - refWeight) > 0.5 : true;

            if (hasE1RM && weightChanged) {
              // Weight changed significantly - schedule debounced reps recalculation
              // Clear any existing timeout for this index
              const existingTimeout = repsCalcTimeoutsRef.current.get(index);
              if (existingTimeout) {
                clearTimeout(existingTimeout);
              }

              // Store current reps value to check if user changes it before timeout fires
              const currentReps = updated[index].reps;

              // Schedule debounced reps update (400ms delay)
              const timeout = setTimeout(() => {
                repsCalcTimeoutsRef.current.delete(index);
                // Re-check at fire time: a manual reps edit in the meantime
                // makes the field user-owned.
                if (manualEditsRef.current.get(index)?.reps) return;
                // rep_total: no e1RM curve — weight edits leave reps alone.
                if (repTotalMode) return;
                setPendingInputs(prevInputs => {
                  const newInputs = [...prevInputs];
                  // Only update reps if user hasn't manually changed it since we scheduled
                  if (newInputs[index] && newInputs[index].reps === currentReps) {
                    // Same inputs as the banner's recommendSet call, so the
                    // estimate agrees with the suggestion at the same weight.
                    const newReps = estimateRepsForWeight(newWeightKg, {
                      lastWeightKg: refWeight,
                      lastReps: refReps,
                      lastRir: refRir,
                      setsCompletedThisExercise: completedSets.length,
                      sessionBestE1RMKg: anchorE1RM,
                      lastRirLogged: refRirLogged,
                      targetRepRange: block.targetRepRange,
                      targetRir: rowTargetRir,
                    });
                    // Far below the working weight the rep-max curve runs off
                    // its valid range (45 lb against a 123 lb est. max read
                    // "~50 reps"). Leave the reps alone and say why instead
                    // of writing a number nobody would do.
                    if (!isDurationBased && newReps != null && newReps > Math.max(WEIGHT_EDIT_MAX_REPS, block.targetRepRange?.[1] ?? 0)) {
                      if (index === 0) {
                        setWeightEditNote({ weightDisplay: value, reps: newReps, rir: rowTargetRir, e1rmKg: anchorE1RM ?? 0, beyondCurve: true });
                      }
                      return newInputs;
                    }
                    // null = no e1RM after all — leave the reps field untouched.
                    if (newReps != null) {
                      newInputs[index] = { ...newInputs[index], reps: String(newReps) };
                      // Show the curve working: which e1RM answered this edit.
                      const referenceE1RM =
                        refWeight > 0 && refReps > 0
                          ? refWeight * (1 + (refReps + Math.max(0, refRir)) / 30)
                          : 0;
                      const usedE1RM = Math.max(anchorE1RM ?? 0, referenceE1RM);
                      if (index === 0 && usedE1RM > 0) {
                        setWeightEditNote({
                          weightDisplay: value,
                          reps: newReps,
                          rir: rowTargetRir,
                          e1rmKg: usedE1RM,
                        });
                      }
                    }
                  }
                  return newInputs;
                });
              }, 400);

              repsCalcTimeoutsRef.current.set(index, timeout);
            }
          }
        }
      }
      return updated;
    });
  };

  // One-tap commit from the SetLoggerRow. The payload arrives in the exact
  // shape the persistence path expects: weight already converted to kg, RPE
  // derived from the selected RIR chip, feedback (form/discomfort/note sheet)
  // included, bodyweightData populated for bodyweight exercises.
  const completeLoggedSet = async (data: {
    weightKg: number;
    reps: number;
    rpe: number;
    note?: string;
    feedback: SetFeedback;
    bodyweightData?: BodyweightData;
    setType: SetType;
    rirExplicitlySelected: boolean;
  }) => {
    if (isCompletingSet || setLogLockRef.current || !onSetComplete) return;
    if (isNaN(data.weightKg) || data.weightKg < 0 || data.reps < 1) return;
    beginSetTiming(); // setLogTiming: t0 = the log tap (TEMPORARY, see lib/debug/setLogTiming.ts)

    // Lock to prevent double-clicks
    setLogLockRef.current = true;
    setIsCompletingSet(true);

    // Subtle haptic tick the moment a set is committed (native; no-op on web/iOS WKWebView).
    void lightHaptic();

    try {
      // Complete the set immediately (rest timer starts in parent)
      // What the strip expected for this set (predict, then score). Only a
      // normal set carries it; the score compares at the predicted load.
      const prediction = data.setType === 'normal' ? activePredictionRef.current : null;
      const feedback = data.rirExplicitlySelected || data.feedback.rirSource === 'sensor'
        ? data.feedback
        : { ...data.feedback, rirSource: 'target' as const };
      await onSetComplete({
        weightKg: data.weightKg,
        reps: data.reps,
        rpe: data.rpe,
        note: data.note,
        setType: data.setType,
        feedback: prediction ? { ...feedback, prediction } : feedback,
        bodyweightData: data.bodyweightData,
      });
    } catch (error) {
      console.error('Set submission failed:', error);
      // Lock will be released in finally block
    } finally {
      // Unlock immediately after handler completes - optimistic UI is already
      // applied and the button needs to be ready for the next set ASAP.
      // The handler's lock duration naturally prevents double-taps.
      setLogLockRef.current = false;
      setIsCompletingSet(false);
    }
  };

  // Dropsets log through the same in-flight lock as a normal set. They used to
  // call onSetComplete directly, so a double tap sent two writes carrying the
  // same set number — the second was refused online and silently lost offline.
  // The lock is a ref: both taps of a double tap run before React re-renders,
  // so a state flag alone would still read "unlocked" for the second one.
  const logDropsetSet = (data: {
    weightKg: number;
    reps: number;
    rpe: number;
    parentSetId: string;
  }): boolean => {
    if (setLogLockRef.current || !onSetComplete) return false;
    setLogLockRef.current = true;
    void (async () => {
      try {
        await onSetComplete({ ...data, setType: 'dropset' });
      } catch (error) {
        console.error('Dropset submission failed:', error);
      } finally {
        setLogLockRef.current = false;
      }
    })();
    return true;
  };


  // Apple Watch: publish this card's active logger row (the exact values in
  // the steppers) and let the watch log through completeLoggedSet — the same
  // lock and onSetComplete path as the "Log set" button. Mirrors the logger
  // row's render condition below. See lib/watch/activeLogger.
  const completeLoggedSetRef = useRef(completeLoggedSet);
  completeLoggedSetRef.current = completeLoggedSet;
  const watchLoggerVisible =
    isActive && !pendingDropset && !dropsetMode && pendingSetsCount > 0 && pendingInputs.length > 0;
  const watchUsesBwLoad = isBodyweightExercise && weightMode !== 'bodyweight';
  const watchWeight = watchLoggerVisible
    ? watchUsesBwLoad
      ? bwLoadInput
      : pendingInputs[0].weight
    : '';
  const watchReps = watchLoggerVisible ? pendingInputs[0].reps : '';
  const watchTargetRir = isAmrapSuggested && pendingSetsCount === 1 ? 0 : effectiveTargetRir;
  useEffect(() => {
    if (!watchLoggerVisible) return;
    setActiveLogger({
      snapshot: {
        blockId: block.id,
        setNumber: completedSets.length + 1,
        targetSets: block.targetSets,
        weight: watchWeight,
        reps: watchReps,
        targetRir: watchTargetRir,
        unit,
        minIncrementKg: exercise.minWeightIncrementKg,
        isDurationBased,
        isBodyweight: isBodyweightExercise,
        weightMode,
        userBodyweightKg,
        nextSetElsewhere: Boolean(block.supersetGroupId) || (block.dropsetsPerSet ?? 0) > 0,
      },
      log: (data) => completeLoggedSetRef.current({ ...data, rirExplicitlySelected: true }),
    });
  }, [
    watchLoggerVisible,
    block.id,
    completedSets.length,
    block.targetSets,
    watchWeight,
    watchReps,
    watchTargetRir,
    unit,
    exercise.minWeightIncrementKg,
    isDurationBased,
    isBodyweightExercise,
    weightMode,
    userBodyweightKg,
    block.supersetGroupId,
    block.dropsetsPerSet,
  ]);
  useEffect(() => {
    if (!watchLoggerVisible) clearActiveLogger(block.id);
  }, [watchLoggerVisible, block.id]);
  useEffect(() => () => clearActiveLogger(block.id), [block.id]);

  // Start dropset mode with reduced weight
  const startDropset = (parentSet: SetLog) => {
    // Typical dropset reduces weight by 20-30%
    const reducedWeight = parentSet.weightKg * 0.75;
    setDropsetMode({
      parentSetId: parentSet.id,
      parentWeight: reducedWeight,
    });
    // Stop the rest timer when starting a dropset
    onDropsetStart?.();
  };
  
  // Cancel dropset mode
  const cancelDropset = () => {
    setDropsetMode(null);
  };

  const startEditing = (set: SetLog) => {
    setEditingSetId(set.id);
    setEditWeight(String(displayWeight(set.weightKg, true))); // Preserve exact value when editing
    setEditReps(String(set.reps));
    setEditRpe(String(set.rpe));
    // Same read order as the completed-line display: logged chip first, then RPE.
    const currentRir = set.feedback?.repsInTank ?? rpeToRir(set.rpe);
    setEditRir(currentRir);
    editInitialRirRef.current = currentRir;
  };

  const cancelEditing = () => {
    setEditingSetId(null);
    setEditWeight('');
    setEditReps('');
    setEditRpe('');
    setEditRir(null);
    editInitialRirRef.current = null;
  };

  const saveEdit = () => {
    if (!editingSetId || !onSetEdit) return;
    const weightNum = parseFloat(editWeight);
    const repsNum = parseInt(editReps);
    const rpeNum = parseFloat(editRpe);
    
    // Validate all fields have valid numbers
    if (isNaN(weightNum) || isNaN(repsNum) || isNaN(rpeNum)) {
      console.warn('Invalid edit values:', { editWeight, editReps, editRpe });
      cancelEditing();
      return;
    }
    
    // Validate reasonable ranges
    if (repsNum < 1 || rpeNum < 1 || rpeNum > 10 || weightNum < 0) {
      console.warn('Edit values out of range:', { weightNum, repsNum, rpeNum });
      cancelEditing();
      return;
    }
    
    const weightKg = inputWeightToKg(weightNum, unit);
    // An RIR chip tap overrides the stored effort; otherwise the original RPE
    // passes through untouched (the RIR→RPE mapping is coarser than raw RPE).
    let rpeForSave = rpeNum;
    let repsInTank: RepsInTank | undefined;
    if (editRir !== null && editRir !== editInitialRirRef.current) {
      rpeForSave = rirToRpe(editRir);
      repsInTank = editRir;
    }
    onSetEdit(editingSetId, {
      weightKg,
      reps: repsNum,
      rpe: rpeForSave,
      ...(repsInTank !== undefined ? { repsInTank } : {}),
    });
    cancelEditing();
  };

  // Handle Enter key to save edit
  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEdit();
    } else if (e.key === 'Escape') {
      cancelEditing();
    }
  };

  // Text color for the completed-line quality tag (mockup grammar):
  // stimulative=success, maxed=orange (full credit, hot), effective=neutral,
  // easy=muted, junk=warning, excessive=danger.
  const qualityTextClass = (quality: SetQualityDisplay) => {
    switch (quality) {
      case 'stimulative': return 'text-status-ok';
      case 'maxed': return 'text-orange-400';
      case 'effective': return 'text-ink-2';
      case 'easy': return 'text-ink-2';
      case 'junk': return 'text-status-warn';
      case 'excessive': return 'text-status-bad';
      default: return 'text-ink-2';
    }
  };

  // Suggested weight/reps + reason sentence + plain-language explanation for
  // the SuggestionBanner. Computed fresh from the within-session recommender
  // (NOT from the editable pendingInputs, which only START as the suggestion)
  // so the banner keeps showing the AI suggestion after the user edits the
  // logger fields below it. Calibration / readiness modifiers are flagged
  // inline and fully explained in the info sheet.
  const buildSuggestionInfo = (
    isAmrap: boolean
  ): {
    weight: string;
    reps: string;
    repsLabel: string;
    reason: string;
    explanation: string[];
    showRir: boolean;
    role: SetRole;
    /**
     * One short plain-language line naming where the number comes from
     * ("From your last session: 70 kg × 10 → one step up"). Phrases the
     * branch below that produced the prescription — never a second opinion.
     */
    source: string;
    /**
     * The inputs behind the numbers for the "Why this weight?" summary:
     * the reference set as logged, its logged effort, and the rule the
     * branch below took. Named here, never re-derived (whyThisWeight.ts).
     */
    why: WhyThisWeight | null;
    /**
     * 'set_change' when `source` explains a load that moved since the
     * just-logged set — that line already carries the effort read, so the
     * strip drops the separate logged-effort verdict.
     */
    sourceKind: 'set_change' | null;
    /** The prefill is a cold-start estimate the engine made light on purpose. */
    startsLight: boolean;
    /** The prefill is an educated guess for a machine new to this gym. */
    newEquipmentGuess: boolean;
  } => {
    const lastCompleted = completedSets[completedSets.length - 1];
    const explanation: string[] = [];
    let reason: string;
    let sourceLine = '';
    let startsLight = false;
    // Machine new to this gym: the prefill is an educated guess (badged).
    let newEquipmentGuess = false;
    let why: WhyThisWeight | null = null;
    // Within-session load change (set N → N+1): what the just-logged set
    // showed, as the engine's own branch read it. Null = no e1RM-path
    // recommendation from a logged set (rep-total, session start).
    let setChange: { cause: SetChangeCause | null; lastRir: number | null } | null = null;
    const progressionPhrase = (p: string | undefined) =>
      p === 'add_load' ? 'one step up' : p === 'add_rep' ? 'one more rep' : 'same again';

    // Cold start (no history on this lift): the number is a guess, so the
    // honest instruction is how to pick the weight, not a claim about it. A
    // weight you could do ~(mid reps + target RIR) times leaves the target in
    // reserve at the prefilled mid-range reps.
    const coldStartMaxReps =
      Math.round((block.targetRepRange[0] + block.targetRepRange[1]) / 2) +
      Math.max(0, Math.round(effectiveTargetRir));
    const coldStartPickLine = isDurationBased
      ? 'adjust to a weight you can hold for the target time'
      : `pick a weight you could lift ~${coldStartMaxReps} times`;

    // Observed RIR for the reason string. Half-step values are real data (the
    // RIR-2 "good" chip stores RPE 7.5) — show one decimal, not a rounded lie.
    const fmtRir = (r: number) => (Number.isInteger(r) ? String(r) : r.toFixed(1));

    // Reps, or seconds for a timed exercise (the reps column holds seconds
    // there), for the source line under the suggestion.
    const amountLabel = (set: { reps: number }): string => {
      const reps = getSetReps(set, exercise);
      return reps != null ? String(reps) : `${getSetDuration(set, exercise) ?? 0}s`;
    };

    // Weight delta label for trigger-based reason strings.
    const deltaLabel = (fromKg: number, toWeightStr: string) => {
      // Compare like to like: the logged load as a verbatim repeat would show it.
      const delta = parseFloat(toWeightStr) - suggestionWeight(fromKg, fromKg);
      return delta > 0 ? `${delta} ${weightLabel}` : '';
    };

    let weight = '';
    let reps = Math.round((block.targetRepRange[0] + block.targetRepRange[1]) / 2);
    // The banner prescribes a rep RANGE, never a copied/predicted single count
    // presented as if it were the target (Phase 5 honesty).
    const rangeLabel = `${block.targetRepRange[0]}–${block.targetRepRange[1]}`;
    let repsLabel = rangeLabel;
    let showRir = true;
    let role: SetRole = 'working';

    // INV-4: a delta number in the copy must compare LIKE TO LIKE — the
    // prescribed set vs the SAME set position last session — or say nothing.
    // The just-completed set is a different position under different fatigue;
    // framing off it read "down 5 lbs" on a set that was UP 2.5 vs its
    // position (Arnold Press live defect). framePositionalDelta returns null
    // without a positional reference, and then NO number is rendered.
    const positionalDelta = (shownWeight: string): string | null => {
      const shown = parseFloat(shownWeight);
      const positionalPrev = previousSets[completedSets.length];
      return framePositionalDelta(
        shown,
        positionalPrev && positionalPrev.weightKg > 0
          ? suggestionWeight(positionalPrev.weightKg, positionalPrev.weightKg)
          : undefined,
        completedSets.length + 1,
        weightLabel
      );
    };

    if (lastCompleted) {
      // Within-session: anchor to the just-completed set. This path already re-
      // anchors on whatever the user actually logged, so a logged override (Phase 4)
      // is reflected here with no stale "vs suggestion" commentary.
      const lastSetData = { weightKg: lastCompleted.weightKg, reps: lastCompleted.reps, rpe: lastCompleted.rpe, feedback: lastCompleted.feedback };
      if (repTotalMode) {
        // rep_total: re-derived from today's observed sets (planner parity).
        // No e1RM claims; the invariant flags render like the e1RM path's.
        const next = repTotalNextSet;
        const soFar = next?.totalSoFar ?? completedSets.reduce((a, s) => a + s.reps, 0);
        weight = seedWeightString(next?.weightKg ?? lastCompleted.weightKg, lastCompleted.weightKg);
        reps = next?.reps ?? Math.min(Math.max(lastCompleted.reps, block.targetRepRange[0]), block.targetRepRange[1]);
        repsLabel = String(reps);
        sourceLine = next && repTotalPlan
          ? `From your sets so far today (${soFar} reps)`
          : 'Repeating your last set — no history to plan from yet';
        if (next && repTotalPlan) {
          if (next.rationale === 'reduce_load') {
            reason = `rep-total — reducing the load: last set fell below the ${block.targetRepRange[0]}-rep floor at failure`;
            explanation.push(
              `The last set missed the ${block.targetRepRange[0]}-rep range floor with nothing left in reserve — the load is too heavy for this range, so it steps down to put your demonstrated capacity back at the middle of the range.`
            );
          } else {
            // TWO claims, TWO strings (never one string making both): plan
            // progress is "X of Y planned"; beating last session is measured
            // against last session's ACTUAL total — and only when the totals
            // are honestly comparable (same load).
            const planLine = `${soFar} of ${next.sessionRepTotalTarget} planned`;
            if (next.loadDeviation) {
              // Carried-over item 1, shipped: a lifter-chosen load off the
              // plan invalidates the prior total as a target. The engine's
              // sessionRepTotalTarget is already RE-PRICED onto the actual
              // load (spec §5) — the copy states the number it now serves,
              // never a remainder of the total it just disclaimed.
              reason = `rep-total — load changed (${displayWeight(next.loadDeviation.observedKg, true)} vs ${displayWeight(next.loadDeviation.planKg, true)} ${weightLabel}) — targets re-priced: ${soFar} of ${next.sessionRepTotalTarget} at this load`;
              explanation.push(
                `You're working at ${displayWeight(next.loadDeviation.observedKg, true)} ${weightLabel}, not the planned ${displayWeight(next.loadDeviation.planKg, true)} ${weightLabel} — rep totals only compare at matched loads, so last session's ${next.prevSessionRepTotal} isn't a target today. The plan's targets re-price to ${next.sessionRepTotalTarget} total reps at this load; today sets the new baseline.`
              );
            } else if (!next.totalComparable) {
              reason = `rep-total — ${planLine} (new load — last session's ${next.prevSessionRepTotal} was at ${displayWeight(repTotalPlan.refLoadKg, true)} ${weightLabel})`;
              explanation.push(
                `The load changed this session, so last session's ${next.prevSessionRepTotal}-rep total doesn't apply as a target — today sets the new baseline at this load.`
              );
            } else if (next.beatPrevBy > 0) {
              reason = `rep-total — ${planLine} · beat last session's ${next.prevSessionRepTotal} by ${next.beatPrevBy}`;
              explanation.push(
                `You're past last session's actual total of ${next.prevSessionRepTotal} reps at this load by ${next.beatPrevBy} — everything from here extends the win.`
              );
            } else {
              reason = `rep-total — ${planLine} · ${next.remainingToBeatPrev} to beat last session's ${next.prevSessionRepTotal}`;
              explanation.push(
                `Beat last session's ACTUAL total of ${next.prevSessionRepTotal} reps at this load; ${soFar} logged so far.`
              );
            }
            if (next.positionRef) {
              // INV-4 analog: the only delta claim allowed is like-to-like —
              // this slot vs the SAME set position last session.
              explanation.push(
                `Set ${next.positionRef.setNo} last session was ${next.positionRef.prevReps} reps at this load — that position anchors this set's target.`
              );
            }
          }
          if (next.sessionCapacityClamped) {
            reason += ' · capped at today’s best';
            explanation.push(
              'Capped: the plan asked for more reps than your best set today demonstrates at this load and effort. A rep target is never allowed to exceed what you’ve actually shown this session.'
            );
          }
          if (next.sessionDeclineTrimmed) {
            reason += ' · trimmed — your last set came in under';
            explanation.push(
              `Your last set demonstrated less at this load and effort than an earlier set did, so the target follows the most recent set rather than the plan: ${reps} reps at ${displayWeight(next.weightKg, true)} ${weightLabel}. Capacity only falls as a session goes on — re-asking what a fresher set managed is asking you to beat yourself while more tired.`
            );
          }
          // The engine grades every set's effort; the rep_total banner used
          // to compute this and throw it away, leaving the REST BAR as the
          // only surface that acknowledged a hot set. Same reading, same
          // words, both places (services/suggestionEngine/effortGrade).
          if (next.effortVsTarget === 'harder') {
            explanation.push(
              `That last set ran hotter than the ${effectiveTargetRir} RIR target — the same reading that extended your rest.`
            );
          } else if (next.effortVsTarget === 'easier') {
            explanation.push(
              `That last set came in easier than the ${effectiveTargetRir} RIR target — there were reps left over.`
            );
          }
          if (next.outsideRange === 'below') {
            reason += ` · target ${reps} — below the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range`;
            explanation.push(
              `The re-derived target of ${reps} reps sits below the ${block.targetRepRange[0]}-rep floor — today's sets show the load is running heavy for this range.`
            );
          } else if (next.outsideRange === 'above') {
            reason += ` · target ${reps} — above the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range`;
            explanation.push(
              `The re-derived target of ${reps} reps sits above the ${block.targetRepRange[1]}-rep top of the range — the load is running light.`
            );
          }
        } else {
          // Audit S1 — no session plan (no comparable history for this
          // exercise). The numbers above are the last set echoed back, NOT a
          // derived prescription. Say so: this used to render as an ordinary
          // confident suggestion, which is exactly the silent fallback that
          // makes a broken input look like a working engine.
          reason = `rep-total — no comparable history yet, echoing your last set (${soFar} reps so far)`;
          explanation.push(
            `There's no previous session at a matching load to build a plan from, so there is no derived target yet — the ${reps}-rep suggestion is simply your last set repeated, not a calculated one. Today's sets become the baseline that next session's targets are built from.`
          );
          explanation.push(
            'Rep-total progression: the load stays fixed for the whole session; progress is the session rep total.'
          );
        }
        explanation.push(
          `Add ${exercise.minWeightIncrementKg ? `${displayWeight(exercise.minWeightIncrementKg)} ${weightLabel}` : 'one increment'} next session once every set clears ${block.targetRepRange[0]} reps at the target effort. No estimated 1RM is used for this exercise.`
        );
      } else {
      const rec = recommendNext(lastSetData);
      weight = seedWeightString(rec.weightKg, lastCompleted.weightKg);
      {
        const loggedEffort = lastCompleted.feedback?.repsInTank != null || lastCompleted.rpe != null;
        const fatigueDrop =
          rec.rangeFloorLoadDrop || rec.provenance?.source === 'range_floor';
        setChange = {
          lastRir: loggedEffort ? resolveLastRir(lastSetData, effectiveTargetRir) : null,
          cause: fatigueDrop
            ? 'fatigue'
            : rec.trigger === 'below_rep_min'
              ? 'reps_under'
              : rec.trigger === 'rep_overshoot'
                ? 'reps_over'
                : loggedEffort
                  ? rec.effortVsTarget === 'harder'
                    ? 'harder'
                    : rec.effortVsTarget === 'easier'
                      ? 'easier'
                      : 'on_target'
                  : null,
        };
      }
      reps = rec.reps;
      if (isAmrap && lastCompleted.rpe) {
        reps = Math.max(amrapReps(lastSetData), reps);
      }
      // A within-session prediction of the likely reps is a genuine forecast of
      // the fatigue-driven decline (12→11→10→9), not a copied historical target —
      // show it as the single predicted number.
      repsLabel = String(reps);
      const posDelta = positionalDelta(weight);
      if (rec.positionMatch) {
        // Phase A — position-matched: the target came from what the SAME set
        // position did last session, not from the anchor curve. The claim is
        // derived from rec.provenance — the stage that produced the FINAL
        // numbers — never from the match branch alone, so a progression
        // phrase can no longer attach to a number a later stage changed
        // (the live "go one more rep" over one rep fewer).
        const pm = rec.positionMatch;
        const setNo = completedSets.length + 1;
        const prevDesc = `${displayWeight(pm.prevWeightKg, true)} ${weightLabel} × ${pm.prevReps}`;
        const source = rec.provenance?.source ?? 'position_match';
        const pmAction =
          source === 'load_lever'
            ? 'one step up'
            : source === 'rep_resolve'
              ? 'reps set to beat it'
              : source === 'session_capacity_cap' || source === 'monotonicity_floor'
                ? 'capped at today’s best'
                : source === 'range_floor'
                  ? 'lighter to stay in range'
                  : progressionPhrase(pm.progression);
        sourceLine = `From your last session: ${prevDesc} → ${pmAction}`;
        why = {
          ref: 'last_session',
          refSet: prevDesc,
          refRir: pm.prevRir ?? null,
          rule:
            source === 'load_lever'
              ? 'load_lever'
              : source === 'rep_resolve'
                ? 'reps_to_beat'
                : source === 'session_capacity_cap' || source === 'monotonicity_floor'
                  ? 'capped'
                  : source === 'range_floor'
                    ? 'lighter_for_range'
                    : pm.progression === 'add_load'
                      ? 'add_load'
                      : pm.progression === 'add_rep'
                        ? 'add_rep'
                        : 'hold',
        };
        if (source === 'load_lever') {
          reason = `beating set ${setNo} from last session (${prevDesc}) — more reps can't top it at that load, so up one increment`;
          explanation.push(
            `Set-position matching: last session's set ${setNo} was ${prevDesc}${pm.prevRir != null ? ` at ${pm.prevRir} RIR` : ''}. At that load, every rep count inside the target range measures the same estimated capacity, so adding a rep is not a measurable progression — the load steps up by the smallest increment instead, with reps re-solved inside the range.`
          );
        } else if (source === 'rep_resolve') {
          reason = `beating set ${setNo} from last session (${prevDesc}) — reps re-solved to stay ahead of it`;
          explanation.push(
            `Set-position matching: last session's set ${setNo} was ${prevDesc}${pm.prevRir != null ? ` at ${pm.prevRir} RIR` : ''}. The standard progression step priced below that set, so the reps were re-solved at this load until the target sits above it.`
          );
        } else if (source === 'session_capacity_cap' || source === 'monotonicity_floor') {
          reason = `matched to set ${setNo} from last session (${prevDesc}) — capped at today’s best`;
          explanation.push(
            `Set-position matching: last session's set ${setNo} was ${prevDesc}${pm.prevRir != null ? ` at ${pm.prevRir} RIR` : ''}, but today's sets demonstrate less capacity than that progression asks for. The target is capped at what you've actually shown this session — no progression is claimed.`
          );
        } else if (source === 'range_floor') {
          // Range-floor rule (fatigue-aware prescription, Part 1): the match
          // pointed below the rep-range floor, so the LOAD stepped down to
          // keep the target reps inside the range. The claim is a load
          // reduction for stimulus — never a rep target below the floor,
          // and never a progression phrase.
          reason = `reducing the load to stay in the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range`;
          explanation.push(
            `Set-position matching pointed at set ${setNo} from last session (${prevDesc}${pm.prevRir != null ? ` at ${pm.prevRir} RIR` : ''}), but under today's accumulated fatigue the predicted reps at that load fall below the ${block.targetRepRange[0]}-rep floor. The load steps down so the target stays inside the range — equivalent stimulus at an achievable load, not a max attempt.`
          );
        } else {
          reason =
            pm.progression === 'add_rep'
              ? `matching set ${setNo} from last session (${prevDesc}) — go one more rep`
              : pm.progression === 'add_load'
                ? `set ${setNo} last session hit the rep ceiling (${prevDesc}) — one increment up`
                : `matching set ${setNo} from last session (${prevDesc})`;
          explanation.push(
            `Set-position matching: last session's set ${setNo} was ${prevDesc}${pm.prevRir != null ? ` at ${pm.prevRir} RIR` : ''}. That set carries the same accumulated fatigue this set will, so it anchors the target${
              pm.progression === 'add_rep'
                ? ' — plus one rep, since it was left at or above the target reserve.'
                : pm.progression === 'add_load'
                  ? ' — at the top of the rep range with reserve, so the load steps up one increment and trades a rep.'
                  : ' — held as-is, because it was taken harder than the target effort (repeating it at better effort is the progression).'
            }`
          );
        }
      } else if (rec.noMeaningfulChange) {
        // Phase D: the engine wanted to move the load, but the true
        // prescription sits within half an increment of the current load —
        // say so instead of rendering the no-op as a decision.
        reason = 'holding — no meaningful change available at this increment';
        explanation.push(
          'The prescribed adjustment is smaller than half of the smallest loadable increment for this exercise, so the load holds. Record finer add-on increments for this equipment to unlock smaller steps.'
        );
      } else if (rec.rangeFloorLoadDrop) {
        // Range-floor rule (fatigue-aware prescription, Part 1): predicted
        // reps at the held load fell below the range floor, so the load —
        // not the rep target — absorbed the fatigue.
        reason = `reducing the load to stay in the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range`;
        explanation.push(
          `At the held load the predicted reps fall below the ${block.targetRepRange[0]}-rep floor of the target range — accumulated fatigue this session has that load running heavy. The load steps down so the target reps stay inside the range: same stimulus at an achievable load, not a max attempt.`
        );
      } else {
        // Each engine trigger gets its own factual string: observed reps/RIR vs
        // the target, then the load action — no shared "too light/heavy" copy.
        const lastRir = fmtRir(resolveLastRir(lastSetData, effectiveTargetRir));
        const deltaText = deltaLabel(lastCompleted.weightKg, weight);
        const loadUp = deltaText ? `load +${deltaText}` : 'load up';
        const loadDown = deltaText ? `load -${deltaText}` : 'load down';
        const hasEffortSignal = lastCompleted.feedback?.repsInTank != null || lastCompleted.rpe != null;
        if (rec.rationale === 'increase_load') {
          reason =
            rec.trigger === 'rep_overshoot'
              ? `${lastCompleted.reps} reps over ${rangeLabel} target — ${loadUp}`
              : `${lastCompleted.reps} reps @ ${lastRir} RIR vs ${effectiveTargetRir} target — ${loadUp}`;
        } else if (rec.rationale === 'reduce_load') {
          reason =
            rec.trigger === 'below_rep_min'
              ? `${lastCompleted.reps} reps under ${rangeLabel} target — ${loadDown}`
              : `hit ${lastRir} RIR vs ${effectiveTargetRir} target — ${loadDown}`;
        } else if (lastCompleted.weightKg <= 0 || lastCompleted.reps <= 0) {
          // Engine guard branch: no usable load/rep reference — no rule matched.
          reason = 'no load reference — holding targets';
        } else if (!hasEffortSignal) {
          // No RIR/RPE logged on the reference set — no effort rule can match.
          reason = 'no effort logged — holding load';
        } else if (rec.effortVsTarget === 'easier') {
          reason = `${lastRir} RIR vs ${effectiveTargetRir} target — holding load, rep estimate raised`;
        } else if (rec.effortVsTarget === 'harder') {
          reason = `${lastRir} RIR vs ${effectiveTargetRir} target — holding load, rep estimate lowered`;
        } else {
          reason = `${lastRir} RIR matched ${effectiveTargetRir} target — holding load`;
        }
      }
      if (!rec.positionMatch) {
        const lastDesc = `${displayWeight(lastCompleted.weightKg, true)} ${weightLabel} × ${amountLabel(lastCompleted)}`;
        const action = rec.noMeaningfulChange
          ? 'same weight'
          : rec.rangeFloorLoadDrop
            ? 'lighter to stay in range'
            : rec.rationale === 'increase_load'
              ? 'load up'
              : rec.rationale === 'reduce_load'
                ? 'load down'
                : 'same weight';
        sourceLine = `From your last set: ${lastDesc} → ${action}`;
        const loggedEffort = lastCompleted.feedback?.repsInTank != null || lastCompleted.rpe != null;
        why = {
          ref: 'last_set',
          refSet: lastDesc,
          refRir: loggedEffort ? resolveLastRir(lastSetData, effectiveTargetRir) : null,
          rule: rec.noMeaningfulChange
            ? 'hold'
            : rec.rangeFloorLoadDrop
              ? 'lighter_for_range'
              : rec.rationale === 'increase_load'
                ? 'load_up'
                : rec.rationale === 'reduce_load'
                  ? 'load_down'
                  : 'hold',
          because: rec.noMeaningfulChange || rec.rangeFloorLoadDrop
            ? null
            : rec.rationale === 'increase_load'
              ? rec.trigger === 'rep_overshoot' ? 'reps_over' : 'easier'
              : rec.rationale === 'reduce_load'
                ? rec.trigger === 'below_rep_min' ? 'reps_under' : 'harder'
                : loggedEffort && rec.effortVsTarget !== 'easier' && rec.effortVsTarget !== 'harder'
                  ? 'matched'
                  : null,
        };
        explanation.push(
          `Anchored to your last set: ${displayWeight(lastCompleted.weightKg, true)} ${weightLabel} × ${lastCompleted.reps} at RPE ${lastCompleted.rpe}. Its estimated 1RM sets the capacity this prescription works back from.`
        );
      }
      // Phase 0 (INV-2): the ask was trimmed because it implied more capacity
      // than the best set observed this session — say so, never demand a
      // silent session best under fatigue. (Position-matched prescriptions
      // render the cap as their PRIMARY reason above — no suffix here, so a
      // stale progression claim can never carry a "capped" postscript.)
      if (rec.sessionCapacityClamped && !rec.positionMatch) {
        reason += ' · capped at today’s best';
        explanation.push(
          'Capped: the un-capped suggestion implied more capacity than your best set this session. A late set is never asked to beat what fresh sets demonstrated today.'
        );
      }
      // Phase 0 (INV-1): the predicted reps fall outside the stated range —
      // acknowledge the mismatch instead of rendering "8-12" beside a 7.
      if (rec.outsideRange === 'below') {
        reason += ` · predicted ${reps} — below the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range`;
        explanation.push(
          `Predicted ${reps} reps is below the ${block.targetRepRange[0]}-rep floor of the target range. A rep drop under accumulated fatigue on later sets is normal; if predictions sit below the floor from set 1, the load is too heavy for this range.`
        );
      } else if (rec.outsideRange === 'above') {
        reason += ` · predicted ${reps} — above the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range`;
        explanation.push(
          `Predicted ${reps} reps is above the ${block.targetRepRange[1]}-rep top of the target range — the load is running light for this range, which is the signal that earns a load increase next session.`
        );
      }
      }
    } else if (repTotalMode && repTotalPlan) {
      // rep_total session start: fixed load from history (verbatim on a
      // repeat), first-set rep target from the plan. On a bump the targets
      // derive from OBSERVED reps exchanged for the load change — the banner
      // states the observation they came from, never a floor reset.
      weight = seedWeightString(repTotalPlan.weightKg, repTotalPlan.bumped ? undefined : repTotalPlan.weightKg);
      reps = repTotalPlan.perSetRepTargets[0] ?? block.targetRepRange[0];
      repsLabel = String(reps);
      const firstRef = repTotalPlan.perSetRefReps?.[0];
      sourceLine = `From your last session at ${displayWeight(repTotalPlan.refLoadKg, true)} ${weightLabel} → ${
        repTotalPlan.bumped ? 'one step up' : `beat ${repTotalPlan.prevSessionRepTotal} total reps`
      }`;
      reason = repTotalPlan.bumped
        ? `rep-total — load up; set 1 targets ${reps} (you did ${firstRef ?? '—'} at ${displayWeight(repTotalPlan.refLoadKg, true)} ${weightLabel})`
        : repTotalPlan.bumpDeferred === 'load_cost'
          ? `rep-total — holding the load: a step up would drop you below the ${block.targetRepRange[0]}-rep floor`
          : `rep-total — hold the load, beat last session's ${repTotalPlan.prevSessionRepTotal} total reps`;
      explanation.push(
        'Rep-total progression: this exercise progresses on the session rep total at a fixed load — most of its sets sit past the point where 1RM formulas mean anything, so no estimated 1RM is computed or shown.'
      );
      explanation.push(
        repTotalPlan.bumped
          ? `Every top-load set cleared the ${block.targetRepRange[0]}-rep floor at the target effort, so the load steps up by the smallest increments that keep every target inside the ${block.targetRepRange[0]}–${block.targetRepRange[1]} range. Each set's target is what you actually did at ${displayWeight(repTotalPlan.refLoadKg, true)} ${weightLabel} last session, priced for the heavier load — reps are not reset to the range floor.`
          : repTotalPlan.bumpDeferred === 'load_cost'
            ? `You cleared the ${block.targetRepRange[0]}-rep floor on every top-load set, but at the smallest available increment the heavier load would price your current reps below the floor. The load holds; keep adding reps until the increase fits inside the range.`
            : `Target: beat ${repTotalPlan.prevSessionRepTotal} total reps at this load (aim ${repTotalPlan.sessionRepTotalTarget}+). When every set clears ${block.targetRepRange[0]} at the target effort, the load steps up one increment.`
      );
      // Volume is a CONSTRAINT (planner parity Phase 3): a plan covering
      // fewer sets than the volume baseline requires, or projecting a
      // material tonnage cut, says so explicitly — never a silent readout.
      if (repTotalPlan.recommendedSetCount > block.targetSets) {
        const missing = repTotalPlan.recommendedSetCount - block.targetSets;
        reason += ` · add ${missing} set${missing === 1 ? '' : 's'} to match last session`;
        explanation.push(
          `Last session was ${repTotalPlan.prevSessionSetCount} sets (${Math.round(convertWeightForDisplay(repTotalPlan.prevSessionVolumeKg, unit)).toLocaleString('en-US')} ${weightLabel} of volume); today's plan only has ${block.targetSets}. Add ${missing} more set${missing === 1 ? '' : 's'} so the plan doesn't cut your volume.`
        );
      }
      if (repTotalPlan.volumeShortfall) {
        const prevVol = Math.round(convertWeightForDisplay(repTotalPlan.volumeShortfall.prevKg, unit));
        const projVol = Math.round(convertWeightForDisplay(repTotalPlan.volumeShortfall.projectedKg, unit));
        const pct = Math.round((1 - repTotalPlan.volumeShortfall.projectedKg / repTotalPlan.volumeShortfall.prevKg) * 100);
        reason += ` · projects ${pct}% below last session's volume`;
        explanation.push(
          `Heads-up: even at ${repTotalPlan.recommendedSetCount} sets this plan projects ${projVol.toLocaleString('en-US')} ${weightLabel} of volume vs ${prevVol.toLocaleString('en-US')} last session (−${pct}%).`
        );
      }
      if (repTotalPlan.rampHistory) {
        // Explicit ramped-history rule: grading and totals read the
        // top-load sets only, and the banner names the load it graded at.
        explanation.push(
          `Last session ramped across loads. Rep-total rules grade only the top-load sets (${displayWeight(repTotalPlan.refLoadKg, true)} ${weightLabel}): lighter ramp sets neither earn nor block the increment, and rep totals compare only at that load.`
        );
      }
    } else {
      // Session start: role-aware seed for this slot (services/setRecommender).
      // Working slots anchor on the e1RM (clamped ±10% of recent working weight);
      // ramp/feeder slots take a % of the top working set with no RIR claim.
      const { seed, prevSet, gridRoundedUp } = buildSlotSeed(completedSets.length);
      role = seed.role;
      showRir = seed.showRirTarget;
      reps =
        seed.anchorSource === 'position_match' && seed.seedReps !== undefined
          ? seed.seedReps
          : Math.round((seed.repRange[0] + seed.repRange[1]) / 2);
      repsLabel = `${seed.repRange[0]}–${seed.repRange[1]}`;

      if (seed.weightKg > 0) {
        weight = seedWeightString(seed.weightKg, prevSet?.weightKg);
      } else if (suggestedWeight > 0) {
        weight = seedWeightString(suggestedWeight);
      }

      if (seed.role === 'ramp') {
        const pct = Math.round(RAMP_LOAD_FRACTION * 100);
        reason = `ramp set — ~${pct}% of today's top working set`;
        sourceLine = `Warm-up: ~${pct}% of today's top set`;
        why = { ref: null, rule: 'warmup', pct };
        explanation.push(
          `This is a ramp/feeder set (~${pct}% of today's top working set), so there's no RIR target and it isn't counted as junk volume.`
        );
        if (anchorE1RMKg > 0) {
          explanation.push(
            `Top working set today is prescribed from your best estimated 1RM (${displayWeight(anchorE1RMKg)} ${weightLabel}).`
          );
        }
      } else if (seed.anchorSource === 'e1rm') {
        // Name the ACTUAL binder (no silent failures): the parenthetical and
        // the info-sheet line must say which rule moved the number, with the
        // pre-clamp value — never describe the ±10% band when the bump gate
        // (or the noise floor) was what bound.
        const binder = seed.clampBinder ?? 'none';
        const preClamp =
          seed.preClampWeightKg && seed.preClampWeightKg > 0
            ? `${displayWeight(seed.preClampWeightKg)} ${weightLabel}`
            : null;
        const holdNote =
          binder === 'bump_gate'
            ? '(held at recent working weight — increase not earned yet)'
            : binder === 'band_high'
              ? '(capped near recent working weight)'
              : binder === 'band_low'
                ? '(raised to near recent working weight)'
                : binder === 'noise_floor'
                  ? '(held — no meaningful change available at this increment)'
                  : null;
        sourceLine =
          binder === 'bump_gate'
            ? 'From your recent sets on this lift — held until you top the rep range'
            : 'From your recent sets on this lift';
        why = { ref: null, rule: binder === 'bump_gate' ? 'held_until_top' : 'from_recent' };
        reason = holdNote
          ? `working weight from your ~${displayWeight(anchorE1RMKg)} ${weightLabel} est. 1RM ${holdNote}`
          : `working weight from your ~${displayWeight(anchorE1RMKg)} ${weightLabel} est. 1RM`;
        explanation.push(
          `Prescribed from your best estimated 1RM (${displayWeight(anchorE1RMKg)} ${weightLabel}) for ${seed.repRange[0]}–${seed.repRange[1]} reps at ${effectiveTargetRir} RIR.`
        );
        if (binder === 'bump_gate') {
          explanation.push(
            `Held at your recent ${displayWeight(previousTopSetWeightKg, true)} ${weightLabel} working weight: last session's top set didn't reach the top of the rep range, so no load increase yet${preClamp ? ` (the 1RM curve alone suggested ${preClamp})` : ''}.`
          );
        } else if (binder === 'band_high') {
          explanation.push(
            `Capped to within ±${Math.round(WORKING_WEIGHT_CLAMP_FRACTION * 100)}% of your recent ${displayWeight(previousTopSetWeightKg)} ${weightLabel} working weight — a hot 1RM estimate can't prescribe a big jump in one session${preClamp ? ` (curve suggested ${preClamp})` : ''}.`
          );
        } else if (binder === 'band_low') {
          explanation.push(
            `Raised to within ±${Math.round(WORKING_WEIGHT_CLAMP_FRACTION * 100)}% of your recent ${displayWeight(previousTopSetWeightKg)} ${weightLabel} working weight — one weak estimate can't collapse the load in one session${preClamp ? ` (curve suggested ${preClamp})` : ''}.`
          );
        } else if (binder === 'noise_floor') {
          explanation.push(
            `Held: the curve suggested ${preClamp ?? 'a change'}, within the minimum-meaningful-change threshold of your recent working weight — sub-increment adjustments are noise, not prescriptions.`
          );
        }
        // Honest-reps floor check (Phase 4): if the predicted rep count at
        // this weight falls below the range floor, the weight — not the rep
        // display — is the problem. Say so instead of silently prefilling
        // e.g. 10 against a 12–20 target.
        const predictedReps = seedRepsForWeight(seed.weightKg, seed);
        if (predictedReps > 0 && predictedReps < seed.repRange[0]) {
          reason += ` · predicted ~${predictedReps} reps — below your ${seed.repRange[0]}–${seed.repRange[1]} target`;
          explanation.push(
            `Heads-up: at this weight the curve predicts ~${predictedReps} reps — below the ${seed.repRange[0]}-rep floor of your target range. If that matches how it feels, the weight is set too high for this rep range (or the range should move down).`
          );
        }
      } else if (seed.anchorSource === 'position_match' && seed.positionMatch) {
        // Phase A — position-matched seed: the target is last session's set at
        // this position plus the smallest meaningful progression, so show the
        // specific target instead of the range midpoint.
        const pm = seed.positionMatch;
        const setNo = completedSets.length + 1;
        const prevDesc = `${displayWeight(pm.prevWeightKg, true)} ${weightLabel} × ${pm.prevReps}`;
        if (seed.seedReps !== undefined) repsLabel = String(seed.seedReps);
        sourceLine = gridRoundedUp
          ? `From your last session: ${prevDesc} → rounded up to the nearest plate, same reps`
          : `From your last session: ${prevDesc} → ${progressionPhrase(pm.progression)}`;
        why = {
          ref: 'last_session',
          refSet: prevDesc,
          refRir: pm.prevRir ?? null,
          rule: gridRoundedUp
            ? 'rounded_up'
            : pm.progression === 'add_rep'
              ? 'add_rep'
              : pm.progression === 'add_load'
                ? 'add_load'
                : 'hold',
        };
        reason = gridRoundedUp
          ? `matching set ${setNo} from last session (${prevDesc}) — rounded up to the nearest plate, so same reps`
          : pm.progression === 'add_rep'
            ? `matching set ${setNo} from last session (${prevDesc}) — go one more rep`
            : pm.progression === 'add_load'
              ? `set ${setNo} last session hit the rep ceiling (${prevDesc}) — one increment up`
              : `matching set ${setNo} from last session (${prevDesc})`;
        explanation.push(
          `Set-position matching: last session's set ${setNo} was ${prevDesc}${pm.prevRir != null ? ` at ${pm.prevRir} RIR` : ''} — the same position in a comparable session carries the same accumulated fatigue, so it anchors this target${
            gridRoundedUp
              ? '. It was left at or above the target reserve, but your plates round this load up to a little more than last time — that is the progression, so the reps stay the same rather than also adding one.'
              : pm.progression === 'add_rep'
                ? ', plus one rep (it was left at or above the target reserve).'
                : pm.progression === 'add_load'
                  ? '; at the top of the rep range with reserve, the load steps up one increment and trades a rep.'
                  : '; held as-is because it was taken harder than the target effort.'
          }`
        );
      } else if (seed.anchorSource === 'last_session' && prevSet) {
        const prevRir = prevSet.rpe != null ? rpeToRir(prevSet.rpe) : null;
        // Same trigger→string mapping as the within-session banner, phrased
        // against last session's set (the seed's reference).
        const prevDelta = deltaLabel(prevSet.weightKg, weight);
        const seedUp = prevDelta ? `load +${prevDelta}` : 'load up';
        const seedDown = prevDelta ? `load -${prevDelta}` : 'load down';
        const seedAction =
          seed.trigger === 'rep_overshoot' || seed.trigger === 'top_range_reserve'
            ? 'load up'
            : seed.trigger === 'below_rep_min' || seed.trigger === 'rir_deficit'
              ? 'load down'
              : 'same again';
        sourceLine = `From your last session: ${displayWeight(prevSet.weightKg, true)} ${weightLabel} × ${amountLabel(prevSet)} → ${seedAction}`;
        why = {
          ref: 'last_session',
          refSet: `${displayWeight(prevSet.weightKg, true)} ${weightLabel} × ${amountLabel(prevSet)}`,
          refRir: prevRir,
          rule:
            seed.trigger === 'top_range_reserve'
              ? 'add_load'
              : seedAction === 'load up'
                ? 'load_up'
                : seedAction === 'load down'
                  ? 'load_down'
                  : 'hold',
          because:
            seed.trigger === 'rep_overshoot'
              ? 'reps_over'
              : seed.trigger === 'below_rep_min'
                ? 'reps_under'
                : seed.trigger === 'rir_deficit'
                  ? 'harder'
                  : null,
        };
        if (seed.trigger === 'rep_overshoot') {
          reason = `${prevSet.reps} reps over ${rangeLabel} target last session — ${seedUp}`;
        } else if (seed.trigger === 'top_range_reserve') {
          reason = `${prevSet.reps} reps @ ${fmtRir(prevRir ?? effectiveTargetRir)} RIR vs ${effectiveTargetRir} target last session — ${seedUp}`;
        } else if (seed.trigger === 'below_rep_min') {
          reason = `${prevSet.reps} reps under ${rangeLabel} target last session — ${seedDown}`;
        } else if (seed.trigger === 'rir_deficit') {
          reason = `hit ${fmtRir(prevRir ?? effectiveTargetRir)} RIR vs ${effectiveTargetRir} target last session — ${seedDown}`;
        } else {
          reason = 'repeating last session';
        }
        explanation.push(
          `No estimated 1RM on record yet, so the load is anchored to last session: ${displayWeight(prevSet.weightKg, true)} ${weightLabel} × ${prevSet.reps}${prevRir != null ? ` at ${prevRir} RIR` : ''}.`
        );
      } else if (weight && coldStartSuggestion) {
        // Name the estimation rung that produced the number (transfer from a
        // logged related exercise vs profile heuristic) — the user should know
        // which source fired.
        reason = coldStartSuggestion.reason;
        explanation.push(coldStartSuggestion.explanation);
        const transferFrom =
          coldStartSuggestion.transferFrom ??
          coldStartSuggestion.reason.match(/from your (.+?) strength/i)?.[1];
        // Name what the guess rests on, in plain words: "no explanation of
        // why 65 lbs" was the panel's complaint about a bare "Starting guess".
        const basis = transferFrom
          ? `your ${transferFrom}`
          : COLD_START_BASIS[coldStartSuggestion.estimateSource ?? ''] ?? null;
        // "Set on the light side" only when the engine made THIS number light
        // and the prefill is still that number (a seed may have replaced it).
        const shownKg = inputWeightToKg(parseFloat(weight), unit);
        const lightTolKg = Math.max(exercise.minWeightIncrementKg ?? 0, 2.5);
        startsLight =
          coldStartSuggestion.startsLight === true &&
          Number.isFinite(shownKg) &&
          Math.abs(shownKg - coldStartSuggestion.weightKg) <= lightTolKg;
        // Never a bare "guess": with no named rung it is still the profile
        // estimate (the reason and the ⓘ sheet already say so).
        sourceLine = coldStartSuggestion.newEquipment
          ? newEquipmentGuessLine({
              gymName: coldStartSuggestion.newEquipment.gymName ?? machineLocationName ?? null,
              fromGym: coldStartSuggestion.newEquipment.fromGym,
              basis: basis ?? 'your training profile',
            })
          : coldStartSourceLine({
              basis: basis ?? 'your training profile',
              startsLight,
              pickHint: coldStartPickLine,
            });
        newEquipmentGuess = !!coldStartSuggestion.newEquipment;
        why = { ref: null, rule: 'start_guess', basis };
      } else if (weight) {
        // No estimate handed down by the page (e.g. no height/weight on the
        // profile): the prefill is the block's stored target, which session
        // start estimated from the profile. Name that basis, claim nothing
        // about it being light.
        sourceLine = coldStartSourceLine({ basis: 'your training profile', startsLight: false, pickHint: coldStartPickLine });
        why = { ref: null, rule: 'start_guess', basis: 'your training profile' };
        reason = 'starting point estimated from your training profile';
        explanation.push('No history for this exercise yet — the starting weight is estimated from your profile and calibrated lifts.');
      } else if (isDurationBased) {
        // Loud-skip surface (durationPolicy): the engine deliberately does not
        // fabricate a load for a timed exercise with no history — say so here
        // instead of leaving only a console warning.
        reason = 'no load prescription for this timed exercise yet';
        sourceLine = 'No history yet — pick a weight you can hold';
        explanation.push(
          `Timed exercise: no history to anchor a load on, so none is suggested. Pick a weight you can hold for ~${block.targetRepRange[0]}s at the target effort — the engine progresses from what you log.`
        );
      } else {
        reason = 'enter your working weight to calibrate';
        // No number to explain: say how to pick one, in plain words (a
        // first-run beginner otherwise saw an empty weight and no reason).
        sourceLine = machineLocationName
          ? `No confirmed sets at ${machineLocationName} yet. Enter a starting weight.`
          : `No history yet — ${coldStartPickLine}. Suggestions learn from what you log`;
        explanation.push('Log a first set and future suggestions will anchor to it.');
      }
    }

    explanation.push(
      showRir
        ? `Target: ${block.targetRepRange[0]}–${block.targetRepRange[1]} ${isDurationBased ? 'seconds' : 'reps'} leaving ${effectiveTargetRir} in reserve (RIR ${effectiveTargetRir}).`
        : `Target: a controlled ${block.targetRepRange[0]}–${block.targetRepRange[1]} ${isDurationBased ? 'seconds' : 'reps'} — ramp sets have no effort target.`
    );

    // Why today's effort target differs from the program's. Rides the
    // visible source line too (the reason itself lives in the ⓘ sheet when a
    // source line shows), so an "@ 3 RIR" on a 2-RIR program is never
    // unexplained on the strip.
    const targetNotes: string[] = [];
    if (showRir && adjustedRir?.hasAdjustment && adjustedRir.adjustmentReason) {
      reason += ' · calibration-adjusted';
      targetNotes.push('target calibrated to how you rate effort');
      explanation.push(`Calibration: ${adjustedRir.adjustmentReason}.`);
    }
    if (showRir && readinessModulation?.banner) {
      reason += ' · eased for readiness';
      targetNotes.push('eased for readiness');
      explanation.push(`Readiness: ${readinessModulation.banner}.`);
    }
    if (isAmrap) {
      explanation.push('Last set: push to failure (AMRAP) so the app can calibrate how you rate effort.');
    }

    // Deload session: the weight/reps still come from the (already-reduced)
    // deload prescription, but the rationale holds light rather than pushing
    // progression — and this session is excluded from PRs, e1RM trends and
    // next-week anchoring.
    if (isDeloadSession) {
      reason = 'deload — reduced load this session';
      sourceLine = 'Deload: lighter on purpose so you recover';
      why = { ref: null, rule: 'deload' };
      explanation.unshift(
        'Deload session: keeping the load easy to shed fatigue. This session is held out of PRs, e1RM trends and next session’s weight suggestion.'
      );
    }

    // 'Stop'-severity joint pain flagged on any set of THIS exercise this
    // session immediately softens the next suggestion: never progress — hold
    // at −10% of the flagged working weight instead.
    const stopFlaggedSet = [...completedSets]
      .reverse()
      .find((s) => s.feedback?.discomfort?.severity === 'stop');
    if (stopFlaggedSet && !isDeloadSession) {
      const flaggedPart = stopFlaggedSet.feedback?.discomfort?.bodyPart;
      const partLabel = flaggedPart
        ? getBodyPartDisplayName(flaggedPart).toLowerCase()
        : 'joint';
      const anchorKg = stopFlaggedSet.weightKg;
      if (anchorKg > 0) {
        weight = seedWeightString(anchorKg * 0.9);
      }
      reason = `easing off — you flagged ${partLabel} pain here`;
      sourceLine = `Eased off ~10% because you flagged ${partLabel} pain`;
      why = { ref: null, rule: 'pain' };
      explanation.unshift(
        `You stopped a set for ${partLabel} pain, so the load is backed off ~10% instead of progressing. If it still hurts, swap to a variation (⋯ menu → Swap).`
      );
    }

    // Progressions off a logged set get their reason ON the strip, no tap
    // ("Last time 65 lbs × 13, 2 reps left → +1 rep" — whyThisWeightLine),
    // replacing the "From your last …" line that said the same thing less
    // plainly. It always shows, so the engine's reason moves to the ⓘ sheet.
    // First-time lifts keep their line above, which already names the basis
    // and adds how to pick the weight.
    const whyLine = why?.rule === 'start_guess' ? null : whyThisWeightLine(why);
    if (whyLine) sourceLine = whyLine;

    // First time on a barbell lift and the guess is the empty bar (a
    // beginner's usual prefill): say why that's right and what to do next.
    if (
      why?.rule === 'start_guess' &&
      !isDurationBased &&
      weight &&
      isEmptyBarLoad(inputWeightToKg(parseFloat(weight), unit), deriveEquipmentClass(exercise))
    ) {
      sourceLine = emptyBarStartLine(reps);
    }

    // A load that MOVES between sets today names the set that moved it, on
    // the strip: "Set 1 was 140 lbs × 9 at 1 left (harder than target) →
    // back to 135 lbs". Without it a position-matched set 2 read "Last time
    // 135 × 10 → same weight" under a set 1 of 140 — the drop was silent.
    // Pain and deload lines keep priority (they say why on their own).
    let sourceKind: 'set_change' | null = null;
    if (setChange && lastCompleted && weight && why?.rule !== 'pain' && why?.rule !== 'deload') {
      const lastShown = suggestionWeight(lastCompleted.weightKg, lastCompleted.weightKg);
      const nextShown = parseFloat(weight);
      if (Number.isFinite(nextShown) && Math.abs(nextShown - lastShown) > 0.001) {
        const sameShown = (kg: number) => kg > 0 && Math.abs(suggestionWeight(kg, kg) - nextShown) < 0.001;
        sourceLine = setChangeLine({
          setNo: completedSets.length,
          lastSet: `${displayWeight(lastCompleted.weightKg, true)} ${weightLabel} × ${amountLabel(lastCompleted)}`,
          lastRir: setChange.lastRir,
          cause: setChange.cause,
          direction: nextShown < lastShown ? 'down' : 'up',
          back:
            completedSets.slice(0, -1).some((s) => sameShown(s.weightKg)) ||
            previousSets.some((s) => sameShown(s.weightKg)),
          next: `${weight} ${weightLabel}`,
        });
        sourceKind = 'set_change';
      }
    }

    // The reason often already says where the number came from ("set 1 last
    // session hit the rep ceiling (77 lbs × 10) — one increment up"); a
    // "From your last session: …" line under it would repeat it.
    const reasonNamesSource = /^From your last/.test(sourceLine) && /\blast (session|set)\b/i.test(reason);
    // Beginner mode keeps the line: there the engine's reason lives in the
    // ⓘ sheet, so dropping the source would leave the prefill unexplained.
    const source = reasonNamesSource && !beginner ? '' : sourceLine;
    // "Last session" / "last time" only with a completed logged set on this
    // lift to point at (previousSets = completed sessions' working sets).
    return withoutUnbackedHistoryClaims(
      {
        weight,
        reps: String(reps),
        repsLabel,
        reason,
        explanation,
        showRir,
        role,
        source: source && targetNotes.length > 0 ? `${source} · ${targetNotes.join(' · ')}` : source,
        sourceKind,
        why,
        // Deload / pain lines replace the start line, so the claim goes too.
        startsLight: startsLight && why?.rule === 'start_guess',
        // Deload / pain lines replace the start line, so the badge goes too.
        newEquipmentGuess: newEquipmentGuess && why?.rule === 'start_guess',
      },
      previousSets.length > 0
    );
  };

  // The MOST RECENT completed set's next-set call (services/
  // setRecommendationLine). Load and reps are the prescription engine's —
  // the active banner's numbers for the next set, recommendSessionStart off
  // today's sets after the last planned set. The coach effort finding only
  // (a) supplies the banner verdict and (b) may hold an engine "add" when
  // velocity says the set was far harder than logged. Null where the engine
  // has nothing to offer (bodyweight, duration, rep-total next session, no
  // prescribed load).
  const lastCompletedSet = completedSets[completedSets.length - 1];
  const latestMotion =
    motionLatest && lastCompletedSet && motionLatest.setId === lastCompletedSet.id ? motionLatest : null;
  const latestEngine = (() => {
    const last = lastCompletedSet;
    if (!last || isDurationBased || isBodyweightExercise || last.weightKg <= 0) return null;
    if (pendingSetsCount > 0) {
      const suggestion = buildSuggestionInfo(isAmrapSuggested && pendingSetsCount === 1);
      const shown = parseFloat(suggestion.weight);
      const reps = parseInt(suggestion.reps, 10);
      if (!Number.isFinite(shown) || shown <= 0 || !Number.isFinite(reps)) return null;
      return {
        scope: 'next_set' as const,
        engine: {
          weightKg: inputWeightToKg(shown, unit),
          reps,
          effortVsTarget: recommendNext(last).effortVsTarget,
        },
      };
    }
    if (repTotalMode) return null;
    const rec = recommendSessionStart({
      prevWeightKg: last.weightKg,
      prevReps: last.reps,
      prevRir: resolveLastRir(last, effectiveTargetRir),
      targetRepRange: block.targetRepRange,
      targetRir: effectiveTargetRir,
      minIncrementKg: exercise.minWeightIncrementKg,
      availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
      prevSessionSets: toPrevSessionSets(completedSets),
      priorSessionSets: toPrevSessionSets(previousSets),
    });
    if (!(rec.weightKg > 0)) return null;
    return {
      scope: 'next_session' as const,
      engine: { weightKg: rec.weightKg, reps: rec.reps, effortVsTarget: rec.effortVsTarget },
    };
  })();
  const latestCall: NextSetCall | null =
    latestEngine && lastCompletedSet
      ? composeNextSetCall({
          ...latestEngine,
          lastWeightKg: lastCompletedSet.weightKg,
          repRange: block.targetRepRange,
          loggedRir:
            lastCompletedSet.feedback?.repsInTank != null
              ? lastCompletedSet.feedback.repsInTank
              : lastCompletedSet.rpe != null
                ? Math.max(0, rpeToRir(lastCompletedSet.rpe))
                : null,
          formBrokeDown: lastCompletedSet.feedback?.form === 'ugly',
          effort: latestMotion?.effort ?? null,
          higherEffortMinLoggedRir: MOTION_SET_CONFIG.recommendation.higherEffortMinLoggedRir,
          formatWeight: (kg) => `${suggestionWeight(kg)} ${unit === 'lb' ? 'lb' : 'kg'}`,
        })
      : null;
  // The banner is the ONE home of the next-set call: "{verdict} → W × R".
  const bannerVerdict = !lastCompletedSet
    ? null
    : latestMotion?.verdictShort ??
      (latestEngine ? loggedEffortVerdict(latestEngine.engine.effortVsTarget) : null);
  // A velocity hold must not leave the engine's heavier load in an
  // untouched weight field under a banner that says "hold".
  const heldLoadKg = latestCall?.heldByVelocity && pendingSetsCount > 0 ? latestCall.weightKg : null;

  // Predict, then score (setPrediction): the just-logged set against what the
  // strip expected, and how often the expectation held on this lift today.
  // The prediction rode on the set's feedback when it was logged.
  const lastPredictionOutcome = lastCompletedSet
    ? predictionOutcome({
        prediction: lastCompletedSet.feedback?.prediction,
        loggedReps: getSetReps(lastCompletedSet, exercise) ?? 0,
        loggedWeightKg: lastCompletedSet.weightKg,
        hasNextSet: pendingSetsCount > 0,
      })
    : null;
  const predictionScoreLine = lastPredictionOutcome
    ? [
        `Set ${completedSets.length}: ${lastPredictionOutcome.text}`,
        accuracyLine(
          predictionAccuracy(
            completedSets.map((s) => ({
              prediction: s.feedback?.prediction,
              loggedReps: getSetReps(s, exercise) ?? 0,
              loggedWeightKg: s.weightKg,
            }))
          ),
          'today'
        ),
      ]
        .filter(Boolean)
        .join(' · ')
    : null;
  // Written each render by the active-set block below; read when the set is logged.
  const activePredictionRef = useRef<SetPrediction | null>(null);
  useEffect(() => {
    if (heldLoadKg === null || manualEditsRef.current.get(0)?.weight) return;
    const shown = String(suggestionWeight(heldLoadKg));
    setPendingInputs((prev) =>
      prev.length > 0 && prev[0].weight !== shown ? [{ ...prev[0], weight: shown }, ...prev.slice(1)] : prev
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldLoadKg, lastCompletedSet?.id]);

  // Report the active set's live suggestion to the parent (the page's sticky
  // rest bar renders it as "next · 60 kg × 7"). Mirrors the SuggestionBanner
  // conditions/values exactly so the two surfaces can't disagree. Runs after
  // every render; the ref guard means the parent only hears actual changes.
  //
  // TODO(live-suggestion-state): this card→page callback is a point-to-point
  // patch. If any other consumer of the live recommendation appears, move the
  // suggestion into workoutStore and have the banner, rest bar, and pending
  // set pre-fills all read the same state. Known symptom of today's split
  // sources: after inline-editing a logged set, the pending next set's
  // pre-fill does not re-sync with the correction (only this banner/rest-bar
  // pair recomputes).
  const lastReportedSuggestionRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!onActiveSuggestionChange) {
      // Deactivated (another card is current). Clear the guard so switching
      // back to this card always re-reports — the parent's label currently
      // belongs to the other card, so an unchanged-label suppression here
      // would leave the rest bar showing the wrong exercise's target.
      lastReportedSuggestionRef.current = undefined;
      return;
    }
    let label: string | null = null;
    if (isActive && !pendingDropset && !dropsetMode && pendingSetsCount > 0 && pendingInputs.length > 0) {
      const activeIsAmrap = isAmrapSuggested && pendingSetsCount === 1;
      const suggestion = buildSuggestionInfo(activeIsAmrap);
      const bannerWeight = isBodyweightExercise
        ? weightMode === 'bodyweight'
          ? 'BW'
          : `BW ${weightMode === 'weighted' ? '+' : '-'}${bwLoadInput || '0'} ${weightLabel}`
        : `${suggestion.weight || '—'} ${weightLabel}`;
      label = `${bannerWeight} × ${suggestion.repsLabel || '—'}${isDurationBased ? 's' : ''}`;
    }
    if (lastReportedSuggestionRef.current !== label) {
      lastReportedSuggestionRef.current = label;
      onActiveSuggestionChange(label);
    }
  });

  // Meta line under the header pills:
  // "{muscle} · last session 45 lbs × 8, × 8 · 40 lbs × 10, × 8 @ 0–3 RIR"
  //
  // Phase 0b: rendered through formatSetHistoryLine (lib/formatSetHistory) —
  // per-set loads honestly grouped, ALL sets included (long sessions become
  // an explicit range summary, never a silent slice), and effort shown as the
  // honest span across sets instead of set 1's RIR standing in for the whole
  // session. The old inline version attributed set 1's load to every set,
  // sliced to 3 sets, and collapsed the RIR — live corruption on Arnold
  // Press ("45 lbs x 8, x 8, x 10 @ 3 RIR" for a 45/45/40/40 session).
  // Bodyweight sets with a recorded breakdown read "BW+25 lbs × 14" so the
  // added load is visible instead of the blended effective number.
  const injuryNote = injuryNoteFromReason(block.suggestionReason);
  const prefillInjuryArea = injuryAreaForPrefill(exercise, currentInjuries, injuryNote);

  const lastSessionMeta = (() => {
    const lastSets = exerciseHistory?.lastWorkoutSets ?? [];
    if (lastSets.length === 0) return null;
    const line = formatSetHistoryLine(
      lastSets.map((s) => {
        // "BW" carries no unit; "BW+25" does. Covers both the recorded
        // composition and the bodyweight-derived fallback ("~BW+25").
        const label = historySetWeightLabel(s);
        const isBwLabel = label.startsWith('BW') || label.startsWith('~BW');
        const hasLoad = /[+−]/.test(label);
        return {
          weightLabel: isBwLabel ? `${label}${hasLoad ? ` ${weightLabel}` : ''}` : `${label} ${weightLabel}`,
          reps: s.reps,
          // Single RPE→RIR conversion app-wide: the bucketed rpeToRir the
          // engine reads sets with (raw Math.round(10 − rpe) disagreed at RPE
          // 7.5: header said 3 where the engine graded 2).
          // Beginner mode: the plain weight × reps only — no "@ 1–2 RIR".
          rir: !beginner && s.rpe != null ? Math.max(0, rpeToRir(s.rpe)) : null,
        };
      }),
      { secondsSuffix: isDurationBased }
    );
    if (!line) return null;
    // Location-scoped calibration tag: for a local-scope exercise, mark whether
    // the last session shown is this gym's own track ("· here") or a softened
    // estimate carried over from another gym (rule 11).
    //
    // When this exercise is pinned to a machine of its own, "here" would be a
    // lie — the numbers are that machine's, not the session gym's — so the tag
    // names it instead.
    let locationTag = '';
    if (exerciseHistory?.progressionScope === 'local') {
      if (exerciseHistory.estimatedFromOtherLocation) {
        locationTag = locationOverrideName
          ? ` · est. — first time on ${locationOverrideName}`
          : ' · est. from another gym';
      } else {
        const gym = locationOverrideName ?? machineLocationName;
        locationTag = gym ? ` · at ${gym}` : ' · here';
      }
    }
    // Total tonnage of the last session (from main's volume-display work),
    // so the summary line answers "how much total weight did I move" without
    // expanding the history detail — appended to the Phase 0b honest per-set
    // line rather than the old single-load format it originally rode on.
    const volPart =
      lastSessionVolume != null && !beginner
        ? ` · ${lastSessionVolume.toLocaleString('en-US')} ${weightLabel} vol`
        : '';
    // The tag leads the set list instead of trailing the whole line: this
    // meta line truncates on phones, and the one signal saying WHICH gym's
    // track these numbers are ("here" vs a softened other-gym estimate) must
    // never be the part that gets cut off.
    return locationTag
      ? `last session${locationTag} — ${line}${volPart}`
      : `last session ${line}${volPart}`;
  })();

  // Tooltip for the progression pace pill: E1RM trend vs expectation, plus
  // what the top set did versus the previous session (weight/rep deltas).
  const progressionTitle = (() => {
    if (!progressionInsight) return undefined;
    const sign = progressionInsight.weeklyChangePct >= 0 ? '+' : '';
    let title = `E1RM trend ${sign}${progressionInsight.weeklyChangePct}%/week · expected ~${progressionInsight.expectedWeeklyPct}%/week for your level`;
    const delta = progressionInsight.lastSessionDelta;
    if (delta && (delta.weightKg !== 0 || delta.reps !== 0)) {
      const parts: string[] = [];
      if (delta.weightKg !== 0) {
        parts.push(
          `${delta.weightKg > 0 ? '+' : ''}${convertWeightForDisplay(delta.weightKg, unit)} ${weightLabel}`
        );
      }
      if (delta.reps !== 0) {
        parts.push(`${delta.reps > 0 ? '+' : ''}${delta.reps} rep${Math.abs(delta.reps) === 1 ? '' : 's'}`);
      }
      title += ` · top set ${parts.join(', ')} vs prior session`;
    }
    return title;
  })();

  const safetyTier = getFailureSafetyTier(exercise);
  // Active caution flag (push_cautiously / protect). Signalled ONLY by the
  // amber tint on the title row's (i) icon; the reason renders in the
  // exercise info view.
  const isCautionedExercise = safetyTier !== 'push_freely';

  // Status pills line (plateau/pace/superset) renders only when at least one
  // pill exists — most exercises keep a single-line header.
  // rep_total exercises show no e1RM-derived chrome: the pace pill and the
  // plateau badge are both e1RM-trend readings.
  // A stall pill ("Stalled: 4 sessions at same load") next to "▲ Trend:
  // ahead" reads as two verdicts arguing; the stall is the actionable one, so
  // it wins the way the plateau badge already does.
  const showPacePill = !beginner &&
    !repTotalMode &&
    !plateau &&
    !progressionStall &&
    !!progressionInsight &&
    (progressionInsight.pace === 'ahead' ||
      progressionInsight.pace === 'on_track' ||
      progressionInsight.pace === 'behind');
  const hasHeaderPills =
    (!repTotalMode && !!plateau) ||
    showPacePill ||
    !!block.supersetGroupId ||
    (!beginner && !!progressionStall) ||
    !!loadIncreaseFlag;

  // Enhanced mode: surface (never alter) a binding joint-stress cap. The RIR
  // floor is computed from the exercise alone; when it raises the effective
  // target above the block's prescription, the cap is actively constraining
  // intensity below what the enhanced landmarks would otherwise allow.
  const connectiveTissueCapBinds =
    enhancedAthleteMode && getRIRFloor(exercise) > block.targetRir;

  return (
    <Card
      variant={isActive ? 'elevated' : 'default'}
      padding="none"
      className="relative overflow-hidden transition-all"
    >
      {/* Header — single title row: grip · name · (i) · ⋮ · chevron. The old
          grade/caution pills line and muscle/last-session meta line moved into
          the exercise info view (the (i) / name tap target); position and set
          count render there too. Conditional status pills (plateau/pace/SS)
          keep their own line below only when one exists. */}
      <div className="p-4 sticky top-0 bg-card z-10">
        <div className="flex items-center gap-2">
          {/* Drag grip — long press to reorder. Visual icon is compact but the
              hit area stays ≥44×44 via min sizes, pulled back with negative
              margins so it doesn't inflate the title row. */}
          {onDragHandleStart && listIndex !== undefined && (
            <div
              data-drag-handle
              aria-label="Hold to reorder exercise"
              className="-my-2.5 -ml-3 flex min-h-[44px] min-w-[44px] flex-shrink-0 cursor-grab touch-none items-center justify-center text-ink-2 active:cursor-grabbing"
              onTouchStart={(e) => {
                e.stopPropagation();
                onDragHandleStart(listIndex, e.touches[0].clientY);
              }}
              onTouchEnd={(e) => {
                e.stopPropagation();
                onDragHandleEnd?.();
              }}
              onMouseDown={(e) => {
                e.stopPropagation();
                onDragHandleStart(listIndex, e.clientY);
              }}
              onMouseUp={(e) => {
                e.stopPropagation();
                onDragHandleEnd?.();
              }}
              onMouseLeave={() => onDragHandleCancel?.()}
            >
              <IconGripVertical size={16} stroke={2} />
            </div>
          )}
          {/* Name + (i): the name takes all freed width before truncating; the
              info icon hugs the end of the name text. Both open the exercise
              info view (grade and caution reason live there). Icon-only
              caution signal: amber tint when the exercise carries an active
              caution flag — no badge, no text line. */}
          <div className="flex min-w-0 flex-1 items-center">
            <button
              onClick={onExerciseNameClick}
              // Large text: wrap the name rather than cut it to "Barbell Be…".
              className="min-w-0 truncate large-text:whitespace-normal large-text:break-words text-left text-headline text-ink hover:text-action transition-colors"
            >
              {exercise.name}
            </button>
            {onExerciseNameClick && (
              <button
                onClick={onExerciseNameClick}
                aria-label={`Exercise info for ${exercise.name}`}
                data-testid="exercise-info-trigger"
                className={`-my-2.5 flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center transition-colors ${
                  isCautionedExercise
                    ? 'text-status-warn hover:text-status-warn'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <IconInfoCircle size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="ml-auto flex items-center gap-0.5 flex-shrink-0">
            {/* Row overflow (⋮) menu — page-built items (info, superset
                link/unlink, swap, plates, watch form, remove). Only while
                expanded: the collapsed row renders the block's single
                row-menu-trigger. */}
            {!isCollapsed && getMenuItems && listIndex !== undefined && (
              <div className="-my-2.5" onClick={(e) => e.stopPropagation()}>
                {/* getItems (not items): this card is memoized and can skip
                    renders while a NEIGHBOR's superset state changes, which
                    the page-built menu depends on ("Link with {next}"). Lazy
                    build on open always reads the freshest page state. */}
                <RowOverflowMenu
                  testId="row-menu-trigger"
                  dataBlockId={block.id}
                  ariaLabel={`Actions for ${exercise.name}`}
                  getItems={() => getMenuItems(listIndex)}
                />
              </div>
            )}
            {/* Collapse chevron (points up; the collapsed row shows the down twin) */}
            {onToggleCollapse && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCollapse(block.id);
                }}
                className="-my-2.5 -mr-2 flex min-h-[44px] min-w-[40px] items-center justify-center text-ink-2 hover:text-ink transition-colors"
                aria-label="Collapse exercise"
              >
                <IconChevronDown size={20} className="rotate-180" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Status pills line — plateau / pace / superset only. The static
            grade + caution badges moved into the exercise info view; this line
            renders only when an actionable/status pill exists. */}
        {hasHeaderPills && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {/* Plateau badge (services/plateauDetector) — opens the suggestions sheet */}
            {!repTotalMode && plateau && (
              <button
                onClick={() => setShowPlateauSheet(true)}
                className="rounded-full px-2.5 py-1 text-caption font-medium leading-none flex-shrink-0 bg-status-warn/10 text-status-warn hover:bg-status-warn/20 transition-colors"
                aria-haspopup="dialog"
              >
                Plateau
              </button>
            )}
            {/* Progression pace pill (services/progressionInsights) — trend vs
                the expected rate for the user's experience level. The plateau
                badge takes precedence when both would show. */}
            {showPacePill && progressionInsight && (
              <span
                className={`rounded-full px-2.5 py-1 text-caption font-medium leading-none flex-shrink-0 ${
                  progressionInsight.pace === 'ahead'
                    ? 'bg-status-ok-tint text-status-ok'
                    : progressionInsight.pace === 'on_track'
                      ? 'bg-fill/60 text-ink'
                      : 'bg-orange-500/10 text-orange-400'
                }`}
                title={progressionTitle}
              >
                {/* Trend labels (Phase 4): this pill is a statement about the
                    multi-session e1RM TREND, never about today's prescription
                    — 'Ahead' read as an endorsement while the load moved down. */}
                {progressionInsight.pace === 'ahead'
                  ? '▲ Trend: ahead'
                  : progressionInsight.pace === 'on_track'
                    ? 'Trend: on pace'
                    : '▼ Trend: behind'}
              </span>
            )}
            {/* Progression stall (services/progressionHealth 5a): the load or
                the rep-total target has been effectively parked. Surfaced as
                its own claim — never disguised as a constraint rationale. */}
            {progressionStall && !beginner && (
              <span
                className="rounded-full px-2.5 py-1 text-caption font-medium leading-none flex-shrink-0 bg-status-warn/10 text-status-warn"
                data-testid="progression-stall-pill"
                title={
                  progressionStall.kind === 'target_stall'
                    ? `Rep-total target has only crept +1–2/session for ${progressionStall.sessions} sessions at ${displayWeight(progressionStall.loadKg, true)} ${weightLabel} — met every time, going nowhere. Consider a load increase or an exercise/range change.`
                    : `Load unchanged for ${progressionStall.sessions} consecutive sessions (${displayWeight(progressionStall.loadKg, true)} ${weightLabel}). Progression may be jammed — review the load, range, or exercise.`
                }
              >
                {progressionStall.kind === 'target_stall'
                  ? `Stalled: target creeping ${progressionStall.sessions} sessions`
                  : `Stalled: ${progressionStall.sessions} sessions at same load`}
              </span>
            )}
            {/* Load-appropriateness (services/progressionHealth 5b): reps past
                the range ceiling at RIR ≥ 2, multiple sessions running — an
                explicit load-increase recommendation, in words. */}
            {loadIncreaseFlag && (
              <span
                className="rounded-full px-2.5 py-1 text-caption font-medium leading-none flex-shrink-0 bg-status-ok-tint text-status-ok"
                data-testid="load-increase-pill"
                title={beginner
                  ? `Your reps have gone past the top of the ${loadIncreaseFlag.repMax}-rep range in ${loadIncreaseFlag.sessions} sessions in a row with reps to spare. The weight is too light for this range — add some.`
                  : `Reps have exceeded the ${loadIncreaseFlag.repMax}-rep range ceiling with ≥2 RIR in ${loadIncreaseFlag.sessions} consecutive sessions (up to ${loadIncreaseFlag.worstReps} reps). The load is too light for this range — increase it.`}
              >
                ▲ Increase load
              </span>
            )}
            {block.supersetGroupId && (
              <span className="rounded-full px-2.5 py-1 text-caption font-medium leading-none flex-shrink-0 bg-action-tint text-action">
                SS{block.supersetOrder}
              </span>
            )}
          </div>
        )}

        {/* Meta line — muscle + last-session summary; doubles as the history
            expandable trigger when history exists */}
        <button
          onClick={() => exerciseHistory && setShowHistory(!showHistory)}
          disabled={!exerciseHistory}
          className="mt-1 flex items-center justify-between w-full gap-2 text-left"
        >
          <p className="min-w-0 text-caption text-ink-2 truncate">
            <span>{formatMuscleName(exercise.primaryMuscle)}</span>
            {isBodyweightExercise && ' · bodyweight'}
            {lastSessionMeta && <> · {lastSessionMeta}</>}
          </p>
          {exerciseHistory && (
            <IconChevronDown
              size={14}
              className={`flex-shrink-0 text-ink-2 transition-transform ${showHistory ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          )}
        </button>

        {/* Why this lift, for the user's injury areas (set by the suggested
            workout sheet on the block's suggestion_reason): "For your
            shoulder: picked instead of Overhead Press". */}
        {injuryNote && (
          <p className="mt-1 text-caption text-ink-2" data-testid="exercise-injury-note">
            {injuryNote}
          </p>
        )}

        {/* Session tonnage — logged volume so far, plus the projection if all
            remaining programmed sets are finished at their suggested/typed
            numbers. Shown once a set is logged: before that a "planned total"
            tonnage is one more number above the first set that a lifter
            can't act on. */}
        {!beginner && sessionVolume && sessionVolume.projected > 0 && completedSets.length > 0 && (
          <p className="mt-1 text-caption text-ink-2" data-testid="session-volume-line">
            {/* "Volume" is tonnage here — say so in plain words (weight ×
                reps, added up) the first time it shows; the term stays. */}
            Lifted so far{' '}
            <span className="text-ink">
              {sessionVolume.current.toLocaleString('en-US')} {weightLabel}
            </span>
            {pendingSetsCount > 0 && sessionVolume.projected > sessionVolume.current && (
              <>
                <span className="text-ink-3"> · </span>
                {sessionVolume.projected.toLocaleString('en-US')} {weightLabel} if you finish
              </>
            )}
            <span className="text-ink-3"> (volume: weight × reps, all sets)</span>
          </p>
        )}

        {/* Enhanced mode: the joint-stress RIR floor is constraining this
            exercise below what the raised landmarks would allow */}
        {connectiveTissueCapBinds && (
          <p className="mt-1.5 text-caption text-status-warn/90">
            {CONNECTIVE_TISSUE_CAP_NOTE}
          </p>
        )}

        {/* No bodyweight on record: BW ± load can't be resolved into an
            effective load, so the mode control stays hidden. Instead of only
            pointing at the Body tab, take the weigh-in right here — the parent
            persists it and the mode control appears in place. */}
        {isBodyweightExercise && !isPureBodyweight && !userBodyweightKg && isActive && (
          <div className="mt-2" data-testid="bw-mode-needs-weigh-in">
            <p className="text-caption text-ink-2">
              Log your bodyweight to unlock weighted and assisted sets.
            </p>
            {onBodyweightLogged ? (
              <form
                className="mt-1.5 flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleBodyweightEntrySubmit();
                }}
              >
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  value={bwEntryInput}
                  onChange={(e) => {
                    setBwEntryInput(e.target.value);
                    setBwEntryError(null);
                  }}
                  placeholder={weightLabel}
                  aria-label={`Bodyweight in ${weightLabel}`}
                  className="w-24 px-2 py-1.5 font-mono text-subhead bg-card rounded-lg text-ink placeholder:text-ink-3 focus:border-action focus:outline-none shadow-card"
                />
                <button
                  type="submit"
                  disabled={bwEntrySaving || !bwEntryInput.trim()}
                  className="px-3 py-1.5 text-subhead font-medium rounded-lg bg-fill text-ink hover:bg-fill disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {bwEntrySaving ? 'Saving…' : 'Log bodyweight'}
                </button>
              </form>
            ) : (
              <p className="mt-1 text-caption text-ink-2">
                Use the Body tab or the pre-workout check-in.
              </p>
            )}
            {bwEntryError && (
              <p className="mt-1 text-caption text-status-bad" role="alert">
                {bwEntryError}
              </p>
            )}
          </div>
        )}

        {/* Weight mode segmented control for bodyweight exercises */}
        {isBodyweightExercise && !isPureBodyweight && userBodyweightKg && (
          <div className="mt-2">
            <SegmentedControl
              options={[
                { value: 'bodyweight', label: 'Bodyweight', disabled: false },
                { value: 'weighted', label: 'Weighted', disabled: !canAddWeight },
                { value: 'assisted', label: 'Assisted', disabled: !canUseAssistance },
              ]}
              value={weightMode}
              onChange={(value) => {
                // The lifter's own choice outranks the last-session default.
                weightModeTouchedRef.current = true;
                setWeightMode(value as 'bodyweight' | 'weighted' | 'assisted');
              }}
            />
          </div>
        )}

        {/* Expanded history detail (behind the meta-line expandable) */}
        {exerciseHistory && showHistory && (
          <div className="mt-3 pt-3 border-t border-sep">
            <div className="space-y-3">
              {/* Estimated 1RM + session count. rep_total exercises show the
                  model instead — no e1RM is computed or displayed for them. */}
              {repTotalMode ? (
                <p className="text-caption text-ink-2">
                  Progression <span className="text-ink">rep total</span>
                  <span className="text-ink-3"> · </span>
                  {exerciseHistory.totalSessions} session{exerciseHistory.totalSessions === 1 ? '' : 's'}
                </p>
              ) : exerciseHistory.estimatedE1RM > 0 && (
                <p className="text-caption text-ink-2">
                  {beginner ? 'Estimated max' : 'Estimated 1RM'}{' '}
                  <span className="text-ink">
                    {displayWeight(exerciseHistory.estimatedE1RM)} {weightLabel}
                  </span>
                  <span className="text-ink-3"> · </span>
                  {exerciseHistory.totalSessions} session{exerciseHistory.totalSessions === 1 ? '' : 's'}
                </p>
              )}
              {/* Last workout */}
              {exerciseHistory.lastWorkoutSets.length > 0 && (
                <div className="p-3 bg-fill/50 rounded-lg">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-caption font-medium text-ink-2">
                      Last workout
                    </span>
                    <span className="text-caption text-ink-2" data-testid="last-workout-when">
                      {new Date(
                        // Same instant the time of day comes from, so the day
                        // and the clock can never disagree across a midnight
                        // boundary; falls back to the session's completion.
                        exerciseHistory.lastWorkoutStartedAt || exerciseHistory.lastWorkoutDate
                      ).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
                      {lastWorkoutTimeOfDay && (
                        <> · {lastWorkoutTimeOfDay}</>
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {exerciseHistory.lastWorkoutSets.map((set, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-1 bg-fill rounded text-caption text-ink"
                        title={
                          [
                            set.bw && set.bw.modification !== 'none'
                              ? `Effective load ${displayWeight(set.weightKg, true)} ${weightLabel}`
                              : null,
                            // Derived breakdown (no composition was stored):
                            // name the arithmetic so the "~" is explainable.
                            !set.bw && isBodyweightExercise && userBodyweightKg
                              ? `Effective load ${displayWeight(set.weightKg, true)} ${weightLabel}; composition not recorded — estimated against today's bodyweight (${displayWeight(userBodyweightKg, true)} ${weightLabel})`
                              : null,
                            // Per-set clock time: sets in one session can be
                            // 20 minutes apart, and that context belongs to the
                            // individual set, not just the session.
                            formatSessionTimeOfDay(set.loggedAt)
                              ? `Logged ${formatSessionTimeOfDay(set.loggedAt)}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || undefined
                        }
                      >
                        {historySetWeightLabel(set)} × {set.reps}{isDurationBased ? 's' : ''}
                        {set.rpe && <span className="text-ink-2"> @{set.rpe}</span>}
                      </span>
                    ))}
                  </div>
                  {lastSessionVolume != null && (
                    <p className="mt-2 text-caption text-ink-2">
                      Total volume{' '}
                      <span className="text-ink">
                        {lastSessionVolume.toLocaleString('en-US')} {weightLabel}
                      </span>
                    </p>
                  )}
                  {/* Sleep the night before that session — the other half of
                      the context behind those numbers. Silent for users who
                      don't log sleep (see sleepLoggingActive). */}
                  {lastWorkoutSleep ? (
                    <p className="mt-1 text-caption text-ink-2" data-testid="last-workout-sleep">
                      Slept{' '}
                      <span className="text-ink">
                        {formatSleepHours(lastWorkoutSleep.hours)}
                      </span>
                      <span className="text-ink-2">
                        {' '}· {SLEEP_QUALITY_LABELS[lastWorkoutSleep.quality].toLowerCase()} quality
                      </span>
                    </p>
                  ) : sleepLoggingActive ? (
                    <p className="mt-1 text-caption text-ink-2" data-testid="last-workout-sleep">
                      Sleep not logged that night
                    </p>
                  ) : null}
                </div>
              )}
              {/* ~12-week per-session trend (cached-first fetch inside; the
                  component renders nothing until it has two points to join).
                  Gated on >= 2 known sessions so a cold-start exercise doesn't
                  fire a doomed history query on every expand. */}
              {exerciseHistory.totalSessions >= 2 && (
                <ExerciseHistorySparkline
                  exerciseId={exercise.id}
                  metric={isDurationBased ? 'duration' : repTotalMode ? 'volume' : 'e1rm'}
                  unit={unit}
                  scope={exerciseHistory.progressionScope}
                  currentLocationId={currentLocationId}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Warmup decision — the null decision renders its reason instead of
          empty space (no-silent-failures rule) */}
      {isActive && warmupDecision && warmupDecision.sets.length === 0 && (
        <div
          className="border-b border-sep px-3 py-2 flex items-start gap-2"
          data-testid="warmup-decision-none"
        >
          <span className="text-status-ok text-caption mt-0.5">✓</span>
          <span className="text-caption text-ink-2">{warmupDecision.reason}</span>
        </div>
      )}

      {/* Warmup sets - keep in separate table for now (legacy) */}
      {isActive && warmupRows.rows.length > 0 && warmupWorkingWeightKg > 0 && (
        <div className="border-b border-sep">
          {/* Collapsible header. A div with role="button" (not a real <button>)
              because the info tooltip nested inside renders its own button —
              nested buttons are invalid HTML. */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setIsWarmupExpanded(!isWarmupExpanded)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsWarmupExpanded((prev) => !prev);
              }
            }}
            aria-expanded={isWarmupExpanded}
            className="w-full flex items-center justify-between p-3 hover:bg-fill/50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-caption font-medium ${
                  completedWarmups.size === warmupRows.rows.length
                    ? 'bg-status-ok/20 text-status-ok'
                    : 'bg-status-warn-tint text-status-warn'
                }`}
              >
                {completedWarmups.size === warmupRows.rows.length ? '✓' : completedWarmups.size}
              </div>
              <span className="text-subhead font-medium text-ink">
                {warmupDecision?.kind === 'targeted_ramp'
                  ? 'Ramp set'
                  : warmupDecision?.kind === 'partial_protocol'
                    ? beginner
                      ? 'Warm-up sets (shortened)'
                      : 'Warmup (shortened)'
                    : beginner
                      ? 'Warm-up sets'
                      : 'Warmup protocol'}
              </span>
              <span className="text-caption text-ink-2">
                ({completedWarmups.size}/{warmupRows.rows.length})
              </span>
              {/* Why-warmup rationale — stop propagation so opening the
                  tooltip doesn't also collapse/expand the section */}
              <span
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <InfoTooltip term="WARMUP_PROTOCOL" position="bottom" inline={false} />
              </span>
            </div>
            <svg
              className={`w-4 h-4 text-ink-2 transition-transform ${
                isWarmupExpanded ? 'rotate-180' : ''
              }`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </div>
          {/* Beginner mode: say what warm-up sets are without a tap — the ⓘ
              alone left "warm-up protocol" as jargon (UX panel round 22). */}
          {beginner && !isWarmupExpanded && (
            <p className="-mt-1 px-3 pb-3 text-caption text-ink-2" data-testid="warmup-explainer">
              {BEGINNER_WARMUP_EXPLAINER}
            </p>
          )}

          {/* Warmup table - only show when expanded */}
          {isWarmupExpanded && (
            <div className="overflow-hidden">
              {/* The decision itself, stated — why these sets (or this one
                  ramp set) exist */}
              {warmupDecision && (
                <p
                  className="px-3 pb-2 text-caption text-ink-2"
                  data-testid="warmup-decision-reason"
                >
                  {warmupDecision.reason}
                </p>
              )}
              <table className="w-full text-subhead">
                <thead className="bg-fill/50">
                  <tr>
                    <th className="px-1.5 py-2 text-left text-ink-2 font-medium">Set</th>
                    <th className="px-1 py-2 text-center text-ink-2 font-medium">Weight</th>
                    <th className="px-1 py-2 text-center text-ink-2 font-medium">{isDurationBased ? 'Sec' : 'Reps'}</th>
                    <th className="px-1 py-2 text-center text-ink-2 font-medium">Form</th>
                    <th className="px-1 py-2 text-center text-ink-2 font-medium">Purpose</th>
                    <th className="px-1 py-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sep">
                {warmupRows.rows.map((row) => {
                  const warmup = row.warmup;
                  const hasCustomWeight = customWarmupWeights.has(warmup.setNumber);
                  const displayWarmupWeight = row.label;
                  const isWarmupCompleted = completedWarmups.has(warmup.setNumber);
                  const isEditingThis = editingWarmupId === warmup.setNumber;

                  return (
                    <tr
                      key={`warmup-${warmup.setNumber}`}
                      className={`${isWarmupCompleted ? 'bg-status-warn-tint' : 'bg-status-warn-tint'}`}
                    >
                      <td className="px-1.5 py-2 text-status-warn font-medium text-caption">
                        W{warmup.setNumber}
                      </td>
                      <td className="px-1 py-2 text-center">
                        <div className="inline-flex items-center justify-center gap-0.5">
                        {isEditingThis ? (
                          <input
                            type="number"
                            inputMode="decimal"
                            value={warmupWeightInput}
                            onChange={(e) => setWarmupWeightInput(e.target.value)}
                            onBlur={() => {
                              const newWeight = parseFloat(warmupWeightInput);
                              if (!isNaN(newWeight) && newWeight >= 0) {
                                const weightInKg = inputWeightToKg(newWeight, unit);
                                setCustomWarmupWeights(prev => new Map(prev).set(warmup.setNumber, weightInKg));
                              }
                              setEditingWarmupId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const newWeight = parseFloat(warmupWeightInput);
                                if (!isNaN(newWeight) && newWeight >= 0) {
                                  const weightInKg = inputWeightToKg(newWeight, unit);
                                  setCustomWarmupWeights(prev => new Map(prev).set(warmup.setNumber, weightInKg));
                                }
                                setEditingWarmupId(null);
                              } else if (e.key === 'Escape') {
                                setEditingWarmupId(null);
                              }
                            }}
                            autoFocus
                            className="w-16 px-1 py-0.5 text-center font-mono text-subhead bg-card border border-status-warn rounded text-ink"
                          />
                        ) : row.editable ? (
                          <button
                            onClick={() => {
                              setEditingWarmupId(warmup.setNumber);
                              setWarmupWeightInput(row.editSeed);
                            }}
                            title={
                              row.isBw
                                ? `${displayWeight(row.effectiveKg, true)} ${weightLabel} total — tap to change the ${
                                    warmupLoadMode === 'assisted' ? 'assistance' : 'added weight'
                                  }`
                                : undefined
                            }
                            className="font-mono text-ink hover:text-status-warn transition-colors"
                          >
                            {displayWarmupWeight}
                            {hasCustomWeight && <span className="text-status-warn text-caption ml-1">*</span>}
                          </button>
                        ) : (
                          <span
                            className="font-mono text-ink"
                            title={`${displayWeight(row.effectiveKg, true)} ${weightLabel} total`}
                          >
                            {displayWarmupWeight}
                          </span>
                        )}
                        {/* Plate calculator for this ramp step (same modal the
                            working-set logger opens, pre-filled with the row's
                            load). External-load rows with actual weight only —
                            an empty bar or a bodyweight step has no plates. */}
                        {onPlateCalculatorOpen &&
                          !isBodyweightExercise &&
                          !isEditingThis &&
                          row.effectiveKg > 0 && (
                            <button
                              type="button"
                              onClick={() => onPlateCalculatorOpen(row.effectiveKg)}
                              aria-label={`Open plate calculator for warmup set ${warmup.setNumber}`}
                              className="min-h-[44px] min-w-[40px] -my-2.5 px-1 inline-flex items-center justify-center text-ink-2 hover:text-action transition-colors"
                            >
                              <IconBarbell size={13} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-1 py-2 text-center font-mono text-ink">
                        {warmup.targetReps}
                      </td>
                      <td className="px-1 py-2 text-center text-ink-2 text-caption">—</td>
                      <td className="px-1 py-2 text-center">
                        <span className="text-caption text-status-warn/70">{warmup.purpose}</span>
                        {warmup.reason && (
                          <div className="text-caption text-status-warn/50 leading-tight">
                            {warmup.reason}
                          </div>
                        )}
                      </td>
                      <td className="px-1 py-2">
                        <button
                          onClick={() => {
                            const wasCompleted = completedWarmups.has(warmup.setNumber);
                            toggleWarmupCompletion(warmupStoreKey, warmup.setNumber);
                            if (!wasCompleted && onWarmupComplete) {
                              const restTime = warmup.restSeconds || 45;
                              onWarmupComplete(restTime);
                            }
                          }}
                          aria-label={
                            isWarmupCompleted
                              ? `Mark warmup set ${warmup.setNumber} incomplete`
                              : `Complete warmup set ${warmup.setNumber}`
                          }
                          className="p-1.5 rounded-lg transition-colors hover:bg-fill/50"
                        >
                          <span
                            className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${
                              isWarmupCompleted
                                ? 'bg-status-warn border-status-warn'
                                : 'border-ink-3'
                            }`}
                          >
                            {isWarmupCompleted && (
                              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {warmupRows.anyFloored && (
                  <tr className="bg-fill/30">
                    <td colSpan={6} className="px-3 py-1.5">
                      <p
                        className="text-caption text-ink-2 leading-snug"
                        data-testid="warmup-bodyweight-floor-note"
                      >
                        Your bodyweight is the lightest this movement goes
                        {warmupRows.collapsed > 0
                          ? `, so ${warmupRows.collapsed + 1} lighter ramp steps collapse into one bodyweight set`
                          : ''}
                        {warmupLoadMode === 'weighted'
                          ? ' — ramp with reps and tempo, then add the belt for your working sets.'
                          : ' — ramp with reps and tempo.'}
                      </p>
                    </td>
                  </tr>
                )}
                {completedWarmups.size < warmupRows.rows.length && (
                  <tr className="bg-fill/30">
                    <td colSpan={6} className="px-3 py-1.5 text-center">
                      <button
                        onClick={() => completeAllWarmupsInStore(warmupStoreKey, warmupRows.rows.map(r => r.warmup.setNumber))}
                        className="text-caption text-ink-2 hover:text-ink-2 transition-colors"
                      >
                        Skip warmup (already warm)
                      </button>
                    </td>
                  </tr>
                )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Set list — compact completed lines, one-tap active logger, muted pending targets (mockup 2.1) */}
      <div className="px-3 py-3 space-y-1.5">
        {/* Exercise-level pain pattern notice (≥3 flags in 6 weeks) — one-time,
            dismissible, non-blocking. Links to the swap picker's Similar tab. */}
        {painNotice && (
          <div
            className="flex items-start gap-2 rounded-lg bg-status-warn/10 border border-status-warn/30 px-2.5 py-2 text-caption text-status-warn"
            data-testid="pain-pattern-notice"
          >
            <span className="flex-1">
              You&apos;ve flagged {getJointDisplayName(painNotice.joint)} pain on this {painNotice.count}× recently — consider a variation.{' '}
              <button
                type="button"
                onClick={() => {
                  setSwapTab('similar');
                  setShowSwapModal(true);
                }}
                className="underline font-medium"
              >
                See similar
              </button>
            </span>
            <button
              type="button"
              onClick={onPainNoticeDismiss}
              aria-label="Dismiss pain notice"
              className="text-status-warn/70 hover:text-status-warn flex-shrink-0 px-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* Pre-set stabilizer-fatigue warning — non-blocking, dismissible per
            session; logging a set with it up records 'proceeded'. */}
        {stabilizerWarning && onStabilizerWarningDismiss && (
          <StabilizerWarningBanner
            warning={stabilizerWarning}
            unit={unit}
            onDismiss={() => onStabilizerWarningDismiss(stabilizerWarning.muscle)}
          />
        )}

        {/* Start-of-session soreness ask — one tap, collapses to a ✓ line.
            Ignoring it and logging a set dismisses it for the session. */}
        {sorenessPrompt && onSorenessAnswer && (
          <SorenessChipRow
            muscleLabel={sorenessPrompt.displayName}
            answered={sorenessPrompt.answered}
            onAnswer={(rating) => onSorenessAnswer(sorenessPrompt.muscle, rating)}
          />
        )}

        {/* Muscle readiness status — shows all involved muscles (primary + secondaries)
            that have recent training and aren't fully recovered. */}
        {muscleReadiness && muscleReadiness.length > 0 && (
          <div className="px-3 py-1.5 text-caption text-ink-2 border-l-2 border-sep bg-card/50" data-testid="muscle-readiness-line">
            <span className="font-medium">Recovery:</span>{' '}
            {muscleReadiness.map((mr, i) => (
              <span key={mr.muscle}>
                {i > 0 && ' · '}
                {mr.displayName}: <span className={mr.status === 'fatigued' ? 'text-status-warn' : 'text-ink-2'}>{mr.status}</span>
              </span>
            ))}
          </div>
        )}

        {/* Completed working sets */}
        {completedSets.map((set, setIndex) => {
          const isDropsetSet = set.setType === 'dropset';
          const isLastCompletedSet = setIndex === completedSets.length - 1;

          // Editing: bodyweight sets get the dedicated edit row
          if (editingSetId === set.id && set.bodyweightData && userBodyweightKg) {
            return (
              <BodyweightSetEditRow
                key={set.id}
                set={set}
                userBodyweightKg={userBodyweightKg}
                canAddWeight={canAddWeight}
                canUseAssistance={canUseAssistance}
                isPureBodyweight={isPureBodyweight}
                unit={unit}
                onSave={(data) => {
                  if (onSetEdit) {
                    onSetEdit(set.id, {
                      weightKg: data.weightKg,
                      reps: data.reps,
                      rpe: data.rpe,
                      bodyweightData: data.bodyweightData,
                    });
                  }
                  cancelEditing();
                }}
                onCancel={cancelEditing}
              />
            );
          }

          // Editing: standard sets get inline weight/reps inputs + RIR chips
          if (editingSetId === set.id) {
            return (
              <div key={set.id} className="rounded-lg bg-action/10 px-2 py-1.5 space-y-2">
                {/* Row 1: Set number + input fields (weight/reps) */}
                <div className="flex items-center gap-2">
                  <span className="w-6 flex-shrink-0 text-caption font-medium text-ink text-center">
                    {set.setNumber}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={editWeight}
                    onChange={(e) => setEditWeight(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={handleEditKeyDown}
                    step="0.5"
                    aria-label="Edit weight"
                    className="flex-1 min-w-0 px-1 py-1.5 bg-card rounded text-center font-mono text-ink text-subhead shadow-card"
                    autoFocus
                  />
                  <span className="text-caption text-ink-2">×</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={editReps}
                    onChange={(e) => setEditReps(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={handleEditKeyDown}
                    aria-label="Edit reps"
                    className="w-16 px-1 py-1.5 bg-card rounded text-center font-mono text-ink text-subhead shadow-card"
                  />
                </div>

                {/* Row 2: Action buttons (save/cancel/delete) */}
                <div className="flex items-center justify-end gap-1">
                  <button
                    onClick={saveEdit}
                    aria-label="Save set edit"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center text-status-ok hover:bg-status-ok/20 rounded-lg"
                  >
                    <IconCheck size={16} />
                  </button>
                  <button
                    onClick={cancelEditing}
                    aria-label="Cancel set edit"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center text-ink-2 hover:bg-fill rounded-lg"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                  {onSetDelete && (
                    <button
                      onClick={() => {
                        cancelEditing();
                        onSetDelete(set.id);
                      }}
                      aria-label="Delete set"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center text-status-bad hover:bg-status-bad/10 rounded-lg"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  )}
                </div>

                {/* Row 3: RIR chips */}
                <div className="flex items-center gap-1.5">
                  <span className="text-caption font-medium text-ink-2">{beginner ? 'Left' : 'RIR'}</span>
                  {EDIT_RIR_OPTIONS.map((option) => {
                    const isSelected = editRir === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setEditRir(option.value)}
                        aria-label={`Set RIR to ${option.label}`}
                        aria-pressed={isSelected}
                        className={`min-h-[44px] px-2.5 py-2 rounded-full border text-caption font-medium transition-colors ${
                          isSelected
                            ? 'bg-action border-action text-on-action'
                            : 'bg-card border-sep text-ink hover:bg-fill'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          }

          // Completed line: "✓ Set 1 · 62.5 lbs × 9    2 RIR · stimulative"
          const completedWeight = set.bodyweightData
            ? displayWeight(set.bodyweightData.effectiveLoadKg, true)
            : displayWeight(set.weightKg, true);
          const rirValue = set.feedback?.repsInTank ?? rpeToRir(set.rpe);
          // Display bucket mirrors the effective-volume credit tiers (0 RIR =
          // "maxed", full credit) rather than the stored quality verdict.
          const qualityDisplay = displaySetQuality({
            quality: set.quality,
            rir: set.feedback?.repsInTank,
            rpe: set.rpe,
          });

          // Motion: how much the set slowed vs what its target RIR asks
          // (velocityTargetFit). Normal working sets only — drop / myo /
          // rest-pause sets are meant to go past the target.
          const motionZone = motionSets?.[set.id]?.zone ?? null;
          const motionFit =
            motionZone && (!set.setType || set.setType === 'normal')
              ? velocityTargetFit(motionZone, effectiveTargetRir)
              : null;

          const isDeleteRevealed =
            confirmDeleteSetId === set.id ||
            (swipeState.setId === set.id && swipeState.isSwiping);

          return (
            <React.Fragment key={set.id}>
              <div className="relative overflow-hidden rounded-lg">
                {motionFit && motionFit !== 'easier' && !isDeleteRevealed && (
                  <span
                    aria-hidden="true"
                    data-testid={`set-motion-fit-bar-${set.setNumber}`}
                    className={`absolute left-0 inset-y-1.5 w-0.5 rounded-full ${MOTION_FIT_BAR[motionFit]}`}
                  />
                )}
                {isDeleteRevealed && onSetDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteSetId(null);
                      onSetDelete(set.id);
                    }}
                    aria-label={`Confirm delete set ${set.setNumber}`}
                    data-testid={`confirm-delete-set-${set.setNumber}`}
                    className="absolute inset-y-0 right-0 flex w-[88px] items-center justify-center rounded-r-lg bg-status-bad text-subhead font-semibold text-white"
                  >
                    Delete
                  </button>
                )}
              <div
                className={`flex items-center gap-2 px-1 py-2 ${
                  isDeleteRevealed
                    ? 'bg-card'
                    : isDropsetSet
                    ? 'bg-action/5 rounded-lg'
                    : ''
                } ${onSetEdit ? 'cursor-pointer hover:bg-fill/30 rounded-lg' : ''}`}
                onClick={() => {
                  // Ignore the synthetic click some browsers fire after a swipe
                  if (justSwipedRef.current) {
                    justSwipedRef.current = false;
                    return;
                  }
                  // Tapping the slid-open row dismisses the Delete button
                  if (confirmDeleteSetId === set.id) {
                    setConfirmDeleteSetId(null);
                    return;
                  }
                  if (onSetEdit) startEditing(set);
                }}
                onTouchStart={(e) => handleTouchStart(set.id, e)}
                onTouchMove={handleTouchMove}
                onTouchEnd={() => handleTouchEnd(set.id, true)}
                style={getSwipeTransform(set.id)}
              >
                {/* Write-status glyph (P0-2): saved check / saving spinner / queued pause icon */}
                {setSyncStatus?.[set.id] === 'saving' ? (
                  <span
                    className="w-3.5 h-3.5 flex-shrink-0 rounded-full border-2 border-sep border-t-ink-2 animate-spin"
                    role="status"
                    aria-label="Saving set"
                  />
                ) : setSyncStatus?.[set.id] === 'queued' ? (
                  <IconCloudPause
                    size={16}
                    className="text-status-warn flex-shrink-0"
                    role="status"
                    aria-label="Queued — will sync when online"
                  />
                ) : setSyncStatus?.[set.id] === 'failed' ? (
                  <IconAlertTriangle
                    size={16}
                    className="text-status-bad flex-shrink-0"
                    role="status"
                    aria-label="Not saved to your account — kept on this phone"
                  />
                ) : (
                  <IconCheck size={16} className="text-status-ok flex-shrink-0" aria-hidden="true" />
                )}
                {isDropsetSet && (
                  <span className="text-caption text-action flex-shrink-0">drop</span>
                )}
                <span className="text-body font-semibold text-ink truncate tabular-nums">
                  Set {set.setNumber} · {set.bodyweightData?.modification === 'none' ? 'BW ' : ''}
                  {completedWeight} {weightLabel} × {set.reps}
                  {isDurationBased ? 's' : ''}
                </span>
                {previousSets[setIndex] && !isDropsetSet && (
                  <span
                    className="flex-shrink-0 text-subhead text-ink-2 tabular-nums"
                    data-testid={`set-last-time-${set.setNumber}`}
                  >
                    {/* Modality-aware: a timed exercise's last set is seconds, not reps. */}
                    last {displayWeight(previousSets[setIndex].weightKg, true)} ×{' '}
                    {getSetReps(previousSets[setIndex], exercise) ??
                      `${getSetDuration(previousSets[setIndex], exercise)}s`}
                  </span>
                )}
                <span className="ml-auto flex-shrink-0 text-caption text-ink-2">
                  {setSyncStatus?.[set.id] === 'queued' && (
                    <span className="text-status-warn mr-1.5">queued</span>
                  )}
                  {setSyncStatus?.[set.id] === 'failed' && (
                    <span className="text-status-bad mr-1.5">not synced</span>
                  )}
                  <span title={`${rirValue} reps in reserve`}>{rirValue} left</span>
                  {/* "stimulative" is the expected case — only say otherwise. */}
                  {qualityDisplay !== 'stimulative' && (
                    <>
                      {' · '}
                      <span
                        className={qualityTextClass(qualityDisplay)}
                        title={SET_QUALITY_DISPLAY_META[qualityDisplay].description}
                      >
                        {SET_QUALITY_DISPLAY_META[qualityDisplay].label}
                      </span>
                    </>
                  )}
                </span>
                {motionSets?.[set.id] && renderMotionSheet && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMotionSheetSetId(set.id);
                    }}
                    aria-label={`Coach feedback for set ${set.setNumber}${
                      motionSets[set.id].tone === 'low'
                        ? ' (capture unclear)'
                        : motionFit
                          ? ` (${MOTION_FIT_LABEL[motionFit]})`
                          : ''
                    }`}
                    data-testid={`set-motion-icon-${set.setNumber}`}
                    data-tone={motionSets[set.id].tone}
                    data-fit={motionFit ?? undefined}
                    // 44px tap target that overlaps the row's padding instead
                    // of stretching the row: a capture adds no height.
                    // Amber means "slowed more than the target", so an unclear
                    // capture is muted rather than amber.
                    className={`flex-shrink-0 min-w-[36px] min-h-[44px] -my-3 flex items-center justify-center rounded-lg ${
                      motionFit
                        ? MOTION_FIT_TEXT[motionFit]
                        : motionSets[set.id].tone === 'raw'
                          ? 'text-ink-3'
                          : 'text-ink-2'
                    }`}
                  >
                    <IconActivity size={15} />
                  </button>
                )}
                {onSetJointPain && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setJointPickerSetId((prev) => (prev === set.id ? null : set.id));
                    }}
                    aria-label={`Log joint pain on set ${set.setNumber}`}
                    data-testid={`set-joint-pain-${set.setNumber}`}
                    className={`flex-shrink-0 min-w-[44px] min-h-[44px] -my-1 flex items-center justify-center rounded-lg transition-colors ${
                      set.feedback?.discomfort
                        ? 'text-status-bad'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    <IconBone size={15} />
                  </button>
                )}
              </div>
              </div>

              {/* Inline joint pain picker for this completed set (two taps) */}
              {jointPickerSetId === set.id && onSetJointPain && (
                <JointPainPicker
                  onPick={(joint, severity) => {
                    onSetJointPain(set.id, { bodyPart: jointToBodyPart(joint), severity });
                    setJointPickerSetId(null);
                  }}
                  onCancel={() => setJointPickerSetId(null)}
                />
              )}

              {/* Motion: the top coach cue, only when it matters (severity ≥ 2). */}
              {motionSets?.[set.id]?.cue && renderMotionSheet && (
                <button
                  type="button"
                  onClick={() => setMotionSheetSetId(set.id)}
                  className="-mt-1.5 block w-full pl-7 pr-2 pb-1 text-left"
                  data-testid={`set-motion-cue-${set.setNumber}`}
                >
                  <span className="block max-w-[45ch] truncate text-caption leading-4 text-ink-2">
                    {motionSets[set.id].cue}
                  </span>
                </button>
              )}

              {/* Per-set extra under the history row */}
              {completedSetExtra?.(set)}

              {/* Add Dropset affordance after the final completed set */}
              {isActive && isLastCompletedSet && !dropsetMode && !isDropsetSet && !pendingDropset &&
               pendingSetsCount === 0 && (!block.dropsetsPerSet || block.dropsetsPerSet === 0) && (
                <button
                  onClick={() => startDropset(set)}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 text-subhead text-action hover:brightness-110 hover:bg-action/10 rounded-lg transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                  </svg>
                  Add Dropset (reduce weight, continue to failure)
                </button>
              )}
            </React.Fragment>
          );
        })}

        {motionSheetSetId &&
          renderMotionSheet?.({
            setId: motionSheetSetId,
            nextSetCall: motionSheetSetId === lastCompletedSet?.id ? latestCall?.call ?? null : null,
            onClose: () => setMotionSheetSetId(null),
          })}

        {/* Auto-triggered Dropset Prompt */}
        {isActive && pendingDropset && (
          <DropsetPrompt
            parentWeight={pendingDropset.parentWeight}
            dropNumber={pendingDropset.dropNumber}
            totalDrops={pendingDropset.totalDrops}
            dropPercentage={block.dropPercentage ?? 0.25}
            unit={unit}
            exerciseEquipment={exercise.equipmentRequired}
            onComplete={(data) => {
              logDropsetSet({
                weightKg: data.weightKg,
                reps: data.reps,
                rpe: data.rpe,
                parentSetId: pendingDropset.parentSetId,
              });
            }}
            onCancel={() => onDropsetCancel?.()}
          />
        )}

        {/* "Rested for m:ss" after a skipped rest. The live countdown lives in
            the floating rest card at the bottom of the screen (one timer, not
            two), so the in-card bar only keeps this record. */}
        {isActive && timerIsSkipped && timerRestedSeconds > 0 && !pendingDropset && (
          <InlineRestTimerBar
            seconds={timerSeconds}
            initialSeconds={timerInitialSeconds}
            isRunning={timerIsRunning}
            isFinished={timerIsFinished}
            isSkipped={timerIsSkipped}
            restedSeconds={timerRestedSeconds}
            onShowControls={onShowTimerControls}
            variant="div"
          />
        )}

        {/* Manual dropset entry */}
        {isActive && dropsetMode && !pendingDropset && (
          <div className="flex items-center gap-2 rounded-lg bg-action-tint px-2 py-1.5">
            <span className="text-caption font-medium text-action flex-shrink-0">Drop</span>
            <input
              type="number"
              inputMode="decimal"
              defaultValue={displayWeight(dropsetMode.parentWeight).toString()}
              id="dropset-weight-input"
              step="0.5"
              aria-label="Dropset weight"
              className="w-20 px-1 py-1.5 bg-card border border-action/50 rounded text-center font-mono text-ink text-subhead"
              autoFocus
            />
            <input
              type="number"
              inputMode="numeric"
              pattern="[0-9]*"
              defaultValue=""
              id="dropset-reps-input"
              placeholder="?"
              aria-label="Dropset reps"
              className="w-14 px-1 py-1.5 bg-card border border-action/50 rounded text-center font-mono text-ink text-subhead placeholder-ink-3"
            />
            <div className="ml-auto flex gap-1">
              <button
                onClick={() => {
                  const weightEl = document.getElementById('dropset-weight-input') as HTMLInputElement;
                  const repsEl = document.getElementById('dropset-reps-input') as HTMLInputElement;

                  const weight = parseFloat(weightEl?.value || '0');
                  const reps = parseInt(repsEl?.value || '0');
                  const rpe = 10; // dropsets are taken to/near failure

                  if (weight > 0 && reps > 0 && onSetComplete) {
                    const weightKg = inputWeightToKg(weight, unit);
                    const started = logDropsetSet({
                      weightKg,
                      reps,
                      rpe,
                      parentSetId: dropsetMode.parentSetId,
                    });
                    if (started) setDropsetMode(null);
                  }
                }}
                aria-label="Log dropset"
                className="p-2 rounded-lg bg-action hover:brightness-110 transition-colors text-on-action"
              >
                <IconCheck size={16} />
              </button>
              <button
                onClick={cancelDropset}
                aria-label="Cancel dropset"
                className="p-2 rounded-lg bg-fill hover:bg-sep transition-colors"
              >
                <svg className="w-4 h-4 text-ink-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        )}

        {/* Active set: suggestion banner + one-tap logger */}
        {isActive && !pendingDropset && !dropsetMode && pendingSetsCount > 0 && pendingInputs.length > 0 && (() => {
          const input = pendingInputs[0];
          const activeSetNumber = completedSets.length + 1;
          const activeIsAmrap = isAmrapSuggested && pendingSetsCount === 1;
          const loggerTargetRir = activeIsAmrap ? 0 : effectiveTargetRir;
          const usesBwLoad = isBodyweightExercise && weightMode !== 'bodyweight';

          const suggestion = buildSuggestionInfo(activeIsAmrap);
          const bannerWeight = isBodyweightExercise
            ? weightMode === 'bodyweight'
              ? 'BW'
              : `BW ${weightMode === 'weighted' ? '+' : '-'}${bwLoadInput || '0'} ${weightLabel}`
            : `${suggestion.weight || '—'} ${weightLabel}`;

          // Live effort check for the ENTERED weight × reps (the stepper
          // values, not the suggestion): predicted RIR on the SAME e1RM the
          // prescription came from, via the engine's own curve
          // (setRecommender.estimateRepsForWeight with targetRir 0 = rep-max
          // at that weight; predicted RIR = rep-max − entered reps). The
          // banner debounces and renders the amber warning state itself so
          // the 250ms flip re-renders only the banner.
          // Rep-max (0 RIR) at a load, on the SAME e1RM ladder the
          // prescription used. Shared by the effort check (entered load) and
          // the banner's rep range (suggested load), so the two can't disagree.
          const predictMaxReps = (loadKg: number) => {
            const lastCompleted = completedSets[completedSets.length - 1];
            let maxReps: number | null;
            let anchorE1RMKgUsed: number;
            let anchorSourcePhrase: string;
            let setsDone = 0;
            let fatigueSetsUsed = 0;
            const enteredKg = loadKg;
            if (lastCompleted) {
              // Within-session: same capacity anchor as recommendSet —
              // max(session-best e1RM, Epley of the last set at its logged
              // RIR), fatigue-adjusted for sets already done.
              const lastRir = resolveLastRir(lastCompleted, effectiveTargetRir);
              const lastRirLogged = isRirLogged(lastCompleted);
              setsDone = completedSets.length;
              maxReps = estimateRepsForWeight(enteredKg, {
                lastWeightKg: lastCompleted.weightKg,
                lastReps: lastCompleted.reps,
                lastRir,
                lastRirLogged,
                setsCompletedThisExercise: setsDone,
                sessionBestE1RMKg: sessionBestE1RM,
                targetRepRange: block.targetRepRange,
                targetRir: 0,
              });
              // Same anchor rule as estimateRepsForWeight (withinSessionAnchor),
              // so the reasoning sheet names the exact e1RM the prediction ran on.
              const lastSetE1RM =
                lastCompleted.weightKg * (1 + (lastCompleted.reps + Math.max(0, lastRir)) / 30);
              const anchor = withinSessionAnchor({
                sessionBestE1RMKg: sessionBestE1RM,
                lastSetE1RMKg: lastSetE1RM,
                lastRirLogged,
                setsCompleted: setsDone,
              });
              anchorE1RMKgUsed = anchor.e1rmKg;
              fatigueSetsUsed = anchor.fatigueSets;
              anchorSourcePhrase = lastRirLogged
                ? 'from your last set and how many reps you had left'
                : 'from your strongest set logged this session';
            } else {
              // Session start: the same prescription e1RM ladder the seed's
              // rep answer used (seedRepsForWeight) — last-session resolved
              // e1RM, else the cold-start estimate. No rung → no warning.
              const e1rm = lastSessionE1RM ?? coldStartE1RM;
              maxReps = e1rm
                ? estimateRepsForWeight(enteredKg, {
                    lastWeightKg: 0,
                    lastReps: 0,
                    lastRir: 0,
                    setsCompletedThisExercise: 0,
                    sessionBestE1RMKg: e1rm,
                    targetRepRange: block.targetRepRange,
                    targetRir: 0,
                  })
                : null;
              anchorE1RMKgUsed = e1rm ?? 0;
              anchorSourcePhrase =
                lastSessionE1RM !== undefined
                  ? 'from your last session of this exercise'
                  : coldStartSuggestion?.reason ?? 'an estimate from your training profile';
            }
            return { maxReps, anchorE1RMKgUsed, anchorSourcePhrase, setsDone: fatigueSetsUsed };
          };

          // Reps that land on the target reserve at a load, capped at the top
          // of the range. null when there's no curve to read.
          const repsForTargetAt = (loadKg: number): number | null => {
            const m = predictMaxReps(loadKg).maxReps;
            if (m == null) return null;
            return Math.min(block.targetRepRange[1], m - loggerTargetRir);
          };

          const effortCheck = (() => {
            if (isDurationBased) return null;
            // rep_total: no e1RM curve exists for this exercise — no
            // near-max predictions either.
            if (repTotalMode) return null;
            // Only the rough cold-start estimate to go on (nothing logged for
            // this lift today or last time): no forecast, so no near-max
            // warning about the app's own guess. The strip's source line
            // already says it's a starting guess to adjust after set 1.
            if (
              effortBasisIsColdStartOnly({
                hasLoggedSetToday: completedSets.length > 0,
                lastSessionE1RM,
              })
            ) {
              return null;
            }
            const enteredReps = parseInt(input.reps);
            if (isNaN(enteredReps) || enteredReps < 1) return null;

            const entered = parseEnteredLoad({
              weightStr: input.weight,
              bwLoadStr: bwLoadInput,
              isBodyweight: isBodyweightExercise,
              weightMode,
              userBodyweightKg,
              unit,
              unitLabel: weightLabel,
            });
            if (!entered || !(entered.kg > 0)) return null;

            const lastCompleted = completedSets[completedSets.length - 1];
            const { maxReps, anchorE1RMKgUsed, anchorSourcePhrase, setsDone } = predictMaxReps(entered.kg);
            if (maxReps == null) return null;

            // Confidence: an e1RM transferred from another lift (cold-start
            // estimate; proxy = no logged working set for THIS exercise)
            // softens the copy and names the source.
            const hasOwnHistory = !!lastCompleted || lastSessionE1RM !== undefined;
            const predictedRir = maxReps - enteredReps;

            // Plain-language reasoning for the logger's predicted-RIR (i)
            // sheet: each line states one input layer with its real numbers,
            // in the order the math applies them (anchor → fatigue → curve →
            // subtraction), matching the suggestion sheet's copy style.
            const reasoning: string[] = [
              `Capacity anchor: ~${displayWeight(anchorE1RMKgUsed, true)} ${weightLabel} estimated 1RM — ${anchorSourcePhrase}.`,
            ];
            if (setsDone > 0) {
              reasoning.push(
                `Within-session fatigue: after ${setsDone} logged set${setsDone === 1 ? '' : 's'}, usable capacity is de-rated ~${Math.round(FATIGUE_E1RM_PER_SET * 100)}% per set to ~${displayWeight(fatigueAdjustedE1RM(anchorE1RMKgUsed, setsDone), true)} ${weightLabel} (capped at −${Math.round((1 - FATIGUE_E1RM_FLOOR) * 100)}%).`
              );
            }
            reasoning.push(
              `Rep-max curve (Epley): at ${entered.label}, that capacity predicts about ${maxReps} rep${maxReps === 1 ? '' : 's'} to failure (0 RIR).`
            );
            reasoning.push(
              predictedRir >= 0
                ? `You've entered ${enteredReps} rep${enteredReps === 1 ? '' : 's'}: ${maxReps} − ${enteredReps} ≈ ${predictedRir} rep${predictedRir === 1 ? '' : 's'} in reserve.`
                : `You've entered ${enteredReps} rep${enteredReps === 1 ? '' : 's'} — ${Math.abs(predictedRir)} more than the predicted max, so this set is predicted to hit failure before the last rep.`
            );
            if (!hasOwnHistory) {
              reasoning.push(
                'Nothing logged for this exercise yet, so the anchor is transferred rather than measured — treat this as a rough guide until you log a set here.'
              );
            }

            // Well short of the target effort: say how far the target goes, so
            // "about 5 more in the tank" reads as advice, not a contradiction
            // of the banner's "@ 2 RIR".
            const repsForTarget = Math.min(block.targetRepRange[1], maxReps - loggerTargetRir);
            return {
              predictedRir,
              ...(predictedRir >= loggerTargetRir + 2 && repsForTarget > enteredReps
                ? { repsForTarget, targetRir: clampToChip(loggerTargetRir) }
                : {}),
              weightLabel: entered.label,
              reps: enteredReps,
              softened: !hasOwnHistory,
              sourceLabel: !hasOwnHistory
                ? coldStartSuggestion?.reason ?? 'estimate from your training profile'
                : undefined,
              reasoning,
            };
          })();

          // "160 lbs × 6 @ 2 RIR" when 6 reps leaves ~5 is a contradiction:
          // the engine's ask is the minimum (e.g. double progression resets to
          // the range floor after a load bump). Show it as a range up to the
          // reps that land on the target reserve — "× 6–8 @ 2 RIR".
          const bannerRepsLabel = (() => {
            const asked = parseInt(suggestion.repsLabel);
            if (!/^\d+$/.test(suggestion.repsLabel) || isDurationBased || repTotalMode || isBodyweightExercise || activeIsAmrap) {
              return suggestion.repsLabel;
            }
            const sugg = parseEnteredLoad({
              weightStr: suggestion.weight,
              bwLoadStr: bwLoadInput,
              isBodyweight: false,
              weightMode,
              userBodyweightKg,
              unit,
              unitLabel: weightLabel,
            });
            const upTo = sugg && sugg.kg > 0 ? repsForTargetAt(sugg.kg) : null;
            return upTo != null && upTo >= asked + 2 ? `${asked}–${upTo}` : suggestion.repsLabel;
          })();

          // Predict: the reps the strip shows as landing on the target
          // effort at the suggested load (bannerRepsLabel — the engine's
          // curve), said as an expectation. No forecast on a first-time
          // guess, a ramp, a timed / rep-total / bodyweight / AMRAP set, or
          // under a velocity hold (the numbers shown are the coach's).
          const shownWeight = parseFloat(suggestion.weight);
          const forecastable =
            !isDurationBased &&
            !repTotalMode &&
            !isBodyweightExercise &&
            suggestion.role === 'working' &&
            shownWeight > 0 &&
            !latestCall?.heldByVelocity;
          const expectedReps =
            forecastable &&
            !activeIsAmrap &&
            suggestion.showRir &&
            !effortBasisIsColdStartOnly({ hasLoggedSetToday: completedSets.length > 0, lastSessionE1RM })
              ? expectedRepsFromLabel(bannerRepsLabel)
              : null;
          activePredictionRef.current =
            expectedReps != null ? { repCount: expectedReps, weightKg: inputWeightToKg(shownWeight, unit) } : null;
          const expectText = expectedReps != null ? expectLine(expectedReps, bannerWeight) : null;

          // What happens next: the engine's own next-session answer if this
          // set reaches the top of the range at the target effort.
          const nextTimeText =
            forecastable && !isDeloadSession
              ? (() => {
                  const top = block.targetRepRange[1];
                  const rec = recommendSessionStart({
                    prevWeightKg: inputWeightToKg(shownWeight, unit),
                    prevReps: top,
                    prevRir: effectiveTargetRir,
                    targetRepRange: block.targetRepRange,
                    targetRir: effectiveTargetRir,
                    minIncrementKg: exercise.minWeightIncrementKg,
                    availableIncrementsKg: exercise.availableIncrementsKg ?? undefined,
                  });
                  return nextTimeLine({
                    weight: shownWeight,
                    topReps: top,
                    nextWeight: suggestionWeight(rec.weightKg),
                    unitLabel: weightLabel,
                  });
                })()
              : null;

          // What the strip says, computed once so the pinned "Log set" bar
          // repeats the SAME reason line and forecast (a lifter logging from
          // the bar never sees the card's strip).
          const stripVerdict =
            suggestion.sourceKind === 'set_change' && !latestMotion?.verdictShort && !latestCall?.heldByVelocity
              ? null
              : bannerVerdict;
          const stripSource = latestCall?.heldByVelocity
            ? 'Holding: bar speed says your last set was harder than logged'
            : suggestion.source;
          // Every prefill carries a reason on the bar too: when the strip's
          // source line was folded into the reason (or blanked as an unbacked
          // history claim), the engine's reason stands in.
          const stickyWhyRaw = stripSource || stripVerdict || (beginner ? null : suggestion.reason) || null;
          // Injury caution under the numbers (load-bearing lifts only).
          const injuryCaution =
            prefillInjuryArea && !isBodyweightExercise && !isDurationBased && suggestion.weight
              ? injuryLoadNote({ area: prefillInjuryArea, startsLight: suggestion.startsLight })
              : null;
          const stickyHint: StickyHint = {
            why: stickyWhyRaw ? (beginner ? plainWorkoutText(stickyWhyRaw) : stickyWhyRaw) : null,
            expect:
              expectedReps != null && !latestCall?.heldByVelocity
                ? { repCount: expectedReps, atWeight: suggestion.weight }
                : null,
          };

          return (
            <div className="space-y-2 pt-1">
              {firstSetGuideTourId && completedSets.length === 0 && (
                <FirstSetGuide
                  tourId={firstSetGuideTourId}
                  source={suggestion.source || null}
                  nextTime={nextTimeText}
                  topReps={block.targetRepRange[1]}
                />
              )}
              {/* Form guide: for a beginner, or any lift with no history
                  here — the panel's beginners found no form guidance. */}
              {/* With form cues in the exercise data, the link opens them
                  right here (UX panel round 21, Maya: "no guidance on form
                  for a beginner" — the guide was a tap into another sheet
                  she never opened); the full guide stays one more tap away.
                  Without cues it opens the guide as before. Never invented:
                  only the exercise's own cues and setup note show. */}
              {onHowToClick && (beginner || previousSets.length === 0) && (() => {
                const cues = (exercise.formCues ?? []).filter((c) => c && c.trim()).slice(0, 3);
                const setup = exercise.setupNote?.trim() || null;
                const hasInline = cues.length > 0;
                return (
                  <div className="-mb-1">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={hasInline ? () => setShowHowTo((v) => !v) : onHowToClick}
                        aria-expanded={hasInline ? showHowTo : undefined}
                        data-testid="exercise-how-to"
                        className="-my-2 inline-flex min-h-[44px] items-center gap-1 px-1 text-subhead font-semibold text-action active:opacity-70"
                      >
                        <IconBook size={15} aria-hidden="true" />
                        How to do it
                      </button>
                    </div>
                    {hasInline && showHowTo && (
                      <div
                        className="mt-2 rounded-lg bg-fill/60 px-3 py-2"
                        data-testid="exercise-how-to-cues"
                      >
                        {setup && <p className="text-subhead text-ink-2">{setup}</p>}
                        <ul className={`space-y-0.5 ${setup ? 'mt-1' : ''}`}>
                          {cues.map((cue) => (
                            <li key={cue} className="text-subhead text-ink">• {cue}</li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          onClick={onHowToClick}
                          className="mt-1 inline-flex min-h-[44px] items-center text-subhead font-medium text-action"
                          data-testid="exercise-how-to-full"
                        >
                          Full guide and video
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
              <SuggestionBanner
                weightLabel={
                  latestCall?.heldByVelocity
                    ? `${suggestionWeight(latestCall.weightKg)} ${weightLabel}`
                    : bannerWeight
                }
                repsLabel={
                  latestCall?.heldByVelocity
                    ? latestCall.repsLabel
                    : `${bannerRepsLabel || '—'}${isDurationBased ? 's' : ''}`
                }
                // A set-change source line already says how the last set
                // went ("… (harder than target) → back to 135 lbs"); the
                // logged-effort verdict would repeat it. A motion verdict is
                // different evidence and stays.
                verdict={stripVerdict}
                // Same value the logger presets its chip to (0–4), so the
                // strip's "@ N RIR" and the preset chip always agree.
                rir={clampToChip(loggerTargetRir)}
                showRir={suggestion.showRir}
                roleTag={suggestion.role === 'ramp' ? 'ramp' : suggestion.newEquipmentGuess ? 'guess' : null}
                reason={suggestion.reason}
                source={stripSource}
                explanation={suggestion.explanation}
                // The velocity hold swaps the numbers for the coach's call, so
                // the engine's "why" would describe numbers no longer shown.
                why={latestCall?.heldByVelocity ? null : suggestion.why}
                effortCheck={effortCheck}
                setKey={activeSetNumber}
                expect={expectText}
                score={predictionScoreLine}
                nextTime={nextTimeText}
                caution={injuryCaution}
              />
              {/* Always mounted at a fixed one-line height: the note is
                  cleared on every weight/reps keystroke and re-issued by the
                  400ms debounce, so conditional mounting moved the stepper
                  buttons mid-tap and repeated presses missed them. Nothing
                  above the logger row may change height as a result of
                  pressing it. */}
              <p
                data-testid="weight-edit-recompute-note"
                aria-hidden={!weightEditNote}
                className={`px-1 text-caption leading-4 h-4 truncate text-action ${
                  weightEditNote ? '' : 'invisible'
                }`}
              >
                {weightEditNote?.beyondCurve ? (
                  <>
                    {weightEditNote.weightDisplay} {weightLabel} is far below your working weight, so reps were left as they were
                  </>
                ) : weightEditNote && (
                  <>
                    {weightEditNote.weightDisplay} {weightLabel} ⇒ ~{weightEditNote.reps}{' '}
                    {isDurationBased ? 'seconds' : 'reps'}{' '}
                    {beginner ? `with ${clampToChip(weightEditNote.rir)} left` : `@ ${clampToChip(weightEditNote.rir)} RIR`} (from your
                    est. max {displayWeight(weightEditNote.e1rmKg, true)} {weightLabel})
                  </>
                )}
              </p>
              <SetLoggerRow
                setNumber={activeSetNumber}
                weight={usesBwLoad ? bwLoadInput : input.weight}
                reps={input.reps}
                onWeightChange={(value) =>
                  usesBwLoad ? setBwLoadInput(value) : updatePendingInput(0, 'weight', value)
                }
                onRepsChange={(value) => updatePendingInput(0, 'reps', value)}
                targetRir={loggerTargetRir}
                unit={unit}
                minIncrementKg={exercise.minWeightIncrementKg}
                weightGrid={loadGrid}
                effortCheck={effortCheck}
                disabled={isCompletingSet}
                isDurationBased={isDurationBased}
                exerciseId={exercise.id}
                isBodyweight={isBodyweightExercise}
                weightMode={weightMode}
                userBodyweightKg={userBodyweightKg}
                onLog={completeLoggedSet}
                stickyLabel={exercise.name}
                stickyHint={stickyHint}
                sensorRirPrefill={
                  motionRepPrefill?.rir != null
                    ? { nonce: motionRepPrefill.nonce, rir: motionRepPrefill.rir }
                    : null
                }
                onPlateCalculatorOpen={
                  onPlateCalculatorOpen && !isBodyweightExercise
                    ? () => {
                        const w = parseFloat(usesBwLoad ? bwLoadInput : input.weight);
                        onPlateCalculatorOpen(
                          !isNaN(w) && w > 0 ? inputWeightToKg(w, unit) : undefined
                        );
                      }
                    : undefined
                }
              />
              {/* The prefilled numbers are a suggestion, not a setting: say
                  so under them on the lift's first set (UX panel round 20:
                  4 of 6 read the prefill as fixed and unexplained). Below
                  the logger, so nothing above it moves. */}
              {completedSets.length === 0 && (suggestion.weight || suggestion.repsLabel) && (
                <p className="px-1 text-caption text-ink-2" data-testid="prefill-editable-hint">
                  Suggested numbers — tap one or use − / + to change it before you log.
                </p>
              )}
              {pendingSetsCount === 1 && amrapPrompt && !isAmrapSuggested && (
                // Quiet inline OFFER, not a default: the last set keeps the
                // normal target unless the lifter opts in. Accepting presets
                // effort to 0 left; "No thanks" drops the offer.
                <div
                  className="flex items-center justify-between gap-2 px-1 text-caption text-ink-2"
                  data-testid="amrap-note"
                >
                  <span>
                    {beginner
                      ? 'Optional: do this last set for as many reps as you can with good form.'
                      : 'Optional: take this last set to failure. It checks how well you judge reps left.'}
                  </span>
                  <span className="flex flex-shrink-0 gap-3">
                    {onAmrapAccept && (
                      <button
                        type="button"
                        onClick={onAmrapAccept}
                        className="font-medium text-action"
                        data-testid="amrap-note-ok"
                      >
                        Try it
                      </button>
                    )}
                    {onAmrapDismiss && (
                      <button
                        type="button"
                        onClick={onAmrapDismiss}
                        className="text-ink-2 hover:text-ink"
                        data-testid="amrap-note-skip"
                      >
                        No thanks
                      </button>
                    )}
                  </span>
                </div>
              )}
              {sensorRepOffer !== null && (
                <div
                  className="flex items-center justify-between gap-2 px-1 text-caption text-ink"
                  data-testid="motion-rep-offer"
                >
                  <span>Sensor counted {sensorRepOffer}. Use this?</span>
                  <span className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => applySensorReps(sensorRepOffer)}
                      className="font-medium text-action"
                      data-testid="motion-rep-offer-use"
                    >
                      Use {sensorRepOffer}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSensorRepOffer(null)}
                      className="text-ink-2 hover:text-ink"
                      aria-label="Keep my rep count"
                    >
                      Keep mine
                    </button>
                  </span>
                </div>
              )}
              {motionCaptureSlot}
            </div>
          );
        })()}

        {/* The last set's score once nothing is pending (the strip that
            carries it mid-exercise is gone). */}
        {pendingSetsCount === 0 && predictionScoreLine && (
          <p className="px-1 pt-1 text-caption text-ink-2" data-testid="set-prediction-score">
            {predictionScoreLine}
          </p>
        )}

        {/* Pending sets: muted single-line targets */}
        {Array.from({ length: pendingSetsCount }).map((_, i) => {
          const isActiveLoggerSlot = isActive && !pendingDropset && !dropsetMode && i === 0;
          if (isActiveLoggerSlot) return null;

          const pendingSetNumber = completedSets.length + i + 1;
          const pendingWeight = isBodyweightExercise
            ? 'BW'
            : pendingInputs[i]?.weight ||
              (suggestedWeight > 0 ? String(suggestionWeight(suggestedWeight)) : '—');

          return (
            <div
              key={`pending-${pendingSetNumber}`}
              className="flex items-center gap-2 px-1 py-2 text-caption text-ink-2"
            >
              <span className="w-4 flex-shrink-0 text-center">{pendingSetNumber}</span>
              <span className="text-ink-3" aria-hidden="true">|</span>
              <span className="truncate">
                {pendingWeight}
                {!isBodyweightExercise && pendingWeight !== '—' ? ` ${weightLabel}` : ''} ×{' '}
                {block.targetRepRange[0]}–{block.targetRepRange[1]} target
              </span>
            </div>
          );
        })}

      </div>

      {/* Footer actions - prominent "Add set" (mockup style) + quiet secondary links */}
      {isActive && (
        <div className="px-3 py-3 space-y-2">
          {onTargetSetsChange && (
            <button
              onClick={() => onTargetSetsChange(Number(block.targetSets) + 1)}
              disabled={Number(block.targetSets) >= 10}
              className="w-full py-2.5 rounded-lg border border-dashed border-sep text-subhead text-ink-2 hover:text-ink hover:border-ink-3 transition-colors disabled:opacity-30"
            >
              + Add set
            </button>
          )}
          <div className="flex items-center gap-4 text-caption px-1">
            {onTargetSetsChange && (
              <button
                onClick={() => onTargetSetsChange(Math.max(1, (Number(block.targetSets) || 1) - 1))}
                disabled={Number(block.targetSets) <= completedSets.length || Number(block.targetSets) <= 1}
                className="text-ink-2 hover:text-ink transition-colors disabled:opacity-30"
              >
                − Remove set
              </button>
            )}
            {onBlockNoteUpdate && (
              <button
                onClick={() => setIsEditingNote(true)}
                className="text-ink-2 hover:text-ink transition-colors"
              >
                Notes
              </button>
            )}
          </div>
        </div>
      )}

      {/* Form cues accordion */}
      {exercise.formCues.length > 0 && (
        <div className="border-t border-sep">
          <Accordion>
            <AccordionItem id="form-cues">
              <div className="px-4">
                <AccordionTrigger id="form-cues">
                  <span className="text-subhead text-ink-2">Form cues & tips</span>
                </AccordionTrigger>
                <AccordionContent id="form-cues">
                  <div className="space-y-3">
                    {/* Exercise Demo Video/Image */}
                    {(() => {
                      const youtubeVideoId = exercise.youtubeVideoId || (exercise as any).youtube_video_id;
                      
                      if (!youtubeVideoId) return null;
                      
                      
                      return (
                        <div className="mb-3">
                          <p className="text-caption font-medium text-ink-2 mb-2">
                            Exercise demo
                          </p>
                          {youtubeVideoId && (
                            <div className="relative rounded-lg overflow-hidden bg-card aspect-video shadow-card">
                              <iframe
                                src={`https://www.youtube.com/embed/${youtubeVideoId}?rel=0`}
                                title={`${exercise.name} form video`}
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                                className="absolute inset-0 w-full h-full"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <div>
                      <h4 className="text-caption font-medium text-ink mb-1">
                        Key cues
                      </h4>
                      <ul className="space-y-1">
                        {exercise.formCues.map((cue, i) => (
                          <li key={i} className="flex items-start gap-2 text-subhead text-ink-2">
                            <span className="text-action mt-1">•</span>
                            {cue}
                          </li>
                        ))}
                      </ul>
                    </div>
                    {exercise.commonMistakes.length > 0 && (
                      <div>
                        <h4 className="text-caption font-medium text-ink mb-1">
                          Common mistakes
                        </h4>
                        <ul className="space-y-1">
                          {exercise.commonMistakes.map((mistake, i) => (
                            <li key={i} className="flex items-start gap-2 text-subhead text-status-bad/80">
                              <span className="mt-1">✗</span>
                              {mistake}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {exercise.setupNote && (
                      <div className="pt-2 border-t border-sep">
                        <p className="text-caption text-ink-2">
                          <span className="font-medium">Setup:</span> {exercise.setupNote}
                        </p>
                      </div>
                    )}
                  </div>
                </AccordionContent>
              </div>
            </AccordionItem>
          </Accordion>
        </div>
      )}

      {/* Exercise Notes Section */}
      <div className="border-t border-sep p-4">
        {isEditingNote ? (
          <div className="space-y-2">
            <label className="text-caption font-medium text-ink-2">
              Notes
            </label>
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Add notes for this exercise (e.g., form reminders, weight adjustments, how it felt...)"
              className="w-full px-3 py-2 bg-fill border border-sep rounded-lg text-subhead text-ink placeholder:text-ink-2 focus:outline-none focus:ring-2 focus:ring-action focus:border-transparent resize-none"
              rows={3}
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => {
                  setNoteText(block.note || '');
                  setIsEditingNote(false);
                }}
                className="px-3 py-1.5 text-subhead text-ink-2 hover:text-ink transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const newNote = noteText.trim() || null;
                  onBlockNoteUpdate?.(newNote);
                  setIsEditingNote(false);
                }}
                className="px-3 py-1.5 text-subhead bg-action text-on-action hover:brightness-110 rounded-lg transition-colors"
              >
                Save
              </button>
            </div>
          </div>
        ) : block.note ? (
          <button
            onClick={() => setIsEditingNote(true)}
            className="w-full text-left group"
          >
            <div className="flex items-start gap-2">
              <svg className="w-4 h-4 text-ink-2 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              <div className="flex-1">
                <p className="text-subhead text-ink whitespace-pre-wrap">{block.note}</p>
                <span className="text-caption text-ink-2 group-hover:text-action transition-colors">
                  Click to edit
                </span>
              </div>
            </div>
          </button>
        ) : (
          <button
            onClick={() => setIsEditingNote(true)}
            className="flex items-center gap-2 text-subhead text-ink-2 hover:text-ink transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Add note
          </button>
        )}
      </div>

      {/* Swap Exercise Modal */}
      {showSwapModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" onClick={() => setShowSwapModal(false)}>
          <div className="absolute inset-0 bg-black/70" />
          <div
            ref={swapSheetRef}
            className="relative w-full max-w-lg bg-card rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden flex flex-col"
            style={{
              // Keep the sheet (and its search field) above the on-screen
              // keyboard; safe-area stays additive with the keyboard inset.
              marginBottom: swapKeyboardInset > 0 ? swapKeyboardInset : undefined,
              maxHeight: `min(85vh, calc(100vh - ${swapKeyboardInset}px))`,
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-4 border-b border-sep">
              <div className="flex items-center justify-between">
                <h3 className="text-headline text-ink">Swap exercise</h3>
                <button
                  onClick={() => setShowSwapModal(false)}
                  className="p-1 text-ink-2 hover:text-ink transition-colors"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <p className="text-subhead text-ink-2 mt-1">
                Replace <span className="text-ink font-medium">{exercise.name}</span>
              </p>
              
              {/* Tabs */}
              <div className="flex gap-2 mt-3">
                <button
                  onClick={() => setSwapTab('similar')}
                  className={`flex-1 py-2 px-3 rounded-lg text-subhead font-medium transition-colors ${
                    swapTab === 'similar'
                      ? 'bg-action text-on-action'
                      : 'bg-fill text-ink-2 hover:bg-fill'
                  }`}
                >
                  Similar ({similarExercises.length})
                </button>
                <button
                  onClick={() => setSwapTab('browse')}
                  className={`flex-1 py-2 px-3 rounded-lg text-subhead font-medium transition-colors ${
                    swapTab === 'browse'
                      ? 'bg-action text-on-action'
                      : 'bg-fill text-ink-2 hover:bg-fill'
                  }`}
                >
                  Browse all
                </button>
              </div>
            </div>
            
            {/* Search & Filter (only for Browse tab) */}
            {swapTab === 'browse' && (
              <div className="p-3 border-b border-sep space-y-2">
                <Input
                  placeholder="Search exercises..."
                  value={swapSearch}
                  onChange={(e) => setSwapSearch(e.target.value)}
                />
                <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
                  <button
                    onClick={() => setSwapMuscleFilter('')}
                    className={`px-2.5 py-1 rounded-full text-caption font-medium whitespace-nowrap transition-colors ${
                      !swapMuscleFilter
                        ? 'bg-action text-on-action'
                        : 'bg-fill text-ink-2 hover:bg-fill'
                    }`}
                  >
                    All
                  </button>
                  {MUSCLE_GROUPS.map((muscle) => (
                    <button
                      key={muscle}
                      onClick={() => setSwapMuscleFilter(muscle)}
                      className={`px-2.5 py-1 rounded-full text-caption font-medium whitespace-nowrap capitalize transition-colors ${
                        swapMuscleFilter === muscle
                          ? 'bg-action text-on-action'
                          : 'bg-fill text-ink-2 hover:bg-fill'
                      }`}
                    >
                      {muscle}
                    </button>
                  ))}
                </div>
              </div>
            )}
            
            {/* Exercise List */}
            <div className="flex-1 overflow-y-auto p-2">
              {swapTab === 'similar' ? (
                // Similar exercises with match scores
                <>
                  {/* Injury warning banner */}
                  {hasInjuries && (
                    <div className={`mb-3 p-3 rounded-lg ${
                      safeAlternatives.length > 0 
                        ? 'bg-status-ok/10 border border-status-ok/20' 
                        : 'bg-status-warn/10 border border-status-warn/20'
                    }`}>
                      {safeAlternatives.length > 0 ? (
                        <p className="text-caption text-status-ok">
                          ✓ <span className="font-medium">{safeAlternatives.length} safe alternative{safeAlternatives.length !== 1 ? 's' : ''}</span> found that won&apos;t aggravate your injury
                        </p>
                      ) : (
                        <p className="text-caption text-status-warn">
                          <span className="font-medium">No safe alternatives found</span> - all similar exercises may aggravate your injury. Consider skipping this exercise.
                        </p>
                      )}
                    </div>
                  )}
                
                  {similarExercises.map(({ exercise: alt, score, injuryRisk }) => (
                    <button
                      key={alt.id}
                      onClick={() => {
                        if (onExerciseSwap) {
                          onExerciseSwap(alt);
                          setShowSwapModal(false);
                        }
                      }}
                      className={`w-full p-3 text-left rounded-lg transition-colors flex items-center gap-3 ${
                        injuryRisk.isRisky 
                          ? 'hover:bg-status-bad/10 opacity-60' 
                          : 'hover:bg-fill'
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className={`font-medium truncate ${injuryRisk.isRisky ? 'text-ink-2' : 'text-ink'}`}>
                            {alt.name}
                          </p>
                          {injuryRisk.isRisky && (
                            <span className={`px-1.5 py-0.5 rounded text-caption font-medium flex-shrink-0 ${
                              injuryRisk.severity === 3 
                                ? 'bg-status-bad/20 text-status-bad' 
                                : 'bg-status-warn/20 text-status-warn'
                            }`}>
                              {injuryRisk.severity === 3 ? 'Risky' : 'Caution'}
                            </span>
                          )}
                          {!injuryRisk.isRisky && hasInjuries && (
                            <span className="px-1.5 py-0.5 rounded text-caption font-medium bg-status-ok/20 text-status-ok flex-shrink-0">
                              ✓ Safe
                            </span>
                          )}
                        </div>
                        <p className="text-caption text-ink-2 capitalize">
                          {formatMuscleName(alt.primaryMuscle)} • {alt.mechanic}
                        </p>
                        {injuryRisk.isRisky && injuryRisk.reasons.length > 0 && (
                          <p className="text-caption text-status-bad/70 mt-0.5">
                            {injuryRisk.reasons[0]}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <div 
                          className={`px-2 py-0.5 rounded text-caption font-medium ${
                            score >= 80 ? 'bg-status-ok/20 text-status-ok' :
                            score >= 60 ? 'bg-status-warn/20 text-status-warn' :
                            'bg-fill text-ink-2'
                          }`}
                        >
                          {score}%
                        </div>
                        <svg className="w-4 h-4 text-ink-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                        </svg>
                      </div>
                    </button>
                  ))}
                  {similarExercises.length === 0 && (
                    <div className="p-8 text-center">
                      <p className="text-ink-2">No similar exercises found</p>
                      <button
                        onClick={() => setSwapTab('browse')}
                        className="mt-2 text-action text-subhead hover:underline"
                      >
                        Browse all exercises →
                      </button>
                    </div>
                  )}
                </>
              ) : (
                // Browse all exercises with search/filter
                <>
                  {/* Injury warning in browse tab */}
                  {hasInjuries && (
                    <div className="mb-2 p-2 bg-status-warn/10 border border-status-warn/20 rounded-lg">
                      <p className="text-caption text-status-warn">
                        Exercises marked with warnings may aggravate your injury
                      </p>
                    </div>
                  )}
                  {swapBrowseResults
                    .map((alt) => {
                      const altInjuryRisk = getExerciseInjuryRiskFromService({ name: alt.name, primaryMuscle: alt.primaryMuscle }, currentInjuries);
                      const usageCount = frequentExerciseIds.get(alt.id) || 0;
                      const isFrequent = usageCount >= 2;
                      
                      return (
                        <button
                          key={alt.id}
                          data-testid="swap-browse-row"
                          data-exercise-id={alt.id}
                          onClick={() => {
                            if (onExerciseSwap) {
                              onExerciseSwap(alt);
                              setShowSwapModal(false);
                            }
                          }}
                          className={`w-full p-3 text-left rounded-lg transition-colors flex items-center gap-3 ${
                            altInjuryRisk.isRisky
                              ? 'hover:bg-status-bad/10 opacity-60'
                              : 'hover:bg-fill'
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className={`font-medium truncate ${altInjuryRisk.isRisky ? 'text-ink-2' : 'text-ink'}`}>
                                {alt.name}
                              </p>
                              {isFrequent && (
                                <span className="text-caption text-status-warn" title={`Used ${usageCount} times recently`}>
                                  <IconStarFilled size={14} aria-hidden="true" />
                                </span>
                              )}
                              {altInjuryRisk.isRisky && (
                                <span className={`px-1.5 py-0.5 rounded text-caption font-medium flex-shrink-0 ${
                                  altInjuryRisk.severity === 3 
                                    ? 'bg-status-bad/20 text-status-bad' 
                                    : 'bg-status-warn/20 text-status-warn'
                                }`}>
                                  <IconAlertTriangle className="h-3.5 w-3.5" stroke={1.75} aria-hidden="true" />
                                </span>
                              )}
                            </div>
                            <p className="text-caption text-ink-2 capitalize">
                              {exercisePrimaryMuscle(alt)} • {alt.mechanic}
                            </p>
                          </div>
                          <svg className="w-4 h-4 text-ink-2 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </button>
                      );
                    })}
                  {swapBrowseResults.length === 0 && (
                    <p className="p-8 text-center text-ink-2" data-testid="swap-browse-empty">
                      {swapSearch || swapMuscleFilter ? 'No matching exercises found' : 'No exercises available'}
                    </p>
                  )}
                </>
              )}
            </div>
            
            {/* Footer: swap to a brand-new custom exercise (opens creation flow) */}
            {onCreateCustomSwap && (
              <div className="p-3 border-t border-sep bg-fill/50">
                <button
                  onClick={() => {
                    setShowSwapModal(false);
                    onCreateCustomSwap(swapSearch.trim() || undefined);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-fill hover:bg-sep text-action text-subhead font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  Create custom exercise
                </button>
              </div>
            )}

            {/* Footer with Skip option */}
            {hasInjuries && onExerciseDelete && (
              <div className="p-3 border-t border-sep bg-fill/50">
                <button
                  onClick={() => {
                    if (onExerciseDelete) {
                      onExerciseDelete();
                      setShowSwapModal(false);
                    }
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-fill hover:bg-sep text-ink text-subhead font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                  Skip this exercise (due to injury)
                </button>
                <p className="text-caption text-ink-2 text-center mt-1.5">
                  This will remove the exercise from today&apos;s workout
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Plateau suggestions sheet (Phase 1.7 — opened from the header pill) */}
      {plateau && (
        <BottomSheet
          isOpen={showPlateauSheet}
          onClose={() => setShowPlateauSheet(false)}
          title="Plateau detected"
        >
          <div className="space-y-4">
            <p className="text-subhead text-ink-2">
              No meaningful progress on {exercise.name} for{' '}
              {plateau.weeksSinceProgress >= 1
                ? `${plateau.weeksSinceProgress} week${plateau.weeksSinceProgress === 1 ? '' : 's'}`
                : 'several sessions'}
              . Here is what usually breaks it:
            </p>
            <ul className="space-y-2">
              {plateau.suggestions.map((suggestion, i) => (
                <li key={i} className="flex items-start gap-2 text-subhead text-ink">
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-status-warn flex-shrink-0" aria-hidden="true" />
                  {beginner ? plainWorkoutText(suggestion) : suggestion}
                </li>
              ))}
            </ul>
            <div className="space-y-2 pt-1">
              {plateauRepRange && onRepRangeChange &&
                (plateauRepRange[0] !== block.targetRepRange[0] ||
                  plateauRepRange[1] !== block.targetRepRange[1]) && (
                <button
                  onClick={() => {
                    onRepRangeChange(plateauRepRange);
                    // Reseed the logger prefills right away: with no completed
                    // sets the reseed effects never fire (they anchor to a
                    // completed set), so the old low-rep prefill would stick
                    // and the tap would look like a no-op.
                    if (completedSets.length === 0) {
                      setPendingInputs(prev =>
                        prev.map((p, i) => {
                          const prevSet = previousSets[i];
                          if (!prevSet) {
                            return {
                              ...p,
                              reps: String(Math.round((plateauRepRange[0] + plateauRepRange[1]) / 2)),
                            };
                          }
                          const seeded = seedFromPreviousSet(prevSet, plateauRepRange);
                          return {
                            ...p,
                            weight: seedWeightString(seeded.weightKg, prevSet.weightKg),
                            reps: String(seeded.reps),
                          };
                        })
                      );
                    }
                    setShowPlateauSheet(false);
                  }}
                  className="w-full bg-action text-on-action hover:brightness-110 rounded-lg py-2.5 text-subhead font-medium transition-colors"
                >
                  Try {plateauRepRange[0]}–{plateauRepRange[1]} reps
                </button>
              )}
              {onExerciseSwap && (
                <button
                  onClick={() => {
                    setShowPlateauSheet(false);
                    setShowSwapModal(true);
                  }}
                  className="w-full bg-fill hover:bg-fill text-ink rounded-lg py-2.5 text-subhead font-medium transition-colors"
                >
                  Swap exercise
                </button>
              )}
            </div>
          </div>
        </BottomSheet>
      )}

      {/* RPE Guide Modal */}
      {showRpeGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setShowRpeGuide(false)}>
          <div className="bg-card rounded-card p-4 max-w-sm mx-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-headline font-bold text-ink">RPE guide</h3>
              <button 
                onClick={() => setShowRpeGuide(false)}
                className="p-1 text-ink-2 hover:text-ink"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <p className="text-subhead text-ink-2 mb-4">Rate of Perceived Exertion - how hard was the set?</p>
            <div className="space-y-2">
              <div className="flex justify-between items-center p-2 bg-fill rounded-lg">
                <span className="font-mono font-bold text-status-bad">RPE 10</span>
                <span className="text-subhead text-ink">Max effort - 0 reps left</span>
              </div>
              <div className="flex justify-between items-center p-2 bg-fill rounded-lg">
                <span className="font-mono font-bold text-status-warn">RPE 9</span>
                <span className="text-subhead text-ink">Very hard - 1 rep left</span>
              </div>
              <div className="flex justify-between items-center p-2 bg-fill rounded-lg">
                <span className="font-mono font-bold text-action">RPE 8</span>
                <span className="text-subhead text-ink">Hard - 2 reps left</span>
              </div>
              <div className="flex justify-between items-center p-2 bg-fill rounded-lg">
                <span className="font-mono font-bold text-status-ok">RPE 7</span>
                <span className="text-subhead text-ink">Moderate - 3 reps left</span>
              </div>
              <div className="flex justify-between items-center p-2 bg-fill rounded-lg">
                <span className="font-mono font-bold text-ink-2">RPE 6</span>
                <span className="text-subhead text-ink">Easy - 4+ reps left</span>
              </div>
            </div>
            <p className="text-caption text-ink-2 mt-4 text-center">
              Target RPE 7-8 for most working sets
            </p>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          setShowDeleteConfirm(false);
          if (onExerciseDelete) {
            onExerciseDelete();
          }
        }}
        title="Remove exercise"
        message={`Remove "${exercise.name}" from this workout? This will delete any logged sets for this exercise.`}
        confirmText="Remove"
        cancelText="Keep"
        variant="danger"
      />
    </Card>
  );
}, (prevProps, nextProps) => {
  // Custom comparison function for performance
  // Only re-render if these specific props change
  return (
    prevProps.exercise.id === nextProps.exercise.id &&
    prevProps.block.id === nextProps.block.id &&
    prevProps.block.targetSets === nextProps.block.targetSets &&
    prevProps.block.targetWeightKg === nextProps.block.targetWeightKg &&
    prevProps.block.targetRepRange[0] === nextProps.block.targetRepRange[0] &&
    prevProps.block.targetRepRange[1] === nextProps.block.targetRepRange[1] &&
    prevProps.block.targetRir === nextProps.block.targetRir &&
    // Subjective-feedback prompts arrive ASYNC after mount (previous-session
    // lookup, pain-event fetch) — without these comparisons the card would
    // never re-render to show them.
    (prevProps.sorenessPrompt === null) === (nextProps.sorenessPrompt === null) &&
    prevProps.sorenessPrompt?.muscle === nextProps.sorenessPrompt?.muscle &&
    prevProps.sorenessPrompt?.answered === nextProps.sorenessPrompt?.answered &&
    (prevProps.painNotice === null) === (nextProps.painNotice === null) &&
    prevProps.painNotice?.joint === nextProps.painNotice?.joint &&
    prevProps.painNotice?.count === nextProps.painNotice?.count &&
    (prevProps.stabilizerWarning === null) === (nextProps.stabilizerWarning === null) &&
    prevProps.stabilizerWarning?.muscle === nextProps.stabilizerWarning?.muscle &&
    prevProps.stabilizerWarning?.readinessRatio === nextProps.stabilizerWarning?.readinessRatio &&
    prevProps.stabilizerWarning?.intensityRatio === nextProps.stabilizerWarning?.intensityRatio &&
    // Set-level discomfort flags drive the 'stop' suggestion softening + row icons
    prevProps.sets.every(
      (s, i) => s.feedback?.discomfort?.severity === nextProps.sets[i]?.feedback?.discomfort?.severity
    ) &&
    prevProps.sets.length === nextProps.sets.length &&
    // Compare set content (RPE, form, weight, reps) to detect feedback updates
    prevProps.sets.every((s, i) =>
      s.id === nextProps.sets[i]?.id &&
      s.rpe === nextProps.sets[i]?.rpe &&
      s.feedback?.form === nextProps.sets[i]?.feedback?.form &&
      s.weightKg === nextProps.sets[i]?.weightKg &&
      s.reps === nextProps.sets[i]?.reps
    ) &&
    prevProps.isActive === nextProps.isActive &&
    prevProps.unit === nextProps.unit &&
    prevProps.recommendedWeight === nextProps.recommendedWeight &&
    prevProps.warmupSets?.length === nextProps.warmupSets?.length &&
    prevProps.workingWeight === nextProps.workingWeight &&
    // Timer props - must check these so timer updates trigger re-render
    prevProps.showRestTimer === nextProps.showRestTimer &&
    prevProps.timerSeconds === nextProps.timerSeconds &&
    prevProps.timerInitialSeconds === nextProps.timerInitialSeconds &&
    prevProps.timerIsRunning === nextProps.timerIsRunning &&
    prevProps.timerIsFinished === nextProps.timerIsFinished &&
    prevProps.timerIsSkipped === nextProps.timerIsSkipped &&
    prevProps.timerRestedSeconds === nextProps.timerRestedSeconds &&
    prevProps.onShowTimerControls === nextProps.onShowTimerControls &&
    // Prescription + insight props (calibration, readiness, plateau, AMRAP)
    prevProps.adjustedRir?.prescribedRIR === nextProps.adjustedRir?.prescribedRIR &&
    prevProps.adjustedRir?.hasAdjustment === nextProps.adjustedRir?.hasAdjustment &&
    prevProps.readinessModulation?.rirDelta === nextProps.readinessModulation?.rirDelta &&
    prevProps.readinessModulation?.banner === nextProps.readinessModulation?.banner &&
    prevProps.performanceSnapshots === nextProps.performanceSnapshots &&
    prevProps.equipmentBoundaries === nextProps.equipmentBoundaries &&
    // Pinning this exercise to a different machine rewrites the last-session
    // line's calibration tag, so it has to re-render.
    prevProps.locationOverrideName === nextProps.locationOverrideName &&
    prevProps.currentLocationId === nextProps.currentLocationId &&
    prevProps.machineLocationName === nextProps.machineLocationName &&
    prevProps.exerciseHistory === nextProps.exerciseHistory &&
    prevProps.userGoal === nextProps.userGoal &&
    prevProps.isAmrapSuggested === nextProps.isAmrapSuggested &&
    prevProps.amrapPrompt === nextProps.amrapPrompt &&
    prevProps.userBodyweightKg === nextProps.userBodyweightKg &&
    prevProps.enhancedAthleteMode === nextProps.enhancedAthleteMode &&
    prevProps.isDeloadSession === nextProps.isDeloadSession &&
    // Compact title-row chrome. These drive the collapsed gating of the ⋮
    // control and the index handed back to the drag and menu callbacks — a
    // stale listIndex would reorder the wrong block. The callbacks themselves
    // are identity-stable latest-ref wrappers in the page, so they are
    // deliberately not compared.
    prevProps.listIndex === nextProps.listIndex &&
    prevProps.isCollapsed === nextProps.isCollapsed &&
    // SS pill on the pills line (covers unlink of a drag-split pair, where the
    // slot letter is null on both sides of the change)
    prevProps.block.supersetGroupId === nextProps.block.supersetGroupId &&
    // Write-status (P0-2): compare only THIS card's own sets' statuses, not the
    // whole shared map by reference. setSyncStatus is one object shared by every
    // card, so a reference check would re-render all cards whenever any set's
    // status flips; this narrow comparison re-renders a card only when one of
    // its own sets changes saved/saving/queued.
    prevProps.sets.every(
      (s) => prevProps.setSyncStatus?.[s.id] === nextProps.setSyncStatus?.[s.id]
    ) &&
    // Motion capture: captures land a tick AFTER the set is logged, so the
    // history-row extra and the recommendation evidence must be compared
    // (both are memoized in the page). The Start/Stop slot compares by key.
    prevProps.completedSetExtra === nextProps.completedSetExtra &&
    (prevProps.motionCaptureSlot == null) === (nextProps.motionCaptureSlot == null) &&
    prevProps.motionCaptureSlotKey === nextProps.motionCaptureSlotKey &&
    prevProps.motionRepPrefill?.nonce === nextProps.motionRepPrefill?.nonce &&
    prevProps.motionSets === nextProps.motionSets &&
    prevProps.motionLatest?.setId === nextProps.motionLatest?.setId &&
    prevProps.motionLatest?.verdictShort === nextProps.motionLatest?.verdictShort &&
    prevProps.motionLatest?.effort?.zone === nextProps.motionLatest?.effort?.zone &&
    prevProps.motionLatest?.effort?.disagreement === nextProps.motionLatest?.effort?.disagreement &&
    prevProps.renderMotionSheet === nextProps.renderMotionSheet &&
    prevProps.firstSetGuideTourId === nextProps.firstSetGuideTourId
  );
});
