'use client';

import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { SessionTools } from '@/components/insights/SessionTools';
import { GymTools } from '@/components/workout/GymTools';
import { deferBlock } from '@/lib/training/personalSession';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateWorkoutDerivedCaches } from '@/lib/query/workoutInvalidation';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import type { StartPlanPayload } from '@/components/workout/setup/WorkoutSetupFlow';
import { setupExerciseToAvailable } from './_lib/setup/toAvailableExercise';
import { enqueuePlanReviewDecisions } from './_lib/setup/planReviewWrites';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Card, Button, Badge, Input, LoadingAnimation, SkeletonExercise, ConfirmModal, SwipeableRow, ToastContainer, useToasts } from '@/components/ui';
import {
  enqueueRowUpdate,
  flushSetOutbox,
  isNetworkError,
  listOutbox,
  outboxCount,
  removeQueuedSet,
  unparkOutboxEntries,
  updateQueuedSet,
  type OutboxEntry,
} from '@/lib/offline/setOutbox';
import { mergeOutboxIntoSets, setIdForOutboxEntry } from './_lib/outboxMerge';
// setLogTiming: TEMPORARY latency instrumentation (docs/SET_LOGGING_LATENCY_DIAGNOSIS.md)
import { beginSetTiming, markSetPhase, schedulePaintMark, endSetTiming } from '@/lib/debug/setLogTiming';
import type { SetSyncStatus } from '@/components/workout/ExerciseCard';
import { InlineHint } from '@/components/ui/FirstTimeHint';
import { RestTimer, PauseOverlay, RowOverflowMenu, type RowMenuItem } from '@/components/workout';
import { IdleWorkoutPrompt } from '@/components/workout/IdleWorkoutPrompt';
import {
  IconBandage,
  IconBarbell,
  IconGripVertical,
  IconInfoCircle,
  IconMapPin,
  IconMessageCircle,
  IconRefresh,
  IconX,
} from '@tabler/icons-react';
import { useRestTimer } from '@/hooks/useRestTimer';
import { useWatchBridge } from '@/hooks/useWatchBridge';
import { useWatchHeartRateListener } from '@/hooks/useWatchHeartRate';
import { LiveHeartRate, SetHeartRateLine } from '@/components/workout/WatchHeartRate';
import { estimateSetWorkSeconds } from '@/lib/watch/heartRate';
import { useKeyboardOpen } from '@/hooks/useKeyboardOpen';
import { usePendingWorkoutBuildStage, usePendingWorkoutPreview } from '@/hooks/usePendingWorkoutBuild';
import {
  awaitPendingWorkoutBuild,
  clearPendingWorkoutPreview,
  recordEarlyLoggedSet,
  takeEarlyLoggedSet,
  getEarlyLoggedSet,
} from '@/lib/training/pendingWorkoutStart';
import { WorkoutStartPreview } from './_components/WorkoutStartPreview';
import { WorkoutNoticeStack, type WorkoutNotice } from './_components/WorkoutNoticeStack';
import { useUserStore } from '@/stores/userStore';
import { useEducationStore } from '@/hooks/useEducationPreferences';
import { useBeginnerMode } from '@/hooks/useBeginnerMode';
import { useIdleWorkoutPrompt } from '@/hooks/useIdleWorkoutPrompt';
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock';

// Dynamic import ExerciseCard (118KB) to reduce initial bundle and improve page load
const ExerciseCard = dynamic(
  () => import('@/components/workout').then(m => m.ExerciseCard),
  {
    ssr: false,
    loading: () => (
      <div className="animate-pulse bg-fill rounded-card h-64 w-full" />
    )
  }
);
import { useWorkoutTimer, workoutClockAnchor } from '@/hooks/useWorkoutTimer';

// Dynamic imports for components not needed on initial render
const WarmupProtocol = dynamic(() => import('@/components/workout').then(m => m.WarmupProtocol), { ssr: false });
const ReadinessCheckIn = dynamic(() => import('@/components/workout').then(m => m.ReadinessCheckIn), { ssr: false });
// The Muscle Readiness sheet (volume + recovery) is lazy — its content and data
// hook only load/run the first time the user opens it, so it costs the workout
// screen nothing on load.
const MuscleReadinessSheet = dynamic(() => import('@/components/workout/MuscleReadinessSheet').then(m => m.MuscleReadinessSheet), { ssr: false });
// Inline readiness for the EMPTY workout state (0 exercises): renders the same
// read-only readiness body as the sheet plus readiness-ranked Quick Add chips.
// Lazy so the hook + assembly stay out of the workout screen's initial bundle;
// it only mounts while the workout is empty, then unmounts once a block exists.
const EmptyWorkoutReadiness = dynamic(() => import('@/components/workout/EmptyWorkoutReadiness').then(m => m.EmptyWorkoutReadiness), { ssr: false });
const WorkoutSetupFlow = dynamic(() => import('@/components/workout/setup/WorkoutSetupFlow').then(m => m.WorkoutSetupFlow), { ssr: false });
// The summary chunk loads over the network the first time the user finishes
// a workout — without a loading fallback the screen renders BLANK until it
// arrives (looks frozen on a slow connection), so show a matching skeleton.
const SessionSummary = dynamic(() => import('@/components/workout').then(m => m.SessionSummary), {
  ssr: false,
  loading: () => (
    <div className="max-w-lg mx-auto space-y-6 animate-pulse" aria-busy="true">
      <div className="text-center">
        <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-fill" />
        <div className="h-7 bg-fill rounded w-56 mx-auto" />
        <div className="h-4 bg-fill rounded w-40 mx-auto mt-2" />
      </div>
      <div className="h-40 bg-fill/60 rounded-xl" />
      <div className="h-32 bg-fill/60 rounded-xl" />
      <div className="h-32 bg-fill/60 rounded-xl" />
    </div>
  ),
});
const ExerciseDetailsModal = dynamic(() => import('@/components/workout').then(m => m.ExerciseDetailsModal), { ssr: false });
const PlateCalculatorModal = dynamic(() => import('@/components/workout').then(m => m.PlateCalculatorModal), { ssr: false });
// PR celebration overlay (confetti + badge) — only ever mounts when a logged
// set beats the exercise's record, so keep it out of the initial bundle.
const PRCelebration = dynamic(() => import('@/components/workout').then(m => m.PRCelebration), { ssr: false });
// Motion capture sheet (experimental, flag-gated) — loaded on demand.
import type { Exercise, ExerciseBlock, SetLog, WorkoutSession, WeightUnit, DexaRegionalData, TemporaryInjury, PreWorkoutCheckIn, SetFeedback, Rating, BodyweightData, ExerciseType, StandardMuscleGroup, ExercisePerformanceSnapshot, RepsInTank, SorenessRating, SetDiscomfort, JointPainJoint, SleepLogEntry } from '@/types/schema';
import type { SessionMuscleFeedbackEntry, SessionSummarySubmitData } from '@/components/workout/SessionSummary';
import { MuscleGroupFeedbackModal, type MuscleFeedbackRatings } from '@/components/workout/MuscleGroupFeedbackModal';
import { requestReviewAfterWorkout } from '@/lib/integrations/appReview';
import type { MuscleSorenessRatings } from '@/components/workout/ReadinessCheckIn';
import { createUntypedClient } from '@/lib/supabase/client';
import { getLocalUserId } from '@/lib/supabase/authState';
import { listCalibrations } from '@/lib/motion/calibrations';
import { observationsViewedThisSession } from '@/lib/motion/observationsViewed';
import { saveMotionCapture, saveRawBufferIfAllowed } from '@/lib/motion/motionPersistence';
import { useMotionSetCapture, type StoppedCapture } from '@/components/motion/useMotionSetCapture';
import { MotionCaptureControl } from '@/components/motion/MotionCaptureControl';
import { useVelocityRirProfiles } from '@/hooks/useVelocityRirProfiles';
import { MotionCoachSheet, type MotionSheetCapture } from '@/components/motion/MotionCoachSheet';
import { useMotionCaptureHistory } from '@/hooks/useMotionCaptureHistory';
import {
  buildCoachFeedback,
  buildVelocityRirLine,
  CLEANING_VERSION,
  describeCleaning,
  estimateRirFromVelocity,
  estimateSetRir,
  pausePointForPattern,
  processMotionSamples,
  rowCue,
  type CaptureAnalysis,
  type CleanedCapture,
  type CoachContext,
  type CoachFeedback,
  type EffortZone,
} from '@/services/shared/motion';
import {
  MOTION_PROVENANCE,
  MOTION_SCHEMA_VERSION,
  type ImuSample,
  type MachineCalibration,
  type MotionCapture,
} from '@/types/motion';
import { generateWarmupProtocol, isMuscleWarmedUp } from '@/services/progressionEngine';
import { evaluateWarmupReadiness } from '@/services/warmupEngine';
import { MUSCLE_GROUPS, muscleMatchesGroup, rirToRpe, rpeToRir, STANDARD_MUSCLE_DISPLAY_NAMES } from '@/types/schema';
import { getSetReps, getSetDuration, formatSetCount } from '@/services/shared/setModality';
import { useUserPreferences } from '@/hooks/useUserPreferences';
import { standingAreasToCheckInInjuries } from '@/lib/training/standingInjuries';
import { quickWeightEstimate, quickWeightEstimateWithCalibration, type WorkingWeightRecommendation, type TransferCandidate } from '@/services/weightEstimationEngine';
import { fetchTransferCandidates } from '@/lib/training/transferCandidates';
import {
  logSet,
  persistSetEdit,
  buildSetEditPatch,
  planSetDeletion,
  persistSetDeletion,
  nextSetNumberForBlock,
  type SetNumberChange,
} from '@/lib/training/logSet';
import { loadWorkoutSession, resolveResumePosition } from './_lib/loadSession';
import { detectLiveSetPr, prBaselineFromRecord } from '@/services/livePrDetector';
import { prCelebrationCopy } from './_lib/prCelebrationCopy';
import type { PRCelebrationData } from '@/components/workout/PRCelebration';
import { now as clockNow } from '@/lib/clock';
import { addExerciseOverride, getSessionFromProgramData, applyExerciseOverrides, type ExerciseOverride } from '@/services/mesocycleHelpers';
import { computeStapleExerciseIds } from '@/services/exerciseStaples';
import { convertWeightForDisplay, deriveWorkoutLabel, formatMuscleName, formatWeight, getLocalDateString, inputWeightToKg } from '@/lib/utils';
import { generateWorkoutCoachNotes, type WorkoutCoachNotesInput } from '@/lib/actions/coaching';
import { 
  getInjuryRisk, 
  getSafeAlternatives, 
  autoSwapForInjuries,
  getInjuryDescription,
  INJURY_LABELS,
  type InjuryArea,
  type InjuryContext,
  type InjuryRisk
} from '@/services/injuryAwareSwapper';
import { exerciseRequiresUnavailableEquipment } from '@/services/equipmentFilter';
import { CreateCustomExercise } from '@/components/exercises/CreateCustomExercise';
import { ShareWorkoutModal } from '@/components/social/sharing/ShareWorkoutModal';
import { SOCIAL_FEATURES_ENABLED } from '@/lib/socialFeatures';
import { checkSetSanity, type SanityCheckResult } from '@/services/sanityChecks';
import { RPECalibrationEngine, type CalibrationResult, type CalibrationSetLog } from '@/services/rpeCalibration';
import { resolveProgressionModel } from '@/services/suggestionEngine/repTotalPolicy';
import { estimateE1RMFromRpe } from '@/services/shared/e1rm';
import { applyReadinessModulation } from '@/services/fatigueEngine';
import { prescribeRestSeconds } from '@/services/restPrescription';
import { buildPerformanceSnapshots, buildProgressionHealthSessions, collectEquipmentBoundaries, type SnapshotSourceBlock } from '@/components/workout/exercisePerformance';
import type { ProgressionHealthSession } from '@/services/progressionHealth';
import { getFailureSafetyTier } from '@/services/exerciseSafety';
import { SanityCheckToast } from '@/components/workout/SanityCheckToast';
import { CalibrationResultNote } from '@/components/workout/CalibrationResultCard';
import { useWorkoutStore } from '@/stores/workoutStore';
import {
  estimateWorkoutDuration,
  formatDurationDelta,
  formatDurationEstimate,
} from '@/services/workoutDurationEstimator';
import {
  estimatePendingAdditionSeconds,
  secondsSinceLastSet,
  toDurationBlocks,
} from './_lib/durationEstimate';
import { WorkoutHeader, type ExerciseSegmentStatus } from './_components/WorkoutHeader';
import { WorkoutVolumeStrip } from './_components/WorkoutVolumeStrip';
import {
  buildDeficitSuggestions,
  type SuggestionBlock,
} from '@/services/volumeDeficitSuggestions';
import type { CoarseMuscle } from '@/services/volumeBands';
import { AddExercisePicker } from './_components/AddExercisePicker';
import { EmptyWorkoutStart } from './_components/EmptyWorkoutStart';
import { resolveWorkoutBodyView, type EmptySetupMode } from './_lib/emptyWorkoutView';
import { SaveAsTemplateModal } from './_components/SaveAsTemplateModal';
import { buildTemplateExercises } from '@/services/templateFromSession';
import {
  buildExerciseHistories,
  fetchExerciseHistory,
  flattenExerciseHistoryRows,
  generateCoachMessage,
  HISTORY_BLOCK_FETCH_LIMIT,
  type ExerciseHistoryQueryRow,
  type HistoryBlockRow,
  type HistoryScopeOptions,
} from './_lib/suggestions';
import {
  deriveProgressionScope,
  hasLocationOverride,
  resolveEffectiveLocation,
  type ProgressionScope,
} from '@/services/progressionScope';
import { updateBlockLocation, updateSessionLocation } from '@/lib/training/sessionLocation';
import { getGymPosition, type PositionFix } from '@/lib/geo/currentPosition';
import { rankGymsByDistance } from '@/services/gymProximity';
import {
  AUTO_SELECT_MAX_ACCURACY_M,
  chooseAutoGym,
  shouldLearnGymPosition,
} from '@/services/gymAutoSelect';
import { markGymChosen, wasGymChosen } from '@/lib/geo/gymChoice';
import {
  LocationPickerSheet,
  type LocationPickerScope,
} from './_components/LocationPickerSheet';
import {
  mapLoadedExerciseRow,
  type LoadedExerciseRow,
} from './_lib/sessionMapping';
import {
  fetchRecentMuscleSessions,
  resolvePrimaryMuscle,
  upsertSessionMuscleFeedback,
  type RecentMuscleSession,
} from './_lib/muscleFeedbackWrites';
import {
  insertJointPainEvent,
  eventFromSetDiscomfort,
  getPainNoticeDismissedAt,
  setPainNoticeDismissed,
} from './_lib/jointPainWrites';
import { getExercisePainPattern, jointToBodyPart, type ExercisePainEvent } from '@/services/discomfortTracker';
import { rollUpExerciseFeedback } from '@/services/weeklyProgressionEngine';
import {
  computeMuscleRecovery,
  computeSleepWindowMultiplier,
  computeStabilizerRecovery,
  evaluateStabilizerWarning,
  recoveryConfigFor,
  requiredStabilizersFor,
  stabilizerReferenceLoadKg,
  stabilizerTrackedMuscles,
  type MuscleRecoveryResult,
} from '@/services/muscleRecovery';
import { useSleepLog } from '@/hooks/useSleepLog';
import { useWearableRecovery } from '@/hooks/useWearableRecovery';
import {
  STABILIZER_MITIGATIONS,
  type StabilizerTrackedMuscle,
} from '@/services/shared/stabilizerTags';
import type { StabilizerWarningView } from '@/components/workout/StabilizerWarningBanner';
import {
  enqueueStabilizerWarningShown,
  enqueueStabilizerWarningResponse,
} from './_lib/stabilizerWarningWrites';
import { buildReadinessSnapshot } from './_lib/readinessSnapshot';
import { useRecoveryHistory } from '@/hooks/useMuscleReadiness';
import { useWorkoutMuscleVolume } from '@/hooks/useWorkoutMuscleVolume';
import { useRecoveryMultipliers } from '@/hooks/useRecoveryMultipliers';
import { usePlannedFrequency } from '@/hooks/usePlannedFrequency';
import { useSleepForDays } from '@/hooks/useSleepForDays';
import { sleepDayForSession } from '@/services/sessionContext';
import { isStaleEmptyAdhocSession, discardStaleSession } from '../_lib/adhocSession';
import { computeSupersetAdvance } from './_lib/supersetFlow';
import { moveJustStartedBlock } from './_lib/performedOrder';
import {
  findStaleTargetBlocks,
  computeRecalcChanges,
  type PlannedTargetBlock,
  type RecalcChange,
} from '../_lib/staleTargets';
import { RecalcTargetsBanner } from '@/components/workout';
import { STICKY_LOG_SLOT_ID } from '@/components/workout/SetLoggerRow';
import { useKeepLoggerClearOfBottomChrome } from '@/components/workout/bottomChromeClearance';
import { cancelWorkoutSession } from './_lib/cancelWorkout';
import { sessionIndexFromCompleted } from '@/lib/training/mesocycleProgress';
import { countCompletedSessions } from '@/lib/training/startMesocycleSession';
import { matchAdhocToPlannedSession } from '@/lib/training/adhocClaim';
import { fetchTrainingStyle } from '@/lib/training/trainingStyle';
import { submitFinishOptimistic, confirmClaimOptimistic, declineClaimOptimistic } from './_lib/finishWorkout';
import type {
  AvailableExercise,
  CalibratedLift,
  ExerciseBlockWithExercise,
  ExerciseHistoryData,
  GymLocation,
  UserContext,
  UserProfileForWeights,
  WorkoutPhase,
} from './_lib/types';

// Equipment availability is checked through the shared fail-closed filter
// (services/equipmentFilter.ts) against the location's blocklist of
// equipment_types ids — no inline keyword mapping.

// Wrapper to convert injuries array to get risk info using new intelligent swapper
function getExerciseInjuryRisk(
  exercise: Exercise, 
  injuries: { area: string; severity: 1 | 2 | 3 }[]
): { isRisky: boolean; severity: number; reasons: string[]; risk: InjuryRisk } {
  if (injuries.length === 0) return { isRisky: false, severity: 0, reasons: [], risk: 'safe' };
  
  let worstRisk: InjuryRisk = 'safe';
  let maxSeverity = 0;
  const reasons: string[] = [];
  
  for (const injury of injuries) {
    const risk = getInjuryRisk(exercise, injury.area as InjuryArea);
    
    if (risk === 'avoid') {
      worstRisk = 'avoid';
      maxSeverity = Math.max(maxSeverity, injury.severity);
      reasons.push(`May aggravate ${INJURY_LABELS[injury.area] || injury.area}`);
    } else if (risk === 'caution' && worstRisk !== 'avoid') {
      worstRisk = 'caution';
      maxSeverity = Math.max(maxSeverity, injury.severity);
      reasons.push(`Use caution (${INJURY_LABELS[injury.area] || injury.area})`);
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
 * Cancel-workout confirmation. Rendered from BOTH page branches (empty and
 * populated) — previously it only existed in the populated branch, so the
 * empty-workout "Cancel workout" button silently did nothing (P0-1).
 */
function CancelWorkoutModal({
  totalCompletedSets,
  isCancelling,
  onKeepGoing,
  onConfirm,
}: {
  totalCompletedSets: number;
  isCancelling: boolean;
  onKeepGoing: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/60"
        onClick={() => !isCancelling && onKeepGoing()}
      />
      <div className="relative w-full max-w-sm mx-4 bg-card rounded-card overflow-hidden shadow-card">
        <div className="p-6 text-center">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-status-bad/20 flex items-center justify-center">
            <svg className="w-7 h-7 text-status-bad" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h3 className="text-headline font-semibold text-ink mb-2">Discard Workout?</h3>
          <p className="text-subhead text-ink-2 mb-6">
            {totalCompletedSets > 0
              ? `You've logged ${totalCompletedSets} set${totalCompletedSets !== 1 ? 's' : ''}. Discarding will delete all progress and can't be undone.`
              : 'This will remove the workout session. You can start fresh later.'}
          </p>
          <div className="flex gap-3">
            <Button
              variant="secondary"
              onClick={onKeepGoing}
              disabled={isCancelling}
              className="flex-1"
            >
              Keep training
            </Button>
            <Button
              variant="danger"
              onClick={onConfirm}
              disabled={isCancelling}
              className="flex-1"
            >
              {isCancelling ? 'Discarding...' : 'Discard workout'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Assemble the location-scoping config the history read uses, from the
 * session's location plus any per-exercise overrides.
 *
 * Returns undefined when nothing is located at all — the legacy
 * cross-location read, unchanged. Note the override check: a session with no
 * location but one pinned exercise still scopes, because that pin is the
 * user telling us this lift's history is its own track.
 */
function buildHistoryScopeOptions(
  sessionLocationId: string | null,
  blockLocations: Record<string, string | null>,
  blocks: Array<{ id: string; exerciseId: string }>,
  scopeByExercise: Map<string, ProgressionScope>
): HistoryScopeOptions | undefined {
  const overrideByExercise = new Map<string, string>();
  for (const block of blocks) {
    const override = blockLocations[block.id];
    if (override) overrideByExercise.set(block.exerciseId, override);
  }

  if (!sessionLocationId && overrideByExercise.size === 0) return undefined;

  return {
    currentLocationId: sessionLocationId,
    confirmedOnly: true,
    scopeForExercise: (id) => scopeByExercise.get(id) ?? 'global',
    locationForExercise: (id) => overrideByExercise.get(id) ?? null,
  };
}

export default function WorkoutPage() {
  useDocumentTitle('Workout');
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const sessionId = params.id as string;
  const fromCreate = searchParams.get('fromCreate') === 'true';
  // A navigate-first start (lib/training/pendingWorkoutStart) may still be
  // writing this session's exercises; the skeleton says which step it's on.
  const pendingBuildStage = usePendingWorkoutBuildStage(sessionId);
  // ...and what it is writing: the first exercise renders from this, usable,
  // until the screen has loaded (instead of a skeleton).
  const { preview: startPreview, earlySet: previewEarlySet } = usePendingWorkoutPreview(sessionId);
  // The preview logs in the lifter's unit, so it needs one it can trust: the
  // hydrated user row (always there after a Home/Train start), else this
  // page's preferences once loaded — never their pre-load 'lb' default.
  const storeUnits = useUserStore((state) => state.user?.preferences.units ?? null);
  const { preferences, updatePreference, isLoading: preferencesLoading } = useUserPreferences();
  const previewUnit = storeUnits ?? (preferencesLoading ? null : preferences.units);
  // Onboarding's "areas to go easy on", prefilled into the check-in at mild.
  const standingCheckInInjuries = useMemo(
    () => standingAreasToCheckInInjuries(preferences.injuryAreas ?? []),
    [preferences.injuryAreas]
  );
  const showBeginnerTips = useEducationStore((state) => state.showBeginnerTips);
  // Beginner mode: no weekly-volume strip (Settings → Preferences).
  const beginnerMode = useBeginnerMode();
  const pauseSession = useWorkoutStore((state) => state.pauseSession);
  const resumeSession = useWorkoutStore((state) => state.resumeSession);
  const startWorkoutSession = useWorkoutStore((state) => state.startSession);
  const endWorkoutSession = useWorkoutStore((state) => state.endSession);
  const logSetToStore = useWorkoutStore((state) => state.logSet);
  const updateSetInStore = useWorkoutStore((state) => state.updateSet);
  const deleteSetFromStore = useWorkoutStore((state) => state.deleteSet);
  const setStoreBlockIndex = useWorkoutStore((state) => state.setCurrentBlock);
  const muscleSorenessAsked = useWorkoutStore((state) => state.muscleSorenessAsked);
  const recordSorenessAsked = useWorkoutStore((state) => state.recordSorenessAsked);
  const stabilizerWarningsState = useWorkoutStore((state) => state.stabilizerWarnings);
  const recordStabilizerWarningShown = useWorkoutStore((state) => state.recordStabilizerWarningShown);
  const recordStabilizerWarningResponse = useWorkoutStore((state) => state.recordStabilizerWarningResponse);
  const warmupClockStartedAt = useWorkoutStore((state) =>
    state.warmupClockStart?.sessionId === sessionId ? state.warmupClockStart.at : null
  );
  const markWarmupClockStart = useWorkoutStore((state) => state.markWarmupClockStart);

  // Recovery model inputs for the soreness-answer learning step: the shared
  // completed-session history (same React Query cache as the readiness sheet)
  // plus the per-muscle learned multipliers. `recoveryNow` is stamped once so
  // the model status at ask time is stable within the session.
  const [recoveryNow] = useState(() => new Date());
  const { sessions: recoveryHistorySessions } = useRecoveryHistory(recoveryNow, true);
  const { multipliers: recoveryMultipliers, applySorenessAdjustment } = useRecoveryMultipliers();
  // PLANNED per-muscle weekly frequency from the active mesocycle — the
  // session-capacity denominator for the recovery dose model. Never derived
  // from observed training history (see services/plannedFrequency).
  const { plannedSessionsPerWeekByMuscle } = usePlannedFrequency();

  // Toast notifications. One at a time on the workout screen (UX panel:
  // stacked toasts and bars covered the logger): a new toast replaces the
  // current one, an error is never replaced by a non-error. The Undo toast's
  // action rides its own item, so a replaced toast can't run a stale Undo.
  const { toasts, dismissToast, showError, showSuccess, showInfo, addToast } = useToasts({ mode: 'single' });

  // Live PR celebration (confetti overlay) — set when a just-logged set beats
  // the exercise's record (services/livePrDetector), cleared on dismiss.
  const [prCelebration, setPrCelebration] = useState<PRCelebrationData | null>(null);

  // --- Offline outbox state (P0-2) ---------------------------------------
  // Per-set write status drives the glyphs on completed set rows; outboxSize
  // powers the offline banner's "N sets queued".
  const [setSync, setSetSync] = useState<Record<string, SetSyncStatus>>({});
  const [isOnline, setIsOnline] = useState(true);
  const [outboxSize, setOutboxSize] = useState(0);
  // Queued set writes the SERVER refused and the outbox has parked: still on
  // this phone, not on the server, and not going to get there by waiting.
  const [failedSyncCount, setFailedSyncCount] = useState(0);

  // Banner copy says "N sets queued" — count queued set INSERTS only, not
  // queued finish/feedback entries left over from a previously finished
  // offline workout, nor queued edits/deletes of sets that are already synced.
  const applyOutboxCounts = useCallback((entries: OutboxEntry[]) => {
    const setEntries = entries.filter((e) => e.table === 'set_logs');
    setOutboxSize(
      setEntries.filter((e) => (e.op ?? 'insert') === 'insert' && !e.parked).length
    );
    setFailedSyncCount(setEntries.filter((e) => e.parked).length);
  }, []);

  const refreshOutboxCount = useCallback(() => {
    void listOutbox().then(applyOutboxCounts).catch(() => {});
  }, [applyOutboxCounts]);

  // Derive per-set statuses from the outbox itself. This is the source of
  // truth no matter WHICH listener's flush drained the queue (the dashboard
  // layout also flushes on 'online'): a set with a write waiting in the
  // outbox -> queued; one whose write the server refused (parked) -> failed;
  // a set we marked queued/failed that left the outbox -> saved. That last
  // step is honest because the flush never throws a set_logs entry away: an
  // entry leaves the queue only by being written (or by the user deleting the
  // set). 'saving' entries with an in-flight insert are left for that
  // insert's continuation to settle — with write-ahead they ARE in the outbox
  // while the insert is on the wire, and must not flash "queued".
  const reconcileSetSync = useCallback(async () => {
    try {
      const entries = await listOutbox();
      applyOutboxCounts(entries);
      const pending = new Map<string, SetSyncStatus>();
      for (const entry of entries) {
        if (entry.op === 'delete') continue;
        const setId = setIdForOutboxEntry(entry);
        if (!setId) continue;
        if (entry.parked) pending.set(setId, 'failed');
        else if (!pending.has(setId)) pending.set(setId, 'queued');
      }
      setSetSync(prev => {
        let changed = false;
        const next = { ...prev };
        for (const [id, status] of Array.from(pending.entries())) {
          if (prev[id] === 'saving') continue;
          if (prev[id] !== status) {
            next[id] = status;
            changed = true;
          }
        }
        for (const [id, status] of Object.entries(prev)) {
          if (!pending.has(id) && (status === 'queued' || status === 'failed')) {
            next[id] = 'saved';
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    } catch {
      // Outbox unavailable — leave statuses as they are.
    }
  }, [applyOutboxCounts]);

  // A queued target-sets patch the server REJECTED (RLS/constraint — the
  // write reached the database and was refused, not a connectivity blip)
  // must not keep steering the UI: stop retrying it, put the block back on
  // the server's authoritative target, and say so.
  const reconcileRejectedTargetSets = useCallback(async (rejectedIds: string[]) => {
    const blockIds = rejectedIds
      .filter((id) => id.startsWith('block-target-sets:'))
      .map((id) => id.slice('block-target-sets:'.length));
    if (blockIds.length === 0) return;
    for (const blockId of blockIds) {
      void removeQueuedSet(`block-target-sets:${blockId}`);
    }
    try {
      const supabase = createUntypedClient();
      const { data } = await supabase
        .from('exercise_blocks')
        .select('id, target_sets')
        .in('id', blockIds);
      const rows = (data ?? []) as Array<{ id: string; target_sets: number }>;
      if (rows.length > 0) {
        const serverTargets = new Map(rows.map((r) => [r.id, r.target_sets]));
        setBlocks((prev) =>
          prev.map((b) => {
            const serverTarget = serverTargets.get(b.id);
            return serverTarget !== undefined && serverTarget !== b.targetSets
              ? { ...b, targetSets: serverTarget }
              : b;
          })
        );
      }
    } catch {
      // Refetch failed — the next full page load reconciles from the DB.
    }
    showError('Could not update sets — reverted to the saved plan');
  }, [showError]);

  // Flush queued sets whenever connectivity returns (and once on mount, in
  // case the app reopened online with a non-empty queue). A slow poll keeps
  // the glyphs honest even if the browser never fires 'online' events.
  useEffect(() => {
    setIsOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    refreshOutboxCount();

    const flush = () => {
      const supabase = createUntypedClient();
      void flushSetOutbox(supabase).then((result) => {
        void reconcileSetSync();
        void reconcileRejectedTargetSets(result.rejectedIds);
      });
    };
    // Parked writes (refused by the server) are not retried by the poll, but
    // a fresh page load or a reconnect is a reason to ask again — the refusal
    // may have been a signed-out session or a migration that has since landed.
    const flushIncludingParked = () => {
      void unparkOutboxEntries().catch(() => 0).then(flush);
    };

    const handleOnline = () => { setIsOnline(true); flushIncludingParked(); };
    const handleOffline = () => { setIsOnline(false); void reconcileSetSync(); };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    if (typeof navigator === 'undefined' || navigator.onLine) flushIncludingParked();

    const poll = setInterval(() => {
      void reconcileSetSync();
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void outboxCount().then(n => { if (n > 0) flush(); });
      }
    }, 5000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(poll);
    };
  }, [refreshOutboxCount, reconcileSetSync, reconcileRejectedTargetSets]);

  /** "Retry" on the could-not-sync banner: put refused writes back in line. */
  const retryFailedSync = useCallback(() => {
    void unparkOutboxEntries()
      .catch(() => 0)
      .then(() => flushSetOutbox(createUntypedClient()))
      .then((result) => {
        void reconcileSetSync();
        void reconcileRejectedTargetSets(result.rejectedIds);
      })
      .catch(() => {});
  }, [reconcileSetSync, reconcileRejectedTargetSets]);

  // Delete confirmation modal state for header row delete button
  const [deleteConfirmBlock, setDeleteConfirmBlock] = useState<{ id: string; name: string } | null>(null);

  const [phase, setPhase] = useState<WorkoutPhase>('loading');
  const [isFirstWorkout, setIsFirstWorkout] = useState(false);
  // The user whose first-ever working set this session holds (no completed
  // workout yet): keys the shown-once FirstSetGuide. Null = no guide.
  const [firstSetGuideUserId, setFirstSetGuideUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<WorkoutSession | null>(null);
  const [blocks, setBlocks] = useState<ExerciseBlockWithExercise[]>([]);
  const [currentBlockIndex, setCurrentBlockIndex] = useState(0);
  const [completedSets, setCompletedSets] = useState<SetLog[]>([]);
  // The sets as of the latest render — and, between a handler's state update
  // and the render that applies it, as of that update (handlers that change
  // the list write it here too). Anything that must be computed NOW from the
  // current sets and then handed to an async write reads this: a value
  // captured inside a `setCompletedSets` updater is not available until React
  // runs the updater, which on this page (re-rendered every second by the
  // workout/rest timers) is normally the NEXT render, not the current line.
  const completedSetsRef = useRef<SetLog[]>(completedSets);
  completedSetsRef.current = completedSets;
  const [currentSetNumber, setCurrentSetNumber] = useState(1);
  // An in-flight delete's renumbering UPDATEs, if any. A set logged while they
  // are still on the wire would probe max(set_number) and see the PRE-compaction
  // numbering, handing itself a number past the end of the block — re-opening
  // the gap the delete just closed. Null whenever no delete is outstanding.
  const pendingSetRenumberRef = useRef<Promise<void> | null>(null);
  const [showRestTimer, setShowRestTimer] = useState(false);
  const [restTimerDuration, setRestTimerDuration] = useState<number | null>(null); // Custom rest time (for warmups)
  // Why the running rest isn't the plain stored prescription (effort
  // extension / default fallback, from services/restPrescription) — rendered
  // in the rest bar. Null = stock rest, nothing to explain.
  const [restAdjustmentNote, setRestAdjustmentNote] = useState<string | null>(null);
  // Live next-set suggestion reported by the current ExerciseCard's banner
  // (e.g. "60 kg × 7"). The sticky rest bar prefers this over the block's
  // planned target, which goes stale as soon as the suggestion moves.
  const [activeSuggestionLabel, setActiveSuggestionLabel] = useState<string | null>(null);
  // Blocks the user skipped for this session ("Skip today" on an up-next row).
  // Mirrors exercise_blocks.skipped_at; excluded from progress, summary
  // aggregates, and progression/feedback derivations.
  const [skippedBlockIds, setSkippedBlockIds] = useState<Set<string>>(new Set());
  // Ad-hoc workout that matches the mesocycle's next pending session: armed
  // by the summary-phase check, prompts after Finish to count the workout
  // toward the plan (sets mesocycle_id — never claimed silently).
  const [claimCandidate, setClaimCandidate] = useState<{ mesocycleId: string; dayName: string } | null>(null);
  const [showClaimPrompt, setShowClaimPrompt] = useState(false);
  // Session RPE from the submitted summary, kept for the claim path's
  // post-session meso updates (the summary data is gone once the prompt shows).
  const [submittedSessionRpe, setSubmittedSessionRpe] = useState<number | null>(null);
  // Session-local readiness banner state: dismissed hides the strip only;
  // "Train as planned" additionally zeroes the modulation passed down.
  const [readinessBannerDismissed, setReadinessBannerDismissed] = useState(false);
  const [readinessOverridden, setReadinessOverridden] = useState(false);
  const [exerciseHistories, setExerciseHistories] = useState<Record<string, ExerciseHistoryData>>({});
  // Sleep behind each exercise's "Last workout" block: the night that preceded
  // that session (services/sessionContext picks it), fetched by exact local day
  // because a last session can be months old — no trailing window covers it.
  const lastSessionSleepDays = useMemo(
    () =>
      Object.values(exerciseHistories)
        .map((h) => sleepDayForSession(h.lastWorkoutStartedAt || h.lastWorkoutDate))
        .filter((day): day is string => !!day),
    [exerciseHistories]
  );
  const sleepByLastSessionDay = useSleepForDays(lastSessionSleepDays);
  const sleepByExerciseId = useMemo(() => {
    const byExercise: Record<string, SleepLogEntry | null> = {};
    for (const [exerciseId, history] of Object.entries(exerciseHistories)) {
      const day = sleepDayForSession(history.lastWorkoutStartedAt || history.lastWorkoutDate);
      byExercise[exerciseId] = day ? sleepByLastSessionDay[day] ?? null : null;
    }
    return byExercise;
  }, [exerciseHistories, sleepByLastSessionDay]);
  // Does this user log sleep at all? Only then is a missing night worth saying
  // out loud on the card. Inferred from the nights we just looked up rather
  // than a second query — a user who logs sleep will have logged at least one
  // of the nights before today's exercises' last sessions.
  const sleepLoggingActive = Object.keys(sleepByLastSessionDay).length > 0;
  // Cross-exercise strength summary for cold-start transfer estimation
  // (a never-trained exercise seeds from a related exercise's logged e1RM).
  const [transferCandidates, setTransferCandidates] = useState<TransferCandidate[]>([]);
  // Per-session performance snapshots per exercise (plateau detection input)
  const [performanceSnapshots, setPerformanceSnapshots] = useState<Record<string, ExercisePerformanceSnapshot[]>>({});
  // Per-exercise user-marked "different equipment" session dates — explicit
  // trend-segment boundaries the card's plateau/pace analyzers must honor
  // even when the shift is below the 25% detection heuristic.
  const [equipmentBoundaries, setEquipmentBoundaries] = useState<Record<string, string[]>>({});
  // Per-exercise session summaries for the stall / load-appropriateness
  // detectors (services/progressionHealth) — snapshot-independent so
  // rep_total exercises (no estimable e1RM) are covered too.
  const [progressionHealthSessions, setProgressionHealthSessions] = useState<Record<string, ProgressionHealthSession[]>>({});
  const [allCollapsed, setAllCollapsed] = useState(false);
  const [collapsedBlocks, setCollapsedBlocks] = useState<Set<string>>(new Set());
  
  // Drag reorder state for exercises
  const [draggedBlockIndex, setDraggedBlockIndex] = useState<number | null>(null);
  // Identity of the block under the finger. The floating preview renders from
  // this, never from blocks[draggedBlockIndex] — an index re-resolves to a
  // different exercise the instant the list reorders, which made the preview
  // flash the displaced exercise on drop.
  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [dragOverBlockIndex, setDragOverBlockIndex] = useState<number | null>(null);
  const [isDraggingBlock, setIsDraggingBlock] = useState(false);
  // Mirrors isDraggingBlock for the document listeners, and doubles as the
  // drop latch (written synchronously on drag start / drop).
  const isDraggingBlockRef = useRef(isDraggingBlock);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const preCollapseStateRef = useRef<{ allCollapsed: boolean; collapsedBlocks: Set<string> } | null>(null);
  // Latest blocks, for drag handlers that must not take `blocks` as a dep
  // (their identity is captured by the grip's latest-ref wrappers).
  const blocksRef = useRef<ExerciseBlockWithExercise[]>(blocks);
  blocksRef.current = blocks;

  // Focus mode: keep only the current exercise expanded so you see just the
  // sets you're working on. Re-focuses when you advance to the next exercise;
  // manual per-card toggles between advances are preserved until the next move.
  useEffect(() => {
    if (blocks.length === 0) return;
    const currentId = blocks[currentBlockIndex]?.id;
    if (!currentId) return;
    setCollapsedBlocks(new Set(blocks.filter((b) => b.id !== currentId).map((b) => b.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBlockIndex, blocks.length]);

  // Floating drag preview state
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const [dragTouchOffset, setDragTouchOffset] = useState<number>(0); // Offset from touch point to top of element
  const [draggedBlockRect, setDraggedBlockRect] = useState<DOMRect | null>(null);
  const draggedBlockRef = useRef<HTMLDivElement | null>(null);
  const exerciseListRef = useRef<HTMLDivElement | null>(null);
  const dragTouchOffsetRef = useRef<number>(0);
  
  // Add exercise modal state
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [availableExercises, setAvailableExercises] = useState<AvailableExercise[]>([]);
  const [frequentExerciseIds, setFrequentExerciseIds] = useState<Map<string, number>>(new Map());
  const [lastDoneExercises, setLastDoneExercises] = useState<Map<string, Date>>(new Map());
  const [favoriteExerciseIds, setFavoriteExerciseIds] = useState<Set<string>>(new Set());
  const [exerciseSearch, setExerciseSearch] = useState('');
  const [selectedMuscle, setSelectedMuscle] = useState<string>('');
  const [isAddingExercise, setIsAddingExercise] = useState(false);
  // Empty-state "Copy last workout instead" action
  const [isCopyingLastWorkout, setIsCopyingLastWorkout] = useState(false);
  const [selectedMuscleFilter, setSelectedMuscleFilter] = useState<string | null>(null);
  // Equipment-class filter: second, orthogonal axis (multi-select union, ANDs
  // with muscle). Lives in the page so it outlives the modal like muscle does.
  const [selectedEquipmentGroups, setSelectedEquipmentGroups] = useState<string[]>([]);
  const toggleEquipmentGroup = useCallback((group: string) => {
    setSelectedEquipmentGroups(prev =>
      prev.includes(group) ? prev.filter(g => g !== group) : [...prev, group]
    );
  }, []);
  const [showMuscleDropdown, setShowMuscleDropdown] = useState(false);
  const [selectedExercisesToAdd, setSelectedExercisesToAdd] = useState<AvailableExercise[]>([]);
  // Setup flow: when set, the add-exercise picker adds to the draft PLAN
  // (via this callback) instead of inserting blocks into the session.
  const planAddRef = useRef<((exerciseIds: string[]) => void) | null>(null);
  const [exerciseSortOption, setExerciseSortOption] = useState<'frequency' | 'name' | 'recent'>('frequency');
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  // When false, the picker collapses the long tail of rarely-used exercises
  // behind a "Show all" toggle (the default-visible set is staples + exercises
  // the user has actually performed). Always expanded while searching.
  const [showAllExercises, setShowAllExercises] = useState(false);

  // Location filter state
  const [gymLocations, setGymLocations] = useState<GymLocation[]>([]);
  const [selectedLocationFilter, setSelectedLocationFilter] = useState<string | null>(null);
  // The location THIS session was started at (workout_sessions.location_id).
  // Stamped on every set logged here and used to scope local-scope exercise
  // history for calibration. Null = legacy/unknown session.
  const [sessionLocationId, setSessionLocationId] = useState<string | null>(null);
  // Per-exercise location overrides (exercise_blocks.location_id), keyed by
  // block id. A block absent from this map, or mapped to null, follows the
  // session — "which gym" and "which machine" are different questions, and a
  // gym with two hip adduction machines needs the second one.
  const [blockLocations, setBlockLocations] = useState<Record<string, string | null>>({});
  // Which location the picker sheet is currently editing (null = closed).
  const [locationPickerTarget, setLocationPickerTarget] = useState<
    { kind: 'session' } | { kind: 'exercise'; blockId: string } | null
  >(null);
  // Everything needed to recompute exercise history when a location changes
  // mid-session. The history ROWS never change (they're all this user's past
  // sets, fetched once at load); only which of them count as "this machine's
  // track" does — so a location change re-scopes in memory rather than
  // re-querying.
  const historyScopeSourceRef = useRef<{
    blocks: HistoryBlockRow[];
    scopeByExercise: Map<string, ProgressionScope>;
    modalityByExercise: Record<string, ExerciseType | undefined>;
  } | null>(null);
  // Exercises added AFTER load fetch their history individually (already
  // computed, not raw rows), so they aren't in the ref above and can't be
  // re-scoped from it. Their inputs are kept here so a location change
  // refetches them instead of dropping their cards' history.
  const historyRevisionRef = useRef(0);
  const midSessionHistoryRef = useRef<
    Map<string, { scope: ProgressionScope; exerciseType: ExerciseType | undefined; userId: string }>
  >(new Map());
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);
  // Blocklist of equipment_types ids the selected location lacks; consumed by
  // the shared fail-closed equipment filter (picker, swaps, injury adjuster).
  const [locationUnavailableEquipmentIds, setLocationUnavailableEquipmentIds] = useState<string[]>([]);
  const [unavailableExerciseIds, setUnavailableExerciseIds] = useState<Set<string>>(new Set());

  // Share workout modal state
  const [showShareModal, setShowShareModal] = useState(false);
  
  // Custom exercise creation state
  const [showCustomExercise, setShowCustomExercise] = useState(false);
  // When set, the custom-exercise modal was opened from a swap flow: on save,
  // the new exercise replaces this block instead of being added to the workout.
  const [customSwapBlockId, setCustomSwapBlockId] = useState<string | null>(null);
  // Pre-filled name when creating a custom exercise from a swap search
  const [customSwapInitialName, setCustomSwapInitialName] = useState('');
  
  // Coach message state
  const [showCoachMessage, setShowCoachMessage] = useState(true);
  const [coachMessage, setCoachMessage] = useState<ReturnType<typeof generateCoachMessage> | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileForWeights | null>(null);

  // P1-3 recalc banner (detection A). Dormant until the set_logs.edited_at
  // migration is applied — the detection query returns nothing without it.
  const [staleTargetChanges, setStaleTargetChanges] = useState<RecalcChange[]>([]);
  const [staleTargetCount, setStaleTargetCount] = useState(0);
  const [recalcDismissed, setRecalcDismissed] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);

  const [aiCoachNotes, setAiCoachNotes] = useState<string | null>(null);
  const [isLoadingAiNotes, setIsLoadingAiNotes] = useState(false);
  const [aiCoachNotesEnabled, setAiCoachNotesEnabled] = useState(false);
  
  // Store AI context for regenerating notes when injuries change
  const [aiNotesContext, setAiNotesContext] = useState<{
    exercises: WorkoutCoachNotesInput['exercises'];
    workoutType: string;
    weekInMesocycle?: number;
    mesocycleName?: string;
    totalWeeks?: number;
  } | null>(null);
  
  // Injury report modal state
  const [showInjuryModal, setShowInjuryModal] = useState(false);
  const [showReadinessModal, setShowReadinessModal] = useState(false);
  // In-workout Muscle Readiness sheet (volume + recovery). Separate from the
  // pre-workout readiness CHECK-IN above.
  const [showMuscleReadinessSheet, setShowMuscleReadinessSheet] = useState(false);
  // Per-muscle "previous session" lookup for the soreness asks (check-in rows
  // AND the inline exercise-card chips): muscles on today's menu that a
  // completed session trained in the last 5 days. Muscles idle longer have
  // nothing to be sore from and are never asked.
  const [recentMuscleSessions, setRecentMuscleSessions] = useState<
    Partial<Record<StandardMuscleGroup, RecentMuscleSession>>
  >({});
  // Joint pain events per exercise over the trailing 6 weeks (pattern notice).
  const [painEventsByExercise, setPainEventsByExercise] = useState<
    Record<string, ExercisePainEvent[]>
  >({});
  // Bumps when a pain notice is dismissed so the memoized notices recompute.
  const [painNoticeDismissTick, setPainNoticeDismissTick] = useState(0);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showPlateCalculator, setShowPlateCalculator] = useState(false);
  const [plateCalculatorWeight, setPlateCalculatorWeight] = useState<number | undefined>(undefined);
  // Block the calculator was opened from (null = header tools menu → current block).
  const [plateCalculatorBlockId, setPlateCalculatorBlockId] = useState<string | null>(null);
  // "Save as template" (header ⋮): captures this session's exercises as a
  // reusable workout_template. Purely additive — no session state changes.
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [temporaryInjuries, setTemporaryInjuries] = useState<{ area: string; severity: 1 | 2 | 3 }[]>([]);
  // The fixed bottom stack (toast · rest timer · pinned Log set). When it
  // grows — the "Set N logged · Undo" toast arriving — the active logger is
  // scrolled clear of it instead of sitting under it for the toast's 5 s.
  const bottomChromeRef = useKeepLoggerClearOfBottomChrome();
  const [userGoal, setUserGoal] = useState<'bulk' | 'cut' | 'recomp' | 'maintain' | undefined>(undefined);
  const [selectedInjuryArea, setSelectedInjuryArea] = useState<string>('');
  const [selectedInjurySeverity, setSelectedInjurySeverity] = useState<1 | 2 | 3>(1);
  
  // Today's nutrition for pre-workout check-in
  const [todayNutrition, setTodayNutrition] = useState<{
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    targetCalories?: number;
    targetProtein?: number;
  } | null>(null);
  
  // Today's daily check-in and weight for pre-filling pre-workout check-in
  const [todayCheckInData, setTodayCheckInData] = useState<{
    sleepHours?: number | null;
    sleepQuality?: Rating | null;
    stressLevel?: Rating | null;
    focusRating?: Rating | null;
    libidoRating?: Rating | null;
    bodyweightKg?: number | null;
  } | null>(null);

  // Most recent weigh-in (today's if there is one, otherwise the last one on
  // record). Used for bodyweight-exercise load math — see currentBodyweightKg.
  const [latestBodyweightKg, setLatestBodyweightKg] = useState<number | null>(null);

  // State for showing swap modal for a specific exercise due to injury
  const [showSwapForInjury, setShowSwapForInjury] = useState<string | null>(null);
  const [showPageLevelSwapModal, setShowPageLevelSwapModal] = useState(false);
  const [temporarySwap, setTemporarySwap] = useState(false);
  const [swapTargetBlockId, setSwapTargetBlockId] = useState<string | null>(null);
  const [swapSearchQuery, setSwapSearchQuery] = useState('');
  
  // State for exercise details modal
  const [selectedExerciseForDetails, setSelectedExerciseForDetails] = useState<Exercise | null>(null);
  // 'about' when opened from the card's "How to do it" link (form guide);
  // undefined = the modal's own history-based default tab.
  const [detailsInitialTab, setDetailsInitialTab] = useState<'about' | undefined>(undefined);
  
  // Cancel workout modal state
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  // Per-muscle pump/workload answers from the finish popup, captured when the
  // user confirms "Finish workout". Rides into the summary's submit payload
  // (session_muscle_feedback) via initialMuscleRatings.
  const [finishMuscleRatings, setFinishMuscleRatings] = useState<MuscleFeedbackRatings>({});
  // Duration + completion timestamp frozen once when the user hits Finish, so
  // the summary shows a fixed value (excludes paused time) instead of a clock
  // that keeps ticking, and the SAME number is persisted with the completion.
  const [finishSnapshot, setFinishSnapshot] = useState<{
    durationSeconds: number;
    completedAt: string;
  } | null>(null);

  // Dropset chain state - tracks pending drops after a main set
  const [pendingDropset, setPendingDropset] = useState<{
    parentSetId: string;
    parentWeight: number;
    blockId: string;
    dropNumber: number; // 1-indexed: which drop we're on
    totalDrops: number;
  } | null>(null);

  // Sanity check and calibration state
  const [sanityCheckResult, setSanityCheckResult] = useState<SanityCheckResult | null>(null);
  const [calibrationResult, setCalibrationResult] = useState<CalibrationResult | null>(null);
  // Which block the calibration note sits under (the block whose last set
  // produced it).
  const [calibrationBlockId, setCalibrationBlockId] = useState<string | null>(null);
  const [calibrationEngine, setCalibrationEngine] = useState(() => new RPECalibrationEngine());
  // Enhanced Athlete Mode (users.enhanced_athlete_mode): raises the sandbagging
  // threshold and drives the connective-tissue cap note on exercise cards.
  const [enhancedAthleteModeActive, setEnhancedAthleteModeActive] = useState(false);
  // Motion capture (experimental, users.motion_capture_enabled): explicit
  // Start/Stop on the active set row. Calibrations key persistence and the
  // velocity profiles; calibrating a machine lives on the motion page.
  const [motionCaptureEnabled, setMotionCaptureEnabled] = useState(false);
  const [motionRawRetention, setMotionRawRetention] = useState(false);
  const [motionCalibrations, setMotionCalibrations] = useState<MachineCalibration[]>([]);
  // Manual Start/Stop capture on the active set row. A stopped capture is
  // held (pendingMotionRef) until "Log set" attaches it to the logged set;
  // kept captures are keyed by set id for the recommendation line and the
  // history-row Details; the calibration id keys the velocity → estimated-
  // RIR profile lookup.
  const [motionAutoCaptures, setMotionAutoCaptures] = useState<
    Record<string, MotionSheetCapture & { calibrationId: string | null }>
  >({});
  const pendingMotionRef = useRef<{ blockId: string; exerciseId: string; capture: StoppedCapture } | null>(null);
  // Rest started by a capture Stop: when the set is then logged, the
  // effort-modulated rest re-times from the set's real end instead of
  // restarting from zero.
  const motionRestRef = useRef<{ blockId: string; endedAtMs: number } | null>(null);
  // Stop prefills the rep field and, when the capture supports one, the RIR
  // chip (estimateSetRir). Both are prefills: the lifter's values get logged.
  const [motionRepPrefill, setMotionRepPrefill] = useState<
    { blockId: string; nonce: number; reps: number; rir: RepsInTank | null } | null
  >(null);
  // Set below, once the rest timer exists; the capture hook calls it on the
  // safety auto-stop.
  const motionStoppedRef = useRef<(capture: StoppedCapture) => void>(() => {});
  const calibrationEngineRef = useRef<RPECalibrationEngine>(calibrationEngine);
  const [amrapSuggestion, setAmrapSuggestion] = useState<{
    exerciseName: string;
    blockId: string;
    setNumber: number;
  } | null>(null);
  // Track which block the user accepted AMRAP for (persists after banner dismissed)
  const [amrapAcceptedBlockId, setAmrapAcceptedBlockId] = useState<string | null>(null);
  // Track all calibration results for this session (for summary display)
  const [sessionCalibrations, setSessionCalibrations] = useState<Array<CalibrationResult & { exerciseId?: string; weightKg: number; setLogId?: string }>>([]);

  // Keep ref in sync with state
  useEffect(() => {
    calibrationEngineRef.current = calibrationEngine;
  }, [calibrationEngine]);

  // Idle workout prompt: detect when user has been inactive for 20+ minutes
  // and show a non-blocking "Still training?" prompt. Uses the same threshold
  // as abandoned-session backdating at finish (#662).
  const lastSetTimestamp = completedSets.length > 0
    ? completedSets.reduce((latest, set) => 
        set.loggedAt > latest ? set.loggedAt : latest, 
        completedSets[0].loggedAt
      )
    : null;
  const idlePrompt = useIdleWorkoutPrompt(
    lastSetTimestamp,
    phase === 'workout' && !showFinishConfirm
  );

  // Screen wake lock: keep the screen awake during active workout sessions
  // (released automatically when phase changes from 'workout' or on unmount)
  useScreenWakeLock(phase === 'workout');

  const currentBlock = blocks[currentBlockIndex];
  const currentExercise = currentBlock?.exercise;
  const currentBlockSets = completedSets.filter(s => s.exerciseBlockId === currentBlock?.id);

  // ---- Motion capture: manual Start/Stop in-workout capture (experimental)
  const motionCapture = useMotionSetCapture(motionCaptureEnabled, (capture) =>
    motionStoppedRef.current(capture)
  );

  // Learned failure-velocity profiles (velocity → estimated RIR) for this
  // user's calibrations. Empty until enough RIR-labeled captures exist.
  const velocityRirProfiles = useVelocityRirProfiles(
    session?.userId ?? null,
    motionCalibrations
  );

  // Moving to another exercise abandons an in-flight or unattached capture.
  useEffect(() => {
    motionCapture.cancel();
    pendingMotionRef.current = null;
    setMotionRepPrefill(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentBlockIndex]);

  // Silent persistence of an auto capture: requires a machine calibration
  // for the exercise (the persisted schema does); without one the capture
  // stays in-memory for this session's Observations display only.
  const persistAutoCapture = useCallback(
    async (
      setId: string,
      exerciseId: string,
      samples: ImuSample[],
      analysis: CaptureAnalysis,
      cleaned: CleanedCapture
    ) => {
      try {
        const calibration = motionCalibrations.find((c) => c.exerciseId === exerciseId);
        if (!calibration || !session) return;
        const persistResult = processMotionSamples({
          samples,
          pivotAxis: calibration.derivedPivotAxis,
          gravityRefBottom: calibration.gravityRefStart,
          mountRadiusMm: calibration.mountRadius_mm,
        });
        const capture: MotionCapture = {
          id: crypto.randomUUID(),
          setId,
          calibrationId: calibration.id,
          side: 'right',
          startedAt: new Date(Date.now() - analysis.durationMs).toISOString(),
          durationMs: persistResult.durationMs,
          sampleRateHz_mean: persistResult.sampleRateHzMean,
          sampleRateHz_stddev: persistResult.sampleRateHzStddev,
          droppedSampleCount: persistResult.droppedSampleCount,
          clipDetected: persistResult.clipDetected,
          reps: persistResult.reps,
          qualityFlags: persistResult.qualityFlags,
          analysisMetrics: {
            pc1VarianceShare: analysis.pc1VarianceShare,
            pc1GravityAngleDeg: analysis.pc1GravityAngleDeg,
            reps: analysis.reps.map((r) => ({
              index: r.index,
              romDeg: r.romConcentricDeg,
              meanConcentricW_radps: r.meanWConcentric,
              peakConcentricW_radps: r.peakW,
              bottomDwellMs: r.bottomDwellMs,
              turnaroundPeakAccel_radps2: r.turnaroundPeakAccelRadps2,
            })),
            // The cleaned snapshot lets a reload coach this set without raw.
            cleaningVersion: CLEANING_VERSION,
            cleaned,
          },
          priorObservationsViewedThisSession: observationsViewedThisSession(session.id),
          provenance: MOTION_PROVENANCE,
          schemaVersion: MOTION_SCHEMA_VERSION,
        };
        const supabase = createUntypedClient();
        await saveMotionCapture(supabase, capture, session.userId);
        if (motionRawRetention) {
          await saveRawBufferIfAllowed(supabase, {
            captureId: capture.id,
            userId: session.userId,
            workoutSessionId: session.id,
            samples,
          });
        }
      } catch (err) {
        // Auto-capture is a silent side channel: persistence failures are
        // logged, never surfaced mid-workout.
        console.warn('[motion] auto-capture persist skipped:', err);
      }
    },
    [motionCalibrations, session, motionRawRetention]
  );

  // Abandon any recording and any stopped-but-unattached capture. Used by
  // the warmup paths: warmup motion must never attach to a working set.
  const discardMotionCapture = useCallback(() => {
    motionCapture.cancel();
    pendingMotionRef.current = null;
    motionRestRef.current = null;
  }, [motionCapture]);

  // "Log set" attaches the stopped capture to the logged set (stopping a
  // still-running one first). Saved whatever its confidence — gating only
  // decides what is SHOWN, against the logged rep count, at render.
  // Deferred a tick so persistence never adds latency to the set-log tap.
  const collectMotionForSet = useCallback(
    (setId: string, exerciseId: string) => {
      let pending = pendingMotionRef.current;
      pendingMotionRef.current = null;
      if (motionCapture.status === 'recording') {
        const capture = motionCapture.stop();
        if (capture) pending = { blockId: '', exerciseId, capture };
      }
      setMotionRepPrefill(null);
      if (!pending || pending.exerciseId !== exerciseId) return;
      const { capture } = pending;
      if (capture.cleaned.reps.length === 0) return;
      const cleaningLog = describeCleaning(capture.cleaned);
      if (cleaningLog.length > 0) {
        // eslint-disable-next-line no-console -- deliberate: rep cleaning logs what it set aside and why
        console.info('[motion] rep cleaning:', cleaningLog);
      }
      setTimeout(() => {
        const calibrationId =
          motionCalibrations.find((c) => c.exerciseId === exerciseId)?.id ?? null;
        setMotionAutoCaptures((prev) => ({
          ...prev,
          [setId]: { analysis: capture.analysis, cleaned: capture.cleaned, metrics: null, calibrationId },
        }));
        void persistAutoCapture(setId, exerciseId, capture.samples, capture.analysis, capture.cleaned);
      }, 0);
    },
    [motionCapture, persistAutoCapture, motionCalibrations]
  );

  // Captures this page doesn't hold in memory: this session's persisted
  // ones (after a reload — reprocessed from raw, restored from the cleaning
  // snapshot, or legacy/uncoached) and last session's clean reps.
  const motionHistory = useMotionCaptureHistory({
    enabled: motionCaptureEnabled,
    userId: session?.userId ?? null,
    sessionId: session?.id ?? null,
    sessionStartedAt: session?.startedAt ?? null,
    setIds: useMemo(
      () => completedSets.filter((s) => !s.isWarmup && s.setType !== 'warmup').map((s) => s.id),
      [completedSets]
    ),
    calibrationIds: useMemo(() => motionCalibrations.map((c) => c.id), [motionCalibrations]),
  });
  const allMotionCaptures = useMemo(() => {
    const out: Record<string, MotionSheetCapture & { calibrationId: string | null }> = {};
    for (const [setId, c] of Object.entries(motionHistory.bySetId)) {
      out[setId] = { analysis: c.analysis, cleaned: c.cleaned, metrics: c.metrics, calibrationId: c.calibrationId };
    }
    return { ...out, ...motionAutoCaptures };
  }, [motionHistory.bySetId, motionAutoCaptures]);

  // Coach feedback per logged working set. Gated on a logged effort — RIR
  // chip or RPE (logged effort is the label for the velocity → RIR fit;
  // showing metrics before it is entered contaminates it). History: the
  // same set number last session (same calibration; the coach itself
  // requires the same load). In-session "vs last set" is deliberately not
  // used — fatigue alone makes the next set slower.
  const motionCoach = useMemo(() => {
    const out: Record<string, { feedback: CoachFeedback | null; context: CoachContext }> = {};
    for (const set of completedSets) {
      if (set.isWarmup || set.setType === 'warmup') continue;
      const capture = allMotionCaptures[set.id];
      const loggedRir =
        set.feedback?.repsInTank != null
          ? set.feedback.repsInTank
          : set.rpe != null
            ? Math.max(0, rpeToRir(set.rpe))
            : null;
      if (!capture || loggedRir === null) continue;
      // An untouched sensor RIR prefill IS the velocity reading: crossing it
      // against velocity would only ever agree, so the coach gets no RIR.
      const coachRir = set.feedback?.rirSource ? null : loggedRir;
      const block = blocks.find((b) => b.id === set.exerciseBlockId);
      const lastSession = capture.calibrationId
        ? motionHistory.lastSession[capture.calibrationId]?.find((h) => h.setNumber === set.setNumber)
        : undefined;
      const context: CoachContext = {
        loggedReps: getSetReps(set, block?.exercise) ?? 0,
        loggedRir: coachRir,
        weightKg: set.weightKg,
        pausePoint: pausePointForPattern(block?.exercise?.movementPattern, block?.exercise?.pausePoint),
        history: lastSession
          ? {
              source: 'last session',
              weightKg: lastSession.weightKg,
              reps: lastSession.reps,
              setNumber: lastSession.setNumber,
              loggedReps: getSetReps(lastSession.loggedSet, block?.exercise),
              cleaned: lastSession.cleaned,
            }
          : null,
        formatWeight: (kg) => `${convertWeightForDisplay(kg, preferences.units)} ${preferences.units}`,
      };
      out[set.id] = { feedback: capture.cleaned ? buildCoachFeedback(capture.cleaned, context) : null, context };
    }
    return out;
  }, [completedSets, allMotionCaptures, blocks, motionHistory.lastSession, preferences.units]);

  // Card props, memoized per block so unrelated cards don't re-render.
  const motionCardProps = useMemo(() => {
    const sets: Record<
      string,
      Record<string, { tone: 'ok' | 'low' | 'raw'; cue: string | null; zone: EffortZone | null }>
    > = {};
    type Effort = NonNullable<CoachFeedback['effort']>;
    const latest: Record<
      string,
      { setId: string; verdictShort: string | null; effort: Pick<Effort, 'zone' | 'disagreement'> | null }
    > = {};
    for (const set of completedSets) {
      const c = motionCoach[set.id];
      if (!c) continue;
      const tone = !c.feedback ? 'raw' : c.feedback.confidence.confidence === 'ok' ? 'ok' : 'low';
      // effort is null on a low-confidence capture, so no zone, no tint.
      const zone = tone === 'ok' ? c.feedback?.effort?.zone ?? null : null;
      (sets[set.exerciseBlockId] ??= {})[set.id] = { tone, cue: rowCue(c.feedback), zone };
    }
    for (const set of completedSets) {
      if (set.isWarmup || set.setType === 'warmup') continue;
      const fb = motionCoach[set.id]?.feedback;
      // Last working set of the block wins (completedSets is in log order).
      latest[set.exerciseBlockId] = {
        setId: set.id,
        verdictShort: fb?.verdictShort ?? null,
        effort: fb?.effort ? { zone: fb.effort.zone, disagreement: fb.effort.disagreement } : null,
      };
    }
    return { sets, latest };
  }, [completedSets, motionCoach]);

  // The coach sheet for one set (opened from the row's sensor icon / cue).
  const renderMotionSheet = useCallback(
    ({ setId, nextSetCall, onClose }: { setId: string; nextSetCall: string | null; onClose: () => void }) => {
      const set = completedSets.find((s) => s.id === setId);
      const capture = allMotionCaptures[setId];
      const coach = motionCoach[setId];
      if (!set || !capture || !coach) return null;
      const block = blocks.find((b) => b.id === set.exerciseBlockId);
      const profile = capture.calibrationId ? velocityRirProfiles[capture.calibrationId] : undefined;
      const estimate =
        profile && capture.cleaned
          ? estimateRirFromVelocity(
              capture.cleaned.reps.map((r) => ({ index: r.n - 1, meanConcentricW: r.meanW })),
              profile
            )
          : null;
      const weightLabel = `${convertWeightForDisplay(set.weightKg, preferences.units)} ${preferences.units}`;
      return (
        <MotionCoachSheet
          title={`Set ${set.setNumber} · ${weightLabel} × ${formatSetCount(set, block?.exercise)}`}
          exerciseName={block?.exercise?.name ?? 'this exercise'}
          capture={capture}
          coachContext={coach.context}
          nextSetCall={nextSetCall}
          loggedWeightLabel={weightLabel}
          workoutSessionId={session?.id ?? null}
          velocityRirLine={estimate ? buildVelocityRirLine(estimate, coach.context.loggedRir) : null}
          onClose={onClose}
        />
      );
    },
    [completedSets, allMotionCaptures, motionCoach, blocks, velocityRirProfiles, preferences.units, session?.id]
  );

  // Lock-screen Live Activity labels: the exercise being rested from and the
  // set that comes next. Once the block's sets are done, point at the next
  // block's first set instead.
  const currentBlockWorkingDone = currentBlockSets.filter(
    (s) => !s.isWarmup && s.setType !== 'warmup'
  ).length;
  const nextBlockForActivity = blocks[currentBlockIndex + 1];
  const restActivityContext = useMemo(() => {
    if (!currentBlock) return undefined;
    const total = currentBlock.targetSets;
    if (currentBlockWorkingDone < total) {
      return {
        exerciseName: currentBlock.exercise?.name,
        nextSet: `Set ${currentBlockWorkingDone + 1} of ${total}`,
      };
    }
    if (nextBlockForActivity) {
      return {
        exerciseName: nextBlockForActivity.exercise?.name,
        nextSet: `Next up · Set 1 of ${nextBlockForActivity.targetSets}`,
      };
    }
    return { exerciseName: currentBlock.exercise?.name, nextSet: 'Last set done' };
  }, [currentBlock, currentBlockWorkingDone, nextBlockForActivity]);

  // Memoize rest timer options to prevent hook reinitialization
  const restTimerOptions = useMemo(() => ({
    defaultSeconds: restTimerDuration ?? currentBlock?.targetRestSeconds ?? 180,
    autoStart: false,
    onComplete: () => {
      // A finished countdown releases any custom duration (a warmup's short
      // rest used to stick as the hook default, so a dismiss/reset/toggle
      // BEFORE the next working set restarted at e.g. 30s instead of the
      // block's rest).
      setRestTimerDuration(null);
    },
    activityContext: restActivityContext,
  }), [restTimerDuration, currentBlock?.targetRestSeconds, restActivityContext]);

  // Rest timer hook
  const restTimer = useRestTimer(restTimerOptions);

  // First rest of the session carries a one-line "what is this timer" note
  // (RestTimer showIntro) — for everyone, not only beginner mode: the length
  // varies by exercise and the −15s / +15s controls are this app's own, so
  // anyone new to it meets the same question; after the first rest it never
  // shows again this session. Remembered per session id across reloads.
  const restIntroKey = `ht:rest-intro-seen:${sessionId}`;
  const [restIntro, setRestIntro] = useState<'pending' | 'showing' | 'done'>(() => {
    try {
      return typeof window !== 'undefined' && window.sessionStorage.getItem(restIntroKey)
        ? 'done'
        : 'pending';
    } catch {
      return 'pending';
    }
  });
  const restBarShown = showRestTimer && !pendingDropset;
  useEffect(() => {
    if (restBarShown && restIntro === 'pending') {
      setRestIntro('showing');
      try {
        window.sessionStorage.setItem(restIntroKey, '1');
      } catch {
        // Storage unavailable: the note may show again after a reload — harmless.
      }
    } else if (!restBarShown && restIntro === 'showing') {
      setRestIntro('done');
    }
  }, [restBarShown, restIntro, restIntroKey]);

  // Capture Stop (manual or the safety auto-stop): prefill reps (and the
  // RIR chip, when the capture supports an estimate) and start the rest
  // timer NOW, backdated to the set's real end — the lifter
  // doesn't have to confirm the set first. Zero counted reps → discard.
  // Dropset and superset blocks have their own rest choreography, so their
  // rest still starts from "Log set".
  const handleMotionStopped = (capture: StoppedCapture) => {
    const block = currentBlock;
    if (!block) return;
    const reps = capture.cleaned.reps.length;
    if (reps === 0) {
      pendingMotionRef.current = null;
      showInfo('No reps detected — capture discarded.', 3000);
      return;
    }
    pendingMotionRef.current = { blockId: block.id, exerciseId: block.exerciseId, capture };
    const calibrationId = motionCalibrations.find((c) => c.exerciseId === block.exerciseId)?.id;
    const rirEstimate = estimateSetRir(
      capture.cleaned,
      calibrationId ? velocityRirProfiles[calibrationId] ?? null : null
    );
    setMotionRepPrefill({ blockId: block.id, nonce: Date.now(), reps, rir: rirEstimate?.rir ?? null });
    if ((block.dropsetsPerSet ?? 0) > 0 || block.supersetGroupId) return;
    const base = block.targetRestSeconds ?? 180;
    const elapsedS = capture.endedAgoMs / 1000;
    setShowRestTimer(true);
    setRestTimerDuration(null);
    setRestAdjustmentNote(null);
    restTimer.start(Math.max(1, Math.round(base - elapsedS)), { totalSeconds: base });
    motionRestRef.current = { blockId: block.id, endedAtMs: Date.now() - capture.endedAgoMs };
  };
  motionStoppedRef.current = handleMotionStopped;

  // While the on-screen keyboard is up, iOS unpins fixed-bottom elements from
  // the screen edge and lets them float mid-page over content — hide the
  // bottom chrome stack (rest timer + toast) until it dismisses, like
  // BottomNavigation does. The remount re-anchors it at the true bottom.
  const keyboardOpen = useKeyboardOpen();

  // Workout timer hook - tracks total workout duration with pause/resume.
  // Anchored at the FIRST LOGGED SET or FIRST CHECKED WARMUP, whichever came
  // first — not session creation: an empty session has no meaningful elapsed
  // time, so until the user does something the timer sits at 0:00 and a
  // finish snapshots 0 duration. (Repro from the wild: a session left open on
  // the add-exercise bug reopened later reading 1:20:00 with no sets.)
  const timerStartedAt = useMemo(
    () => workoutClockAnchor(completedSets, warmupClockStartedAt),
    [completedSets, warmupClockStartedAt]
  );
  const workoutTimer = useWorkoutTimer({
    sessionId,
    startedAt: timerStartedAt,
  });

  // Helper to get working (non-warmup) sets for a specific block.
  const getSetsForBlock = (blockId: string) => completedSets.filter(s => s.exerciseBlockId === blockId && !s.isWarmup && s.setType !== 'warmup');

  // Clear any stale timer when a DIFFERENT session mounts. Deliberately no
  // unmount cleanup (P0-3): minimizing the workout must leave the persisted
  // countdown running so the Resume pill can show "rest m:ss" and resuming
  // restores the timer mid-count. The mount-time dismiss above still protects
  // a new workout from inheriting an old session's timer — but only when the
  // store points at a different session; a same-session remount (minimize →
  // resume) keeps the countdown.
  useEffect(() => {
    const stored = typeof window !== 'undefined' ? localStorage.getItem('workout_rest_timer_session') : null;
    if (stored !== sessionId) {
      restTimer.dismiss();
      localStorage.setItem('workout_rest_timer_session', sessionId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]); // Only depend on sessionId, not restTimer to avoid loops

  // A finished workout has no next set. Without this, the rest countdown
  // started by the LAST logged set kept running, and its native "Rest
  // Complete — back to your set!" notification fired after the workout was
  // over. Covers the finish flow and opening an already-completed session.
  useEffect(() => {
    if (phase === 'summary') restTimer.dismiss();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]); // restTimer.dismiss changes identity; phase is the trigger

  // If the hook restored a running countdown (minimize -> resume, or app
  // relaunch), surface the sticky timer bar again (P0-3/P0-5).
  useEffect(() => {
    if (restTimer.isRunning) setShowRestTimer(true);
  }, [restTimer.isRunning]);

  // P1-3 recalc detection (detection A). Runs once per session load when the
  // workout hasn't been logged into yet, on planned (target-bearing) blocks.
  // Fully defensive: if set_logs.edited_at doesn't exist (migration not
  // applied), the query errors, we swallow it, and the banner stays hidden.
  useEffect(() => {
    if (phase !== 'workout' || blocks.length === 0 || completedSets.length > 0) return;
    const targetBlocks = blocks.filter((b) => b.targetWeightKg > 0 && b.exercise);
    if (targetBlocks.length === 0) return;
    let cancelled = false;
    (async () => {
      try {
        const supabase = createUntypedClient();
        const exerciseIds = Array.from(new Set(targetBlocks.map((b) => b.exerciseId)));
        // Latest edited_at per exercise across the user's completed-session sets.
        const { data, error } = await supabase
          .from('set_logs')
          .select('edited_at, exercise_blocks!inner(exercise_id, workout_sessions!inner(user_id, state))')
          .not('edited_at', 'is', null)
          .in('exercise_blocks.exercise_id', exerciseIds)
          .eq('exercise_blocks.workout_sessions.state', 'completed');
        if (error || !data || cancelled) return; // column missing / no edits -> dormant
        const latestByExercise: Record<string, string | null> = {};
        for (const row of data as any[]) {
          const exId = row.exercise_blocks?.exercise_id;
          const ea = row.edited_at as string | null;
          if (!exId || !ea) continue;
          if (!latestByExercise[exId] || ea > (latestByExercise[exId] as string)) latestByExercise[exId] = ea;
        }
        const plannedInfos: PlannedTargetBlock[] = targetBlocks.map((b) => ({
          id: b.id,
          exerciseId: b.exerciseId,
          exerciseName: b.exercise.name,
          // Fail-safe: an unknown creation time counts as "now" so the block
          // can never be flagged stale (an epoch-0 fallback made EVERY block
          // look older than any edit, permanently re-triggering the banner).
          createdAt: b.createdAt ?? new Date().toISOString(),
          targetWeightKg: b.targetWeightKg,
        }));
        const stale = findStaleTargetBlocks(plannedInfos, latestByExercise);
        if (stale.length === 0 || cancelled) return;
        const changes = userProfile
          ? computeRecalcChanges(stale, (blk) => estimateBlockTargetKg(blk))
          : [];
        if (cancelled) return;
        setStaleTargetCount(stale.length);
        setStaleTargetChanges(changes);
      } catch {
        // dormant on any failure
      }
    })();
    return () => { cancelled = true; };
    // exerciseHistories included so changes recompute with the corrected E1RM
    // once the per-exercise history finishes loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, blocks, userProfile, exerciseHistories]);

  // Re-run the weight estimate for a stale block against the CORRECTED history.
  // The point of the recalc is to use the edited data, so the exercise's E1RM
  // (recomputed from the corrected sets at load time) is passed as knownE1RM —
  // without it the estimate would be a weak profile-only guess that ignores the
  // very edit that triggered the banner. Uses the calibration path when lifts
  // are calibrated, matching the live suggestion logic.
  const estimateBlockTargetKg = (blk: PlannedTargetBlock): number => {
    const block = blocks.find((b) => b.id === blk.id);
    if (!block || !userProfile?.weightKg || !userProfile?.heightCm) return 0;
    const knownE1RM = exerciseHistories[block.exerciseId]?.estimatedE1RM;
    const repRange = { min: block.targetRepRange[0], max: block.targetRepRange[1] };
    const estimateOpts = {
      transferCandidates,
      targetMeta: {
        primaryMuscle: block.exercise.primaryMuscle,
        movementPattern: block.exercise.movementPattern,
        equipmentRequired: block.exercise.equipmentRequired,
      },
    };
    const rec =
      userProfile.calibratedLifts && userProfile.calibratedLifts.length > 0
        ? quickWeightEstimateWithCalibration(
            block.exercise.name, repRange, block.targetRir,
            userProfile.weightKg, userProfile.heightCm, userProfile.bodyFatPercent,
            userProfile.experience, userProfile.calibratedLifts, userProfile.regionalData,
            preferences.units, knownE1RM, estimateOpts
          )
        : quickWeightEstimate(
            block.exercise.name, repRange, block.targetRir,
            userProfile.weightKg, userProfile.heightCm, userProfile.bodyFatPercent,
            userProfile.experience, userProfile.regionalData, preferences.units, knownE1RM,
            estimateOpts
          );
    if (!rec || rec.confidence === 'find_working_weight' || !rec.recommendedWeight) return 0;
    return inputWeightToKg(rec.recommendedWeight, preferences.units);
  };

  // Apply the recalc (mitigation a: all targets are engine output -> all stale
  // blocks eligible; the banner's confirm dialog already listed the changes).
  const applyRecalc = async () => {
    if (staleTargetChanges.length === 0) return;
    setIsRecalculating(true);
    try {
      const supabase = createUntypedClient();
      for (const change of staleTargetChanges) {
        await supabase.from('exercise_blocks').update({ target_weight_kg: change.newKg }).eq('id', change.blockId);
      }
      setBlocks((prev) =>
        prev.map((b) => {
          const c = staleTargetChanges.find((x) => x.blockId === b.id);
          return c ? { ...b, targetWeightKg: c.newKg } : b;
        })
      );
      setStaleTargetCount(0);
      setStaleTargetChanges([]);
      showSuccess(`Updated ${staleTargetChanges.length} target${staleTargetChanges.length !== 1 ? 's' : ''}`);
    } catch (err) {
      console.error('Recalc failed:', err);
      showError('Could not update targets — please try again');
    } finally {
      setIsRecalculating(false);
    }
  };

  // Track workout progress for navigation protection (using ref to avoid re-running effect)
  const hasWorkoutProgressRef = useRef(false);
  useEffect(() => {
    hasWorkoutProgressRef.current = phase === 'workout' && completedSets.length > 0;
  }, [phase, completedSets.length]);

  // Resume session when entering workout phase (in case it was paused)
  useEffect(() => {
    if (phase === 'workout') {
      resumeSession();
    }
  }, [phase, resumeSession]);

  // Handle navigation away from active workout - pause session so it can be resumed
  useEffect(() => {
    // Only set up protection when in workout phase
    if (phase !== 'workout') return;

    // Handle browser close/refresh - shows native browser confirmation dialog
    // This warns users that they might lose timing data (workout state is persisted)
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasWorkoutProgressRef.current) {
        // Pause the session before leaving
        pauseSession();
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };

    // Handle visibility change (tab switch, app switch on mobile)
    // Pause the session when the page is hidden
    const handleVisibilityChange = () => {
      if (document.hidden && hasWorkoutProgressRef.current) {
        pauseSession();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      // Pause when navigating away via React router (component unmount)
      if (hasWorkoutProgressRef.current) {
        pauseSession();
      }
    };
  }, [phase, pauseSession]);

  // Load workout data
  useEffect(() => {
    async function loadWorkout() {
      try {
        const supabase = createUntypedClient();

        // Reads + row->domain mapping live in ./_lib/loadSession so the
        // headless driver reads a session back exactly the way the UI does
        // (same rows, same ordering, same mapping). What stays here is the
        // routing/auto-discard choreography and the React state it drives.
        //
        // Writes still waiting in the offline outbox (sets logged with no
        // signal, then the app was killed) are not in the database yet. Give
        // them a moment to flush so the read below sees them, then overlay
        // whatever is STILL queued onto what was read — otherwise the
        // reopened workout shows "Set 1" for a block with three sets on this
        // phone, the user re-logs them, and the flush makes duplicates. The
        // snapshot is taken before the read so a set that flushes while the
        // read is in flight is covered by one side or the other.
        //
        // A start that navigated here before it finished building (navigate-
        // first, lib/training/pendingWorkoutStart) is awaited alongside the
        // flush, so the read below never sees a half-built workout.
        const [buildError] = await Promise.all([
          awaitPendingWorkoutBuild(sessionId),
          typeof navigator === 'undefined' || navigator.onLine
            ? Promise.race([
                flushSetOutbox(supabase).catch(() => null),
                new Promise((resolve) => setTimeout(resolve, 4000)),
              ])
            : null,
        ]);
        if (buildError) throw new Error(`Couldn't finish setting up this workout: ${buildError}`);
        const queuedAtLoad = await listOutbox().catch(() => [] as OutboxEntry[]);

        const loaded = await loadWorkoutSession(supabase, sessionId);
        if (!loaded) throw new Error('Workout session not found');

        const {
          session: transformedSession,
          blocks: transformedBlocks,
          sets: loadedSets,
          skippedBlockIds: skippedIds,
          locationId: loadedLocationId,
          raw: sessionData,
        } = loaded;

        const outboxMerge = mergeOutboxIntoSets(
          loadedSets,
          queuedAtLoad,
          new Set(transformedBlocks.map((b) => b.id))
        );
        const transformedSets = outboxMerge.sets;

        // The location this session was started at — stamped on new sets and
        // used to scope local-scope exercise history for calibration. `null`
        // for legacy sessions / databases without the location column.
        setSessionLocationId(loadedLocationId);

        // Per-exercise overrides, for the exercise on a different machine than
        // the rest of the session. Absent column (pre-migration) reads as no
        // overrides, which is the behavior every session had before this.
        const loadedBlockLocations: Record<string, string | null> = Object.fromEntries(
          loaded.rawBlocks.map((row) => [
            (row as { id: string }).id,
            ((row as { location_id?: string | null }).location_id ?? null) as string | null,
          ])
        );
        setBlockLocations(loadedBlockLocations);

        // An already-archived session (deep link / back-button revisit after
        // auto-discard) behaves like a deleted one: nothing to resume.
        if (transformedSession.state === 'auto_discarded') {
          endWorkoutSession();
          router.replace('/dashboard/log');
          return;
        }

        // Stale-session auto-discard (P0-1): an abandoned empty ad-hoc shell
        // (0 blocks, 0 sets, in_progress, >4h old) is discarded instead of
        // resuming into a phantom "Continue workout". Predicate is the pure
        // isStaleEmptyAdhocSession (unit-tested).
        // Archived, not deleted (soft delete) once the session_auto_discard
        // migration is applied; hard-delete fallback until then.
        if (
          isStaleEmptyAdhocSession(
            {
              state: transformedSession.state,
              mesocycleId: transformedSession.mesocycleId,
              startedAt: transformedSession.startedAt,
            },
            loaded.blockRowCount,
            transformedSets.length
          )
        ) {
          await discardStaleSession(supabase, sessionId);
          endWorkoutSession();
          router.replace('/dashboard/log');
          return;
        }

        setSession(transformedSession);
        setBlocks(transformedBlocks);
        // Restore per-block skip state (exercise_blocks.skipped_at)
        setSkippedBlockIds(skippedIds);

        if (transformedSets.length > 0) {
          completedSetsRef.current = transformedSets;
          setCompletedSets(transformedSets);
        }
        if (outboxMerge.queuedIds.length > 0 || outboxMerge.failedIds.length > 0) {
          setSetSync((prev) => {
            const next = { ...prev };
            for (const id of outboxMerge.queuedIds) next[id] = 'queued';
            for (const id of outboxMerge.failedIds) next[id] = 'failed';
            return next;
          });
        }

        // Where a resumed session picks up (pure; skipped blocks are never the
        // target, and with no sets logged the first NON-skipped block wins).
        if (transformedBlocks.length > 0) {
          const resume = resolveResumePosition(transformedBlocks, transformedSets, skippedIds);
          setCurrentBlockIndex(resume.blockIndex);
          setCurrentSetNumber(resume.setNumber);
        }

        // Fetch user profile, DEXA, calibrated lifts, mesocycle, and completed count in parallel
        // Also fetch exercise history for all exercises (moved here from later in the function)
        const exerciseIds = transformedBlocks.map((b: ExerciseBlockWithExercise) => b.exerciseId);

        const [userResult, dexaResult, calibratedResult, mesocycleResult, completedCountResult, historyResult, fetchedTransferCandidates] = await Promise.all([
          // User profile for weight estimation (including preferences for AI coach notes setting)
          supabase
            .from('users')
            .select('weight_kg, height_cm, experience, training_age, goal, preferences')
            .eq('id', sessionData.user_id)
            .single(),
          // Latest DEXA scan for body fat and regional data
          supabase
            .from('dexa_scans')
            .select('body_fat_percent, regional_data, lean_mass_kg')
            .eq('user_id', sessionData.user_id)
            .order('scan_date', { ascending: false })
            .limit(1)
            .single(),
          // Calibrated lifts for weight estimation
          supabase
            .from('calibrated_lifts')
            .select('lift_name, estimated_1rm, tested_at')
            .eq('user_id', sessionData.user_id)
            .order('tested_at', { ascending: false }),
          // Mesocycle info
          supabase
            .from('mesocycles')
            .select('name, start_date, total_weeks')
            .eq('user_id', sessionData.user_id)
            .eq('is_active', true)
            .single(),
          // Check if this is the user's first workout for beginner hints
          supabase
            .from('workout_sessions')
            .select('*', { count: 'exact', head: true })
            .eq('user_id', sessionData.user_id)
            .eq('state', 'completed'),
          // Exercise history for all exercises: one batched query, but the
          // recency window is PER EXERCISE (embedded blocks execute as a
          // lateral subquery per exercise row, so order+limit apply to each
          // exercise independently). The old flat query capped rows GLOBALLY
          // across all of today's exercises, so an infrequently-trained
          // exercise could get zero rows and be misread as a cold start
          // (+15% steps, easy-RIR auto-bumps) despite years of history —
          // audit failure mode #2 (docs/WEIGHT_REP_ENGINE_AUDIT.md).
          exerciseIds.length > 0
            ? supabase
                .from('exercises')
                .select(`
                  id,
                  exercise_blocks (
                    id,
                    exercise_id,
                    location_id,
                    equipment_changed,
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
                  )
                `)
                .in('id', exerciseIds)
                .eq('exercise_blocks.workout_sessions.user_id', sessionData.user_id)
                .eq('exercise_blocks.workout_sessions.state', 'completed')
                .order('workout_sessions(completed_at)', {
                  referencedTable: 'exercise_blocks',
                  ascending: false,
                })
                // `set_logs!inner`: blocks from sessions where this exercise
                // was planned but never logged carry no history signal, and
                // ten of them in a row used to fill the per-exercise window
                // and flip a well-trained lift into cold-start mode (false
                // cold start, audit failure mode #2 in per-exercise form).
                // The fetch limit carries headroom over the window size so
                // deload / warmup-only blocks — dropped client-side by
                // selectRecentSignalBlocks — don't starve it either.
                .limit(HISTORY_BLOCK_FETCH_LIMIT, { referencedTable: 'exercise_blocks' })
            : Promise.resolve({ data: null }),
          // Cross-exercise strength summary for cold-start transfer estimation
          // (never-trained exercises seed from a related exercise's e1RM).
          fetchTransferCandidates(sessionData.user_id),
        ]);

        const userData = userResult.data;
        const dexaData = dexaResult.data;
        const calibratedLifts = calibratedResult.data;
        const mesocycleData = mesocycleResult.data;
        const completedWorkoutsCount = completedCountResult.count ?? 0;
        const allHistoryBlocks = flattenExerciseHistoryRows(
          historyResult.data as ExerciseHistoryQueryRow[] | null
        );
        setTransferCandidates(fetchedTransferCandidates);
        
        const profile: UserProfileForWeights | undefined = userData ? {
          weightKg: userData.weight_kg || 70,
          heightCm: userData.height_cm || 175,
          bodyFatPercent: dexaData?.body_fat_percent || 20,
          experience: (userData.experience as 'novice' | 'intermediate' | 'advanced') || 'intermediate',
          regionalData: dexaData?.regional_data as DexaRegionalData | undefined,
          calibratedLifts: calibratedLifts as CalibratedLift[] | undefined,
        } : undefined;
        
        if (profile) {
          setUserProfile(profile);
        }
        
        // Store user's goal for check-in component
        if (userData?.goal) {
          setUserGoal(userData.goal as 'bulk' | 'cut' | 'recomp' | 'maintain');
        }
        
        // Build user context for personalized coaching
        const userContext: UserContext = {
          goal: userData?.goal as UserContext['goal'] || undefined,
        };
        
        // Analyze regional data for lagging areas
        if (dexaData?.regional_data && dexaData?.lean_mass_kg && userData?.height_cm) {
          try {
            const { analyzeRegionalComposition } = await import('@/services/regionalAnalysis');
            const regionalAnalysis = analyzeRegionalComposition(
              dexaData.regional_data as DexaRegionalData,
              dexaData.lean_mass_kg
            );
            userContext.laggingAreas = regionalAnalysis.laggingAreas;
          } catch (e) {
            // Regional analysis optional
          }
        }
        
        // Add mesocycle context
        if (mesocycleData) {
          userContext.mesocycleName = mesocycleData.name;
          const startDate = new Date(mesocycleData.start_date);
          const now = new Date();
          const weeksSinceStart = Math.floor((now.getTime() - startDate.getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1;
          userContext.weekInMesocycle = Math.min(weeksSinceStart, mesocycleData.total_weeks);
        }

        setIsFirstWorkout(completedWorkoutsCount === 0);
        setFirstSetGuideUserId(completedWorkoutsCount === 0 ? sessionData.user_id ?? null : null);

        // Coach message will be generated after exercise histories are loaded
        // to provide accurate weight suggestions based on user's training history

        // Check for existing injuries from session's pre_workout_check_in
        const existingCheckIn = sessionData.pre_workout_check_in as { temporaryInjuries?: Array<{ area: string; severity: 1 | 2 | 3 }> } | null;
        const existingInjuries = existingCheckIn?.temporaryInjuries || [];
        if (existingInjuries.length > 0) {
          setTemporaryInjuries(existingInjuries);
        }
        
        // Check if AI coach notes are enabled in user preferences
        const userPrefs = (userData?.preferences as Record<string, unknown>) || {};
        const aiCoachNotesEnabledValue = (userPrefs.showAiCoachNotes as boolean) ?? false;
        setAiCoachNotesEnabled(aiCoachNotesEnabledValue);
        
        // Generate AI-powered coach notes in the background (only if enabled)
        if (aiCoachNotesEnabledValue) {
          (async () => {
            setIsLoadingAiNotes(true);
            try {
              // Determine workout type from exercises
              const muscles = Array.from(new Set(transformedBlocks.map((b: ExerciseBlockWithExercise) => b.exercise.primaryMuscle)));
              let inferredWorkoutType = '';
              if (muscles.length >= 5) inferredWorkoutType = 'Full Body';
              else if (muscles.includes('chest') && muscles.includes('back')) inferredWorkoutType = 'Upper Body';
              else if (muscles.includes('quads') && muscles.includes('hamstrings')) inferredWorkoutType = 'Lower Body';
              else if (muscles.includes('chest') && muscles.includes('shoulders') && muscles.includes('triceps')) inferredWorkoutType = 'Push';
              else if (muscles.includes('back') && muscles.includes('biceps')) inferredWorkoutType = 'Pull';
              else inferredWorkoutType = muscles.map(m => m.charAt(0).toUpperCase() + m.slice(1)).join(' & ');
            
            // Build exercises data for AI context
            const exercisesData = transformedBlocks.map((b: ExerciseBlockWithExercise) => ({
              name: b.exercise.name,
              primaryMuscle: b.exercise.primaryMuscle,
              mechanic: b.exercise.mechanic,
              sets: b.targetSets,
              targetReps: `${b.targetRepRange[0]}-${b.targetRepRange[1]}`,
            }));
            
            // Store context for potential regeneration later
            setAiNotesContext({
              exercises: exercisesData,
              workoutType: inferredWorkoutType,
              weekInMesocycle: userContext.weekInMesocycle,
              mesocycleName: userContext.mesocycleName,
              totalWeeks: mesocycleData?.total_weeks,
            });
            
            const aiInput: WorkoutCoachNotesInput = {
              exercises: exercisesData,
              workoutType: inferredWorkoutType,
              weekInMesocycle: userContext.weekInMesocycle,
              mesocycleName: userContext.mesocycleName,
              totalWeeks: mesocycleData?.total_weeks,
              // Include existing injuries if any (from previous session state)
              injuries: existingInjuries.length > 0 ? existingInjuries : undefined,
            };
            const result = await generateWorkoutCoachNotes(aiInput);
            setAiCoachNotes(result.notes);
          } catch (error) {
            console.error('[AI Coach Notes] Failed to generate:', error);
          } finally {
            setIsLoadingAiNotes(false);
          }
          })();
        }
        
        // Process exercise history (already fetched in parallel above)
        if (allHistoryBlocks && allHistoryBlocks.length > 0) {
          // Resolve each session exercise's progression scope (equipment-class
          // derived, honoring any per-exercise override) so local-scope
          // exercises read location-scoped history for calibration.
          const scopeByExercise = new Map<string, ProgressionScope>();
          for (const row of loaded.rawBlocks) {
            const ex = row.exercises as
              | {
                  id: string;
                  name?: string | null;
                  equipment_required?: string[] | null;
                  is_bodyweight?: boolean | null;
                  progression_scope_override?: ProgressionScope | null;
                }
              | null;
            if (!ex || scopeByExercise.has(ex.id)) continue;
            scopeByExercise.set(
              ex.id,
              deriveProgressionScope({
                equipmentRequired: ex.equipment_required,
                isBodyweight: ex.is_bodyweight,
                name: ex.name,
                scopeOverride: ex.progression_scope_override ?? null,
              })
            );
          }

          // Modality per exercise: duration exercises get no e1RM anchor and
          // a heaviest-load/longest-hold PR instead of an Epley one.
          const modalityByExercise = Object.fromEntries(
            transformedBlocks.map((b) => [b.exerciseId, b.exercise.exerciseType])
          );

          // Retained so a mid-session location change can re-scope these same
          // rows without another round trip (see applyLocationChange).
          historyScopeSourceRef.current = {
            blocks: allHistoryBlocks,
            scopeByExercise,
            modalityByExercise,
          };

          // Group by exercise, cap at 10 blocks each, compute E1RM/PR (./_lib/suggestions).
          // With a known location, local-scope exercises are narrowed to that
          // location's confirmed calibration track.
          const histories: Record<string, ExerciseHistoryData> = buildExerciseHistories(
            allHistoryBlocks,
            buildHistoryScopeOptions(
              loadedLocationId,
              loadedBlockLocations,
              transformedBlocks,
              scopeByExercise
            ),
            modalityByExercise
          );

          setExerciseHistories(histories);

          // Same rows, mapped to per-session snapshots for plateau detection.
          // Duration exercises are excluded — no e1RM trend exists for them and
          // a stable hold ceiling must not read as a plateau.
          setPerformanceSnapshots(
            buildPerformanceSnapshots(
              allHistoryBlocks as SnapshotSourceBlock[],
              Object.fromEntries(
                transformedBlocks.map((b) => [b.exerciseId, b.exercise.exerciseType])
              )
            )
          );
          setEquipmentBoundaries(
            collectEquipmentBoundaries(allHistoryBlocks as SnapshotSourceBlock[])
          );
          setProgressionHealthSessions(
            buildProgressionHealthSessions(
              allHistoryBlocks as SnapshotSourceBlock[],
              Object.fromEntries(
                transformedBlocks.map((b) => [b.exerciseId, b.exercise.exerciseType])
              )
            )
          );

          // Generate coach message with exercise history for accurate weight suggestions
          setCoachMessage(generateCoachMessage(transformedBlocks, profile, userContext, preferences.units, histories, fetchedTransferCandidates));
        } else {
          // No exercise history available, generate coach message without it
          setCoachMessage(generateCoachMessage(transformedBlocks, profile, userContext, preferences.units, undefined, fetchedTransferCandidates));
        }

        // Set phase based on workout state
        if (sessionData.state === 'completed') {
          setPhase('summary');  // Show summary for completed workouts (read-only)

          // Load AMRAP calibrations for this session
          const { data: calibrationsData } = await supabase
            .from('amrap_calibrations')
            .select('*')
            .eq('workout_session_id', sessionId)
            .order('calibrated_at');

          if (calibrationsData && calibrationsData.length > 0) {
            const loadedCalibrations = calibrationsData.map((cal: any) => ({
              exerciseName: cal.exercise_name,
              predictedMaxReps: cal.predicted_max_reps,
              actualMaxReps: cal.actual_max_reps,
              bias: cal.bias,
              biasInterpretation: cal.bias_interpretation,
              confidenceLevel: cal.confidence_level as 'low' | 'medium' | 'high',
              lastCalibrated: new Date(cal.calibrated_at),
              dataPoints: cal.data_points,
              rawPredictedMaxReps: cal.raw_predicted_max_reps ?? undefined,
              method: (cal.method ?? 'naive_v1') as 'naive_v1' | 'fatigue_adjusted_v2',
              exerciseId: cal.exercise_id,
              weightKg: cal.weight_kg,
              setLogId: cal.set_log_id,
            }));
            setSessionCalibrations(loadedCalibrations);
          }
        } else if (sessionData.state === 'in_progress') {
          setPhase('workout');
        } else {
          // Start the workout immediately. The pre-workout check-in is now
          // optional (available from the "Readiness" button in the workout
          // header), not a gate on getting to your sets.
          const startedAt = new Date().toISOString();
          await supabase
            .from('workout_sessions')
            .update({
              state: 'in_progress',
              started_at: startedAt,
            })
            .eq('id', sessionId);
          setSession(prev => prev ? { ...prev, startedAt, state: 'in_progress' } : prev);
          setPhase('workout');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load workout');
        setPhase('error');
      }
    }

    loadWorkout();
  }, [sessionId]);

  // Sync workout state to store for resume functionality
  useEffect(() => {
    if (session && blocks.length > 0 && phase !== 'loading' && phase !== 'error' && phase !== 'summary') {
      // Extract exercises from blocks
      const exercisesList = blocks
        .map(block => block.exercise)
        .filter((ex): ex is Exercise => ex !== undefined);

      // Extract base blocks (without exercise property) for the store.
      // Skipped blocks are excluded so the resume pill's label and set
      // totals match this page's own counts (finish dialog, progress),
      // which are all computed over activeBlocks.
      const baseBlocks: ExerciseBlock[] = blocks
        .filter((b) => !skippedBlockIds.has(b.id))
        .map(({ exercise: _exercise, ...rest }) => rest);

      startWorkoutSession(session, baseBlocks, exercisesList);
    }
  }, [session, blocks, phase, skippedBlockIds, startWorkoutSession]);

  // Sync current block index to store
  useEffect(() => {
    setStoreBlockIndex(currentBlockIndex);
  }, [currentBlockIndex, setStoreBlockIndex]);

  // Fetch available exercises on mount for swap functionality
  useEffect(() => {
    async function loadAvailableExercises() {
      const supabase = createUntypedClient();
      const { data } = await supabase
        .from('exercises')
        .select('id, name, primary_muscle, secondary_muscles, movement_pattern, mechanic, equipment_required, equipment_class, default_rep_range, default_rir, is_bodyweight, hypertrophy_tier, exercise_type')
        .is('deleted_at', null) // hide merge-soft-deleted duplicates
        .order('name');
      if (data) {
        setAvailableExercises(data);
      }
    }
    loadAvailableExercises();
  }, []);

  // Load gym locations for the location filter
  useEffect(() => {
    async function loadGymLocations() {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      try {
        // Coordinates feed the picker's "Near you" ranking. A database that
        // predates the geo migration rejects the columns, so retry with the
        // legacy shape rather than losing the picker's gym list entirely.
        let { data: locations, error } = await supabase
          .from('gym_locations')
          .select('id, name, is_default, latitude, longitude')
          .eq('user_id', user.id);

        if (error) {
          ({ data: locations, error } = await supabase
            .from('gym_locations')
            .select('id, name, is_default')
            .eq('user_id', user.id));
        }

        if (!error && locations && locations.length > 0) {
          setGymLocations(locations);
        }
      } catch (err) {
        console.warn('Error loading gym locations:', err);
      }
    }
    loadGymLocations();
  }, []);

  // Load the equipment blocklist and per-exercise availability overrides
  // when the location filter changes.
  useEffect(() => {
    async function loadLocationEquipment() {
      if (!selectedLocationFilter) {
        setLocationUnavailableEquipmentIds([]);
        setUnavailableExerciseIds(new Set());
        return;
      }

      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      try {
        // Load user-specified unavailable exercises for this location
        const { data: unavailableExercises } = await supabase
          .from('exercise_location_availability')
          .select('exercise_id')
          .eq('user_id', user.id)
          .eq('location_id', selectedLocationFilter)
          .eq('is_available', false);

        if (unavailableExercises) {
          setUnavailableExerciseIds(new Set(unavailableExercises.map((e: { exercise_id: string }) => e.exercise_id)));
        } else {
          setUnavailableExerciseIds(new Set());
        }

        // Load the equipment the location LACKS — the blocklist the shared
        // fail-closed filter consumes.
        const { data: blockedEq, error: equipmentError } = await supabase
          .from('user_equipment')
          .select('equipment_id')
          .eq('user_id', user.id)
          .eq('location_id', selectedLocationFilter)
          .eq('is_available', false);

        if (equipmentError) {
          console.error(
            '[workout] failed to load location equipment blocklist; exercises will NOT be equipment-constrained:',
            equipmentError
          );
          setLocationUnavailableEquipmentIds([]);
        } else {
          setLocationUnavailableEquipmentIds(
            (blockedEq ?? []).map((eq: { equipment_id: string }) => eq.equipment_id)
          );
        }
      } catch (err) {
        console.error('Error loading location equipment:', err);
        setLocationUnavailableEquipmentIds([]);
      }
    }
    loadLocationEquipment();
  }, [selectedLocationFilter]);

  // Load historical set logs for RPE calibration
  useEffect(() => {
    async function loadCalibrationHistory() {
      try {
        const supabase = createUntypedClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        // Enhanced athletes need a higher sandbagging threshold (recovered
        // sessions legitimately beat fatigued-week predictions by more).
        const { data: userRow } = await supabase
          .from('users')
          .select('enhanced_athlete_mode, motion_capture_enabled, motion_capture_raw_retention')
          .eq('id', user.id)
          .single();
        const enhancedAthleteMode = userRow?.enhanced_athlete_mode === true;
        setEnhancedAthleteModeActive(enhancedAthleteMode);

        // Motion capture (experimental): the card affordance only appears
        // for exercises with a calibration, so load them alongside the flag.
        const motionEnabled = userRow?.motion_capture_enabled === true;
        setMotionCaptureEnabled(motionEnabled);
        setMotionRawRetention(userRow?.motion_capture_raw_retention === true);
        if (motionEnabled) {
          listCalibrations(supabase, user.id)
            .then(setMotionCalibrations)
            .catch((err) => console.error('Failed to load machine calibrations:', err));
        }

        // Load set logs from the last 4 weeks for calibration
        const fourWeeksAgo = new Date();
        fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28);

        const { data: setLogsData, error } = await supabase
          .from('set_logs')
          .select(`
            id,
            exercise_block_id,
            set_number,
            weight_kg,
            reps,
            rpe,
            set_type,
            logged_at,
            exercise_blocks!inner (
              exercise_id,
              target_rep_range,
              target_rir,
              exercises!inner (
                id,
                name,
                progression_model
              ),
              workout_sessions!inner (
                user_id,
                completed_at
              )
            )
          `)
          .eq('exercise_blocks.workout_sessions.user_id', user.id)
          .eq('exercise_blocks.workout_sessions.state', 'completed')
          .gte('logged_at', fourWeeksAgo.toISOString())
          .eq('set_type', 'normal')
          .order('logged_at', { ascending: true });

        if (error) {
          console.error('Failed to load calibration history:', error);
          return;
        }

        if (!setLogsData || setLogsData.length === 0) {
          return; // No historical data, engine stays empty
        }

        // Convert to CalibrationSetLog format. rep_total exercises (explicit
        // column, or auto-classified from the window's own estimability) are
        // excluded ENTIRELY — neither their "AMRAP" rows nor their comparison
        // sets may feed the RPE bias (ADD 2: no calibration input ingested).
        const estimability = new Map<string, { est: number; inest: number }>();
        for (const log of setLogsData) {
          const block = log.exercise_blocks as any;
          const exercise = block?.exercises as any;
          if (!exercise) continue;
          const counts = estimability.get(exercise.id) ?? { est: 0, inest: 0 };
          const logReps = getSetReps(log, exercise);
          if (logReps && estimateE1RMFromRpe(log.weight_kg, logReps, log.rpe)) counts.est++;
          else counts.inest++;
          estimability.set(exercise.id, counts);
        }

        const calibrationLogs: CalibrationSetLog[] = [];
        const calibrationResults: CalibrationResult[] = [];

        for (const log of setLogsData) {
          const block = log.exercise_blocks as any;
          const exercise = block.exercises as any;
          
          if (!exercise || !block) continue;

          const counts = estimability.get(exercise.id) ?? { est: 0, inest: 0 };
          if (
            resolveProgressionModel(exercise.progression_model, counts.est, counts.inest) ===
            'rep_total'
          ) {
            continue;
          }

          const reportedRIR = Math.max(0, Math.round(10 - log.rpe));
          const wasAMRAP = log.rpe >= 9.5 && getFailureSafetyTier(exercise.name) === 'push_freely';

          const actualReps = getSetReps(log, exercise);
          if (!actualReps) continue;
          calibrationLogs.push({
            exerciseId: exercise.id,
            exerciseName: exercise.name,
            weight: log.weight_kg,
            prescribedReps: {
              min: block.target_rep_range?.[0] || 0,
              max: block.target_rep_range?.[1] || null,
            },
            actualReps,
            reportedRIR,
            wasAMRAP,
            timestamp: new Date(log.logged_at),
          });
        }

        // Process sets in chronological order to build up calibration results
        // The engine needs to process sets sequentially so AMRAPs can compare to previous sets
        const engine = new RPECalibrationEngine([], [], { enhancedAthleteMode });
        
        // Sort logs by timestamp to process chronologically
        const sortedLogs = [...calibrationLogs].sort((a, b) => 
          a.timestamp.getTime() - b.timestamp.getTime()
        );
        
        // Process each log sequentially
        for (const log of sortedLogs) {
          if (log.wasAMRAP) {
            const result = engine.addSetLog(log);
            // AMRAP sets automatically create calibration results
          } else {
            // Non-AMRAP sets are logged for comparison data
            engine.addSetLog(log);
          }
        }
        
        setCalibrationEngine(engine);
      } catch (err) {
        console.error('Error loading calibration history:', err);
      }
    }

    // Only load if we have a user session
    async function initCalibration() {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await loadCalibrationHistory();
      }
    }
    initCalibration();
  }, [sessionId]);

  // The inline AMRAP note's two answers (ExerciseCard amrapPrompt). Stable
  // identities: the memoized card does not compare callbacks.
  const amrapSuggestionRef = useRef(amrapSuggestion);
  amrapSuggestionRef.current = amrapSuggestion;
  const handleAmrapAccept = useCallback(() => {
    const suggestion = amrapSuggestionRef.current;
    if (!suggestion) return;
    // Track that user accepted AMRAP for this block (persists for RPE prefill).
    // The set completion handler detects RPE >= 9.5 and marks it as AMRAP.
    setAmrapAcceptedBlockId(suggestion.blockId);
    setAmrapSuggestion(null);
  }, []);
  const handleAmrapDismiss = useCallback(() => setAmrapSuggestion(null), []);

  // Check for AMRAP suggestions when current block or set number changes
  useEffect(() => {
    if (!currentBlock || !currentExercise) {
      setAmrapSuggestion(null);
      return;
    }

    const safetyTier = getFailureSafetyTier(currentExercise.name);
    // rep_total exercises never get an AMRAP prompt: its purpose is RPE
    // calibration, and rep_total ingests no calibration input (ADD 2).
    const isSafeExercise =
      safetyTier === 'push_freely' &&
      resolveProgressionModel(
        (currentExercise as { progressionModel?: 'e1rm' | 'rep_total' | null }).progressionModel,
        exerciseHistories[currentExercise.id]?.estimableSetCount ?? 0,
        exerciseHistories[currentExercise.id]?.inestimableSetCount ?? 0
      ) !== 'rep_total';
    
    // Count completed sets for this block
    const completedSetsForBlock = completedSets.filter(
      s => s.exerciseBlockId === currentBlock.id && s.setType === 'normal'
    ).length;
    
    // Suggest AMRAP if:
    // 1. We're about to do the last set (completed sets + 1 = target sets)
    // 2. Exercise is safe to push to failure
    // 3. We haven't already completed all sets
    const isAboutToDoLastSet = completedSetsForBlock + 1 === currentBlock.targetSets;
    const hasNotCompletedAllSets = completedSetsForBlock < currentBlock.targetSets;

    if (isAboutToDoLastSet && isSafeExercise && hasNotCompletedAllSets) {
      setAmrapSuggestion({
        exerciseName: currentExercise.name,
        blockId: currentBlock.id,
        setNumber: completedSetsForBlock + 1,
      });
    } else {
      setAmrapSuggestion(null);
    }
  }, [currentBlock, currentExercise, completedSets, exerciseHistories]);

  // Fetch frequently used exercises for sorting
  useEffect(() => {
    async function loadFrequentExercises() {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // Get exercise usage counts from the last 90 days
      const ninetyDaysAgo = new Date();
      ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

      const { data } = await supabase
        .from('exercise_blocks')
        .select(`
          exercise_id,
          workout_sessions!inner(user_id, started_at)
        `)
        .eq('workout_sessions.user_id', user.id)
        .gte('workout_sessions.started_at', ninetyDaysAgo.toISOString());

      if (data) {
        // Count occurrences of each exercise and track most recent date
        const counts = new Map<string, number>();
        const lastDone = new Map<string, Date>();
        data.forEach((block: { exercise_id: string; workout_sessions: { started_at: string } }) => {
          const id = block.exercise_id;
          counts.set(id, (counts.get(id) || 0) + 1);

          const sessionDate = new Date(block.workout_sessions.started_at);
          const currentLastDone = lastDone.get(id);
          if (!currentLastDone || sessionDate > currentLastDone) {
            lastDone.set(id, sessionDate);
          }
        });
        setFrequentExerciseIds(counts);
        setLastDoneExercises(lastDone);
      }
    }
    loadFrequentExercises();
  }, []);

  // Fetch favorite exercises
  useEffect(() => {
    async function loadFavorites() {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from('user_exercise_preferences')
        .select('exercise_id')
        .eq('user_id', user.id)
        .eq('is_favorite', true);

      if (data) {
        setFavoriteExerciseIds(new Set(data.map((row: { exercise_id: string }) => row.exercise_id)));
      }
    }
    loadFavorites();
  }, []);

  // Fetch today's nutrition data, daily check-in, and weight for check-in
  useEffect(() => {
    async function loadTodayData() {
      try {
        const supabase = createUntypedClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const today = getLocalDateString();

        // Fetch today's food log entries (logged_at is a DATE column, not timestamp)
        const { data: foodEntries } = await supabase
          .from('food_log')
          .select('calories, protein, carbs, fat')
          .eq('user_id', user.id)
          .eq('logged_at', today);

        // Fetch nutrition targets
        const { data: targets } = await supabase
          .from('nutrition_targets')
          .select('calories, protein')
          .eq('user_id', user.id)
          .single();

        if (foodEntries) {
          const totals = foodEntries.reduce(
            (acc: { calories: number; protein: number; carbs: number; fat: number }, entry: { calories?: number; protein?: number; carbs?: number; fat?: number }) => ({
              calories: acc.calories + (entry.calories || 0),
              protein: acc.protein + (entry.protein || 0),
              carbs: acc.carbs + (entry.carbs || 0),
              fat: acc.fat + (entry.fat || 0),
            }),
            { calories: 0, protein: 0, carbs: 0, fat: 0 }
          );

          setTodayNutrition({
            ...totals,
            targetCalories: targets?.calories,
            targetProtein: targets?.protein,
          });
        }
        
        // Fetch today's daily check-in
        const { data: dailyCheckIn } = await supabase
          .from('daily_check_ins')
          .select('sleep_hours, sleep_quality, stress_level, focus_rating, libido_rating')
          .eq('user_id', user.id)
          .eq('date', today)
          .maybeSingle();
        
        // Fetch today's weight log
        const { data: weightEntry } = await supabase
          .from('weight_log')
          .select('weight, unit')
          .eq('user_id', user.id)
          .eq('logged_at', today)
          .maybeSingle();
        
        // Convert weight to kg if needed
        const toKg = (entry: { weight: number; unit?: string | null } | null | undefined) => {
          if (!entry?.weight) return null;
          return entry.unit === 'lb' ? entry.weight * 0.453592 : entry.weight;
        };
        const bodyweightKg = toKg(weightEntry);

        // Bodyweight for load math (weighted/assisted modes, effective load)
        // must not depend on the lifter having weighed in *today* — most
        // people don't weigh in before every session. Fall back to the most
        // recent weigh-in so the Weighted/Assisted control stays available.
        // Only today's entry pre-fills the check-in form below, so a stale
        // weight is never written back as today's weigh-in.
        if (bodyweightKg) {
          setLatestBodyweightKg(bodyweightKg);
        } else {
          const { data: lastWeightEntry } = await supabase
            .from('weight_log')
            .select('weight, unit')
            .eq('user_id', user.id)
            .lte('logged_at', today)
            .order('logged_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          setLatestBodyweightKg(toKg(lastWeightEntry));
        }

        // Set check-in data for pre-filling
        if (dailyCheckIn || weightEntry) {
          setTodayCheckInData({
            sleepHours: dailyCheckIn?.sleep_hours ?? null,
            sleepQuality: dailyCheckIn?.sleep_quality as Rating | null ?? null,
            stressLevel: dailyCheckIn?.stress_level as Rating | null ?? null,
            focusRating: dailyCheckIn?.focus_rating as Rating | null ?? null,
            libidoRating: dailyCheckIn?.libido_rating as Rating | null ?? null,
            bodyweightKg,
          });
        }
      } catch (err) {
        console.error('Failed to load today\'s data:', err);
      }
    }

    loadTodayData();
  }, []);

  // Function to regenerate AI coach notes with injury context
  const regenerateAiCoachNotes = async (injuries: { area: string; severity: 1 | 2 | 3 }[]) => {
    if (!aiNotesContext) {
      return;
    }

    setIsLoadingAiNotes(true);
    try {
      const aiInput: WorkoutCoachNotesInput = {
        ...aiNotesContext,
        injuries: injuries.length > 0 ? injuries : undefined,
      };
      const result = await generateWorkoutCoachNotes(aiInput);
      setAiCoachNotes(result.notes);
    } catch (error) {
      console.error('[AI Coach Notes] Failed to regenerate:', error);
    } finally {
      setIsLoadingAiNotes(false);
    }
  };

  // Look up which of today's muscles were trained in a completed session in
  // the last 5 days — those get soreness asks (check-in rows and the inline
  // exercise-card chips), written back onto the PREVIOUS session's feedback
  // row. Loads for the check-in AND for the live workout phase.
  useEffect(() => {
    if ((!showReadinessModal && phase !== 'workout') || !session || blocks.length === 0) return;

    const todayMuscles = Array.from(
      new Set(
        blocks
          .filter((b) => !skippedBlockIds.has(b.id))
          .flatMap((b) => {
            const muscles: (StandardMuscleGroup | null)[] = [
              resolvePrimaryMuscle(b.exercise?.primaryMuscle),
            ];
            // Include secondary muscles so they can surface on the card when not recovered
            if (b.exercise?.secondaryMuscles) {
              muscles.push(
                ...b.exercise.secondaryMuscles.map((m) => resolvePrimaryMuscle(m))
              );
            }
            return muscles;
          })
          .filter((m): m is StandardMuscleGroup => m !== null)
      )
    );
    if (todayMuscles.length === 0) return;

    let cancelled = false;
    const supabase = createUntypedClient();
    fetchRecentMuscleSessions(supabase, {
      userId: session.userId,
      muscles: todayMuscles,
      excludeSessionId: session.id,
      withinDays: 5,
    }).then(({ byMuscle, error: fetchError }) => {
      if (fetchError) {
        console.error('Failed to load recent muscle sessions:', fetchError);
      }
      if (!cancelled) setRecentMuscleSessions(byMuscle);
    });

    return () => {
      cancelled = true;
    };
  }, [showReadinessModal, phase, session, blocks, skippedBlockIds]);

  // Persist check-in soreness ratings onto each muscle's PREVIOUS session row.
  const saveSorenessFeedback = async (sorenessRatings: MuscleSorenessRatings) => {
    if (!session) return;
    const writes = (
      Object.entries(sorenessRatings) as Array<
        [StandardMuscleGroup, MuscleSorenessRatings[StandardMuscleGroup]]
      >
    ).flatMap(([muscle, rating]) => {
      const previous = recentMuscleSessions[muscle];
      return previous && rating !== undefined
        ? [{ sessionId: previous.sessionId, muscleGroup: muscle, sorenessBefore: rating }]
        : [];
    });
    if (writes.length === 0) return;

    const supabase = createUntypedClient();
    const { errors } = await upsertSessionMuscleFeedback(supabase, session.userId, writes);
    if (errors.length > 0) {
      console.error('Failed to save muscle soreness feedback:', errors);
    }
  };

  // ---- Inline soreness chips (start-of-session, once per muscle) ----------
  // Only the FIRST non-skipped block per primary muscle carries the ask.
  const firstBlockIdByMuscle = useMemo(() => {
    const map: Partial<Record<StandardMuscleGroup, string>> = {};
    for (const b of blocks) {
      if (skippedBlockIds.has(b.id)) continue;
      const muscle = resolvePrimaryMuscle(b.exercise?.primaryMuscle);
      if (muscle && !map[muscle]) map[muscle] = b.id;
    }
    return map;
  }, [blocks, skippedBlockIds]);

  /**
   * The soreness prompt for a block, or null. Shown only on the first block
   * of a muscle that was trained within the past 5 days and hasn't been asked
   * (or answered at check-in) this session. A dismissed ask (rating null)
   * renders nothing; an answered ask renders the collapsed ✓ line.
   */
  const sorenessPromptForBlock = useCallback(
    (
      block: ExerciseBlockWithExercise
    ): { muscle: StandardMuscleGroup; displayName: string; answered?: SorenessRating | null } | null => {
      const muscle = resolvePrimaryMuscle(block.exercise?.primaryMuscle);
      if (!muscle) return null;
      if (firstBlockIdByMuscle[muscle] !== block.id) return null;
      // Never shown for muscles not trained in the last 5 days.
      if (!recentMuscleSessions[muscle]) return null;
      const asked = muscleSorenessAsked[muscle];
      if (asked && asked.rating === null) return null; // dismissed by logging a set
      return {
        muscle,
        displayName: STANDARD_MUSCLE_DISPLAY_NAMES[muscle],
        answered: asked ? asked.rating : undefined,
      };
    },
    [firstBlockIdByMuscle, recentMuscleSessions, muscleSorenessAsked]
  );

  /**
   * Recovery status for all involved muscles (primary + secondaries) that have
   * recent training history. Shows muscles that are recovering or fatigued so
   * secondary muscles surface when they limit the exercise.
   */
  const muscleReadinessForBlock = useCallback(
    (block: ExerciseBlockWithExercise): Array<{ muscle: StandardMuscleGroup; displayName: string; status: string }> => {
      const involvedMuscles: StandardMuscleGroup[] = [];
      
      // Primary muscle
      const primary = resolvePrimaryMuscle(block.exercise?.primaryMuscle);
      if (primary) involvedMuscles.push(primary);
      
      // Secondary muscles
      if (block.exercise?.secondaryMuscles) {
        for (const m of block.exercise.secondaryMuscles) {
          const resolved = resolvePrimaryMuscle(m);
          if (resolved) involvedMuscles.push(resolved);
        }
      }

      const results: Array<{ muscle: StandardMuscleGroup; displayName: string; status: string }> = [];
      
      for (const muscle of involvedMuscles) {
        // Only show if trained in the last 5 days
        if (!recentMuscleSessions[muscle]) continue;
        
        // Compute recovery status
        const config = recoveryConfigFor(
          enhancedAthleteModeActive,
          recoveryMultipliers,
          undefined,
          undefined,
          {
            experienceForCapacity: userProfile?.experience,
            plannedSessionsPerWeekByMuscle,
          }
        );
        const recovery = computeMuscleRecovery(
          recoveryHistorySessions,
          muscle,
          clockNow(),
          config
        );

        // Only show muscles that aren't fresh. 'recovering' was labelled
        // "recovered" here, which contradicted the volume strip's "~Nh" for
        // the same muscle (and the line exists only for un-fresh muscles).
        if (recovery.status !== 'fresh') {
          const statusLabel = recovery.status === 'recovering' ? 'recovering' : 'fatigued';
          results.push({
            muscle,
            displayName: STANDARD_MUSCLE_DISPLAY_NAMES[muscle],
            status: statusLabel,
          });
        }
      }
      
      return results;
    },
    [
      recentMuscleSessions,
      recoveryHistorySessions,
      enhancedAthleteModeActive,
      recoveryMultipliers,
      userProfile?.experience,
      plannedSessionsPerWeekByMuscle,
    ]
  );

  const handleSorenessAnswer = useCallback(
    (muscle: StandardMuscleGroup, rating: SorenessRating) => {
      recordSorenessAsked(muscle, rating);

      // Persist onto the PREVIOUS session's feedback row (it describes
      // recovery from that session).
      const previous = recentMuscleSessions[muscle];
      if (session && previous) {
        const supabase = createUntypedClient();
        void upsertSessionMuscleFeedback(supabase, session.userId, [
          { sessionId: previous.sessionId, muscleGroup: muscle, sorenessBefore: rating },
        ]).then(({ errors }) => {
          if (errors.length > 0) console.error('Failed to save soreness answer:', errors);
        });
      }

      // Learning step: disagreement between the report and the model's status
      // at ask time nudges the per-muscle recovery multiplier
      // (±RECOVERY_MULTIPLIER_STEP, bounded by RECOVERY_MULTIPLIER_BOUNDS).
      const report = rating === 0 ? 'none' : rating === 3 ? 'still_sore' : 'recovered';
      const config = recoveryConfigFor(
        enhancedAthleteModeActive,
        recoveryMultipliers,
        undefined,
        undefined,
        {
          experienceForCapacity: userProfile?.experience,
          plannedSessionsPerWeekByMuscle,
        }
      );
      const statusAtAsk = computeMuscleRecovery(
        recoveryHistorySessions,
        muscle,
        new Date(),
        config
      ).status;
      void applySorenessAdjustment(muscle, report, statusAtAsk);
    },
    [
      recordSorenessAsked,
      recentMuscleSessions,
      session,
      enhancedAthleteModeActive,
      recoveryMultipliers,
      recoveryHistorySessions,
      applySorenessAdjustment,
      userProfile?.experience,
      plannedSessionsPerWeekByMuscle,
    ]
  );

  // Muscles reported "still sore" today — the readiness sheet renders them
  // Fatigued for the rest of the session (subjective report outranks the
  // time model same-day).
  const stillSoreMuscles = useMemo(() => {
    const result = new Set<StandardMuscleGroup>();
    for (const [muscle, ask] of Object.entries(muscleSorenessAsked)) {
      if (ask?.rating === 3) result.add(muscle as StandardMuscleGroup);
    }
    return result;
  }, [muscleSorenessAsked]);

  // ---- Pre-set stabilizer warnings (muscleRecovery stabilizer channel) -----
  // Detection is pure (computeStabilizerRecovery + evaluateStabilizerWarning
  // over the SAME completed-session history the soreness learning reads);
  // the page owns event logging and the per-session dismissal record.
  //
  // The config carries the SAME live modifiers useMuscleReadiness supplies —
  // sleep (which the stabilizer channel keeps) and the wearable scale (which
  // it discards internally, but the mover model in the joint-pain readiness
  // snapshot does not) — so warnings, snapshots and the readiness sheet all
  // read one consistent model state.
  const { entries: stabilizerSleepEntries } = useSleepLog();
  const { state: stabilizerWearableRecovery } = useWearableRecovery();
  const stabilizerRecoveryConfig = useMemo(
    () =>
      recoveryConfigFor(
        enhancedAthleteModeActive,
        recoveryMultipliers,
        computeSleepWindowMultiplier(stabilizerSleepEntries, recoveryNow),
        stabilizerWearableRecovery.scale,
        {
          experienceForCapacity: userProfile?.experience,
          plannedSessionsPerWeekByMuscle,
        }
      ),
    [
      enhancedAthleteModeActive,
      recoveryMultipliers,
      stabilizerSleepEntries,
      recoveryNow,
      stabilizerWearableRecovery.scale,
      userProfile?.experience,
      plannedSessionsPerWeekByMuscle,
    ]
  );

  // One stabilizer-channel computation per tracked muscle, shared by every
  // block. (The channel itself ignores the enhanced/wearable scalar inside
  // the config — safety invariant in services/muscleRecovery.)
  const stabilizerStateByMuscle = useMemo(() => {
    const map = new Map<StandardMuscleGroup, MuscleRecoveryResult>();
    for (const muscle of stabilizerTrackedMuscles(stabilizerRecoveryConfig)) {
      map.set(
        muscle,
        computeStabilizerRecovery(
          recoveryHistorySessions,
          muscle,
          recoveryNow,
          stabilizerRecoveryConfig
        )
      );
    }
    return map;
  }, [recoveryHistorySessions, recoveryNow, stabilizerRecoveryConfig]);

  const stabilizerWarningForBlock = useCallback(
    (block: ExerciseBlockWithExercise): StabilizerWarningView | null => {
      const required = requiredStabilizersFor(block.exercise, stabilizerRecoveryConfig);
      if (required.length === 0) return null;

      const history = exerciseHistories[block.exerciseId];
      const previousTopSetKg = history?.lastWorkoutSets?.length
        ? Math.max(...history.lastWorkoutSets.map((s) => s.weightKg))
        : null;
      const referenceLoadKg = stabilizerReferenceLoadKg(
        previousTopSetKg,
        history?.estimatedE1RM ?? null,
        stabilizerRecoveryConfig
      );
      // Planned load: the block's stored target, else the weight the user will
      // realistically repeat (recent top set). No reference → never warn
      // (missing-anchor rule inside evaluateStabilizerWarning).
      const plannedLoadKg =
        block.targetWeightKg > 0 ? block.targetWeightKg : previousTopSetKg;

      let worst: ReturnType<typeof evaluateStabilizerWarning> = null;
      for (const muscle of required) {
        // A dismissed warning stays dismissed for the session ('proceeded'
        // keeps the banner up — more sets may follow).
        if (stabilizerWarningsState[`${block.id}:${muscle}`]?.response === 'dismissed') continue;
        const recovery = stabilizerStateByMuscle.get(muscle);
        if (!recovery) continue;
        const warning = evaluateStabilizerWarning({
          muscle,
          recovery,
          plannedLoadKg,
          referenceLoadKg,
          config: stabilizerRecoveryConfig,
        });
        if (warning && (!worst || warning.readinessRatio < worst.readinessRatio)) {
          worst = warning;
        }
      }
      if (!worst) return null;

      return {
        muscle: worst.muscle,
        displayName: STANDARD_MUSCLE_DISPLAY_NAMES[worst.muscle],
        readinessRatio: worst.readinessRatio,
        intensityRatio: worst.intensityRatio,
        // "Drop to N%": a load a step under the intensity gate.
        suggestedLoadKg:
          worst.referenceLoadKg *
          Math.max(0.1, stabilizerRecoveryConfig.stabilizerIntensityThreshold - 0.1),
        hoursSinceLoaded: worst.hoursSinceLoaded,
        estimatedReadyAt: worst.estimatedReadyAt?.toISOString() ?? null,
        mitigations:
          STABILIZER_MITIGATIONS[worst.muscle as StabilizerTrackedMuscle] ?? [],
        plannedLoadKg: worst.plannedLoadKg,
        referenceLoadKg: worst.referenceLoadKg,
      };
    },
    [
      stabilizerRecoveryConfig,
      exerciseHistories,
      stabilizerWarningsState,
      stabilizerStateByMuscle,
    ]
  );

  const stabilizerWarningsByBlockId = useMemo(() => {
    const map = new Map<string, StabilizerWarningView>();
    for (const block of blocks) {
      if (skippedBlockIds.has(block.id)) continue;
      const warning = stabilizerWarningForBlock(block);
      if (warning) map.set(block.id, warning);
    }
    return map;
  }, [blocks, skippedBlockIds, stabilizerWarningForBlock]);

  // Log each warning once per (block, muscle) per session — but only once its
  // banner is actually ON SCREEN. A computed warning is not a shown warning:
  // upcoming blocks render in the compact "Up next" list (no card, no banner)
  // and collapsed cards hide their content, so logging those as 'shown' would
  // poison calibration data with warnings the user never saw. Visibility here
  // mirrors the render rules: full card (current block, or a block with
  // logged working sets — isBlockInMainList) and not collapsed. The row is
  // patched with the user's response later.
  useEffect(() => {
    if (!session || phase !== 'workout') return;
    for (const [blockId, warning] of Array.from(stabilizerWarningsByBlockId.entries())) {
      const key = `${blockId}:${warning.muscle}`;
      if (stabilizerWarningsState[key]) continue;
      const index = blocks.findIndex((b) => b.id === blockId);
      if (index < 0) continue;
      const inMainList =
        index === currentBlockIndex ||
        completedSets.some(
          (s) => s.exerciseBlockId === blockId && !s.isWarmup && s.setType !== 'warmup'
        );
      const isCollapsed = allCollapsed || collapsedBlocks.has(blockId);
      if (!inMainList || isCollapsed) continue;
      const eventId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      recordStabilizerWarningShown(blockId, warning.muscle, eventId);
      void enqueueStabilizerWarningShown(createUntypedClient(), {
        eventId,
        userId: session.userId,
        sessionId: session.id,
        exerciseId: blocks[index]?.exerciseId ?? null,
        warning: {
          muscle: warning.muscle,
          readinessRatio: warning.readinessRatio,
          intensityRatio: warning.intensityRatio,
          plannedLoadKg: warning.plannedLoadKg,
          referenceLoadKg: warning.referenceLoadKg,
        },
      });
    }
  }, [
    session,
    phase,
    blocks,
    currentBlockIndex,
    completedSets,
    allCollapsed,
    collapsedBlocks,
    stabilizerWarningsByBlockId,
    stabilizerWarningsState,
    recordStabilizerWarningShown,
  ]);

  const handleStabilizerWarningDismiss = useCallback(
    (blockId: string, muscle: StandardMuscleGroup) => {
      const record = stabilizerWarningsState[`${blockId}:${muscle}`];
      recordStabilizerWarningResponse(blockId, muscle, 'dismissed');
      if (record?.eventId) {
        void enqueueStabilizerWarningResponse(createUntypedClient(), record.eventId, 'dismissed');
      }
    },
    [stabilizerWarningsState, recordStabilizerWarningResponse]
  );

  // The injury/tweak tag's moment-capture: full mover + stabilizer readiness
  // at report time, embedded in each joint_pain_events row. Fresh clock per
  // capture (the report moment, not the session-start stamp).
  const buildReadinessSnapshotNow = useCallback(
    () => buildReadinessSnapshot(recoveryHistorySessions, clockNow(), stabilizerRecoveryConfig),
    [recoveryHistorySessions, stabilizerRecoveryConfig]
  );

  // ---- Top-of-workout weekly-volume strip ----------------------------------
  // Stamp the rolling-window clock once on mount so the per-muscle 7-day window
  // is anchored to a stable local day across re-renders.
  const [volumeNow] = useState(() => new Date());
  // Non-skipped blocks, memoized here (before the early returns) so the hook's
  // internal memos stay stable — the render-body `activeBlocks` is a fresh
  // array each pass. Feeds the weekly-volume strip and stays a read-only view.
  const volumeLiveBlocks = useMemo(
    () => blocks.filter((b) => !skippedBlockIds.has(b.id)),
    [blocks, skippedBlockIds]
  );
  // ---- Session duration estimate -------------------------------------------
  // "How much longer is this?" — one estimate feeding the header pill, the
  // finish card, and the add-exercise picker's "+N min". Declared before the
  // early returns so the memo obeys the rules of hooks.
  const durationBlocks = useMemo(
    () => toDurationBlocks(blocks, completedSets, skippedBlockIds),
    [blocks, completedSets, skippedBlockIds]
  );
  // Elapsed feeds pace calibration, so the estimate re-derives each tick. It's
  // a handful of arithmetic over the block list — the page already re-renders
  // every second for the timer.
  const durationEstimate = useMemo(() => {
    const elapsedSeconds = timerStartedAt ? workoutTimer.elapsedSeconds : 0;
    return estimateWorkoutDuration(durationBlocks, {
      elapsedSeconds,
      // Time already served in the current rest, so the readout counts down
      // through a rest instead of climbing and snapping back on the next set.
      // Read off the wall clock (frozen at pausedAtMs while paused) rather than
      // elapsed — the window opens at the last logged set, so pauses taken
      // earlier in the session are outside it and can't eat the credit.
      secondsSinceLastSet: secondsSinceLastSet(
        completedSets,
        Date.now(),
        workoutTimer.pausedAtMs
      ),
    });
    // Re-derives on each timer tick; while paused the tick stops and
    // pausedAtMs pins the rest measurement, so the estimate holds steady.
  }, [
    durationBlocks,
    completedSets,
    timerStartedAt,
    workoutTimer.elapsedSeconds,
    workoutTimer.pausedAtMs,
  ]);

  // What the add-exercise picker shows while the user browses: the session
  // duration it would have once the pending selection lands, and the cost of
  // that selection on its own.
  const pickerSessionDuration = useMemo(() => {
    // Context lets the estimate include the warmup protocol the add path will
    // actually generate (first exercise per not-yet-warm muscle) — without it
    // the promised time undershoots the post-add estimate by the warmup bill.
    const addedSeconds = estimatePendingAdditionSeconds(durationBlocks, selectedExercisesToAdd, {
      blocks,
      completedSets,
    });
    const baseSeconds =
      durationEstimate.remainingSets > 0 || durationEstimate.totalSets > 0
        ? durationEstimate.projectedTotalSeconds
        : 0;
    const totalSeconds = baseSeconds + addedSeconds;
    if (totalSeconds <= 0) return null;
    return {
      totalLabel: formatDurationEstimate(totalSeconds),
      deltaLabel: addedSeconds > 0 ? formatDurationDelta(addedSeconds) : null,
    };
  }, [durationBlocks, durationEstimate, selectedExercisesToAdd, blocks, completedSets]);

  // Rolling-7-day credited sets (history + this session) vs the MEV–MRV band,
  // for the coarse muscles this workout trains. Shares the readiness sheet's
  // cached history query and volume model, so the strip and the sheet agree.
  const { rows: weeklyVolumeRows, isLoading: weeklyVolumeLoading } = useWorkoutMuscleVolume({
    liveBlocks: volumeLiveBlocks,
    liveSets: completedSets,
    now: volumeNow,
    // Don't let a cached history query freeze the day's card order before the
    // workout itself (blocks + resumed sets) has hydrated.
    liveDataReady: phase !== 'loading',
  });

  // One concrete remedy per muscle the projection leaves under its minimum
  // (and recovery still allows fixing today): add sets to a direct block, or
  // add an exercise. Recomputes live, so applying a suggestion makes it
  // disappear as the projection crosses the band minimum. Only the muscles
  // this session trains — the same scope as the projection digest.
  const volumeDeficitSuggestions = useMemo(() => {
    if (weeklyVolumeLoading) return [];
    return buildDeficitSuggestions(
      weeklyVolumeRows
        .filter((r) => r.trainedThisSession)
        .map((r) => ({
          muscle: r.muscle as CoarseMuscle,
          displayName: r.displayName,
          projectedSets: r.projectedSets,
          mev: r.band.mev,
          projectedUnderMin: r.projectedZone === 'below_mev',
          deficitLockedIn: r.deficitLockedIn,
        })),
      volumeLiveBlocks.map(
        (b): SuggestionBlock => ({
          blockId: b.id,
          exerciseName: b.exercise.name,
          primaryMuscle: b.exercise.primaryMuscle,
          secondaryMuscles: b.exercise.secondaryMuscles || [],
          targetSets: b.targetSets,
        })
      )
    );
  }, [weeklyVolumeRows, weeklyVolumeLoading, volumeLiveBlocks]);

  // ---- Joint pain: pattern notices per exercise ----------------------------
  useEffect(() => {
    if (phase !== 'workout' || !session) return;
    let cancelled = false;
    const supabase = createUntypedClient();
    const cutoff = new Date(Date.now() - 42 * 24 * 60 * 60 * 1000).toISOString();
    supabase
      .from('joint_pain_events')
      .select('exercise_id, joint, created_at')
      .eq('user_id', session.userId)
      .not('exercise_id', 'is', null)
      .gte('created_at', cutoff)
      .then(({ data, error: fetchError }: {
        data: { exercise_id: string; joint: string; created_at: string }[] | null;
        error: { message: string } | null;
      }) => {
        if (cancelled) return;
        if (fetchError) {
          // Table may not exist yet (migration lag) — the notice is optional.
          return;
        }
        const grouped: Record<string, ExercisePainEvent[]> = {};
        for (const row of data ?? []) {
          (grouped[row.exercise_id] ??= []).push({
            joint: row.joint,
            occurredAt: new Date(row.created_at),
          });
        }
        setPainEventsByExercise(grouped);
      });
    return () => {
      cancelled = true;
    };
  }, [phase, session]);

  const painNoticeForExercise = useCallback(
    (exerciseId: string): { joint: string; count: number } | null => {
      void painNoticeDismissTick; // recompute after a dismissal
      const events = painEventsByExercise[exerciseId];
      if (!events || events.length === 0) return null;
      return getExercisePainPattern(events, getPainNoticeDismissedAt(exerciseId), new Date());
    },
    [painEventsByExercise, painNoticeDismissTick]
  );

  const handleCheckInComplete = async (
    checkInData?: PreWorkoutCheckIn,
    opts?: { startSession?: boolean }
  ) => {
    const startSession = opts?.startSession ?? true;
    try {
      const supabase = createUntypedClient();

      // Only (re)start the session on the workout-start path. The optional
      // in-workout readiness logger must NOT reset state/started_at.
      const updateData: Record<string, unknown> = startSession
        ? { state: 'in_progress', started_at: new Date().toISOString() }
        : {};
      
      // If we have check-in data, save it
      if (checkInData) {
        updateData.pre_workout_check_in = {
          sleepHours: checkInData.sleepHours,
          sleepQuality: checkInData.sleepQuality,
          stressLevel: checkInData.stressLevel,
          nutritionRating: checkInData.nutritionRating,
          bodyweightKg: checkInData.bodyweightKg,
          readinessScore: checkInData.readinessScore,
          temporaryInjuries: checkInData.temporaryInjuries,
        };

        // Keep the local session in sync so readiness modulation applies
        // immediately (not just after a reload).
        setSession(prev => (prev ? { ...prev, preWorkoutCheckIn: checkInData } : prev));
        
        // Set temporary injuries in state so they carry over to workout
        if (checkInData.temporaryInjuries && checkInData.temporaryInjuries.length > 0) {
          setTemporaryInjuries(
            checkInData.temporaryInjuries.map(i => ({
              area: i.area,
              severity: i.severity,
            }))
          );
        }
        
        // If bodyweight was provided, also log it to weight log
        if (checkInData.bodyweightKg) {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const today = getLocalDateString();
            await supabase
              .from('weight_log')
              .upsert(
                {
                  user_id: user.id,
                  weight: checkInData.bodyweightKg,
                  unit: 'kg',
                  logged_at: today,
                },
                { onConflict: 'user_id,logged_at' }
              );
          }
        }
        
        // Auto-adjust exercises if injuries were reported
        if (checkInData.temporaryInjuries && checkInData.temporaryInjuries.length > 0) {
          const injuriesForAi = checkInData.temporaryInjuries.map(i => ({
            area: i.area,
            severity: i.severity,
          }));
          
          // Schedule auto-adjust after state updates
          setTimeout(() => {
            autoAdjustForInjuries(injuriesForAi);
          }, 500);
          
          // Regenerate AI coach notes with injury context
          regenerateAiCoachNotes(injuriesForAi);
        }
      }
      
      if (Object.keys(updateData).length > 0) {
        await supabase
          .from('workout_sessions')
          .update(updateData)
          .eq('id', sessionId);
      }

      if (startSession) {
        const startedAt = updateData.started_at as string;
        setSession(prev => prev ? { ...prev, startedAt, state: 'in_progress' } : prev);
        setPhase('workout');
      }
    } catch (err) {
      console.error('Failed to update session:', err);
      if (startSession) setPhase('workout'); // Continue anyway
    }
  };

  // Bodyweight used for bodyweight-exercise load math (Bodyweight/Weighted/
  // Assisted modes and effective load). Freshest source wins: a weight typed
  // into this session's pre-workout check-in, then today's weigh-in, then the
  // most recent one on record. Without this the control disappeared entirely
  // whenever the lifter hadn't weighed in today.
  const currentBodyweightKg =
    session?.preWorkoutCheckIn?.bodyweightKg ||
    todayCheckInData?.bodyweightKg ||
    latestBodyweightKg ||
    undefined;

  // Mid-workout weigh-in from ExerciseCard's no-bodyweight-on-record state.
  // Persists exactly like the pre-workout check-in path (upsert into today's
  // weight_log row), then updates local state so currentBodyweightKg resolves
  // and the Weighted/Assisted control appears without leaving the workout.
  // Identity-stable: the card's memo comparator never compares callbacks.
  const handleBodyweightLogged = useCallback(async (weightKg: number) => {
    const supabase = createUntypedClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');
    const { error } = await supabase
      .from('weight_log')
      .upsert(
        {
          user_id: user.id,
          weight: weightKg,
          unit: 'kg',
          logged_at: getLocalDateString(),
        },
        { onConflict: 'user_id,logged_at' }
      );
    if (error) throw error;
    setLatestBodyweightKg(weightKg);
    // Today's weigh-in also pre-fills the check-in form, same as a Body-tab
    // entry made before the session would have.
    setTodayCheckInData(prev => ({ ...(prev ?? {}), bodyweightKg: weightKg }));
  }, []);

  // Readiness easing for this session (Phase 1.3): computed from the
  // check-in's readiness score, threaded into ExerciseCard (RIR chips +
  // suggestion banner reason).
  const readinessScore = session?.preWorkoutCheckIn?.readinessScore;
  const baseReadinessModulation = useMemo(
    () =>
      typeof readinessScore === 'number' && readinessScore > 0
        ? applyReadinessModulation(readinessScore)
        : null,
    [readinessScore]
  );
  // "Train as planned" zeroes the modulation for the rest of the session
  // (session-local; the check-in itself is untouched).
  const readinessModulation = readinessOverridden ? null : baseReadinessModulation;

  // The EFFECTIVE target RIR for a block — calibration-adjusted, then eased
  // by readiness, clamped to the chip range. MUST mirror ExerciseCard's
  // effectiveTargetRir derivation exactly: rest modulation and the banner
  // grade "harder than target" against the same number or they disagree
  // about the same set.
  const effectiveTargetRirForBlock = useCallback(
    (block: ExerciseBlockWithExercise): number => {
      const adjusted = calibrationEngineRef.current.getAdjustedRIR(
        block.exercise.name,
        block.targetRir
      );
      const base = adjusted.hasAdjustment ? adjusted.prescribedRIR : block.targetRir;
      return Math.max(0, Math.min(4, base + (readinessModulation?.rirDelta ?? 0)));
    },
    [readinessModulation]
  );

  const handleSetComplete = async (data: {
    weightKg: number;
    reps: number;
    rpe: number;
    note?: string;
    setType?: 'normal' | 'warmup' | 'dropset' | 'myorep' | 'rest_pause';
    parentSetId?: string;
    feedback?: SetFeedback;
    bodyweightData?: BodyweightData;
  }) => {
    if (!currentBlock) return null;
    beginSetTiming(); // setLogTiming: no-op if ExerciseCard already opened the row at the tap

    // Stabilizer warning response: logging a WORKING set with a warning still
    // up on this block records 'proceeded' (first response wins in the store).
    if (data.setType !== 'warmup') {
      for (const muscle of requiredStabilizersFor(currentBlock.exercise, stabilizerRecoveryConfig)) {
        const record = stabilizerWarningsState[`${currentBlock.id}:${muscle}`];
        if (record?.response === 'shown') {
          recordStabilizerWarningResponse(currentBlock.id, muscle, 'proceeded');
          void enqueueStabilizerWarningResponse(createUntypedClient(), record.eventId, 'proceeded');
        }
      }
    }

    // Determine quality - factor in form if available
    let quality: 'stimulative' | 'effective' | 'junk';
    if (data.feedback?.form === 'ugly') {
      quality = 'junk'; // Ugly form sets are junk
    } else if (data.rpe >= 7.5 && data.rpe <= 9.5) {
      quality = 'stimulative';
    } else if (data.rpe <= 5) {
      quality = 'junk';
    } else {
      quality = 'effective';
    }

    // Build quality reason
    let qualityReason = '';
    if (data.feedback) {
      const formLabel =
        data.feedback.form === 'clean'
          ? 'Clean form'
          : data.feedback.form === 'some_breakdown'
            ? 'Some form breakdown'
            : 'Form breakdown';
      qualityReason = formLabel;
    }

    const loggedAt = clockNow().toISOString();
    const setType = data.setType || 'normal';

    // Effort-modulated rest for the timer this set starts
    // (services/restPrescription): a set taken past the prescribed effort
    // earns extended rest; the note renders in the rest bar so a modulated
    // timer never looks stock. Effort is the set's resolved RIR (logged chip
    // first, then rpe — resolveLastRir's read order) graded against the SAME
    // effective target the suggestion banner uses. Dropset finales are
    // to-failure by design: base rest, no modulation.
    const restRx = prescribeRestSeconds({
      baseSeconds: currentBlock.targetRestSeconds,
      lastSetRir:
        setType === 'normal'
          ? data.feedback?.repsInTank ?? Math.max(0, rpeToRir(data.rpe))
          : undefined,
      targetRir: effectiveTargetRirForBlock(currentBlock),
    });
    const startWorkingRest = () => {
      setShowRestTimer(true);
      setRestTimerDuration(null);
      setRestAdjustmentNote(restRx.note);
      // A capture Stop already started this rest at the set's real end:
      // re-time it to the effort-modulated duration, keeping elapsed time.
      const motionRest = motionRestRef.current;
      motionRestRef.current = null;
      if (motionRest && motionRest.blockId === currentBlock.id && restTimer.isRunning) {
        const elapsedS = (Date.now() - motionRest.endedAtMs) / 1000;
        restTimer.start(Math.max(1, Math.round(restRx.seconds - elapsedS)), {
          totalSeconds: restRx.seconds,
        });
      } else {
        restTimer.start(restRx.seconds);
      }
    };

    // Offline-first persistence (P0-2): the set id is generated CLIENT-side
    // so local state, the outbox, and the eventual DB row all agree; the
    // insert either lands now ('saved') or waits in the IndexedDB outbox
    // ('queued') until connectivity returns. Local/UI state never blocks on
    // the network.
    try {
      const supabase = createUntypedClient();

      // Offline-first persistence (P0-2). The whole write path — numbering
      // probe, quality/role classification, row build, insert-or-enqueue and
      // rollback — lives in lib/training/logSet so the headless driver runs
      // the same code. Everything below this call is UI choreography.
      //
      // The set id is generated HERE and handed in, so it is the operation's
      // idempotency key: a retry re-sends the same id and the outbox's
      // ignoreDuplicates upsert makes it a no-op instead of a second set.
      const setId = crypto.randomUUID();

      // OPTIMIZATION: Don't block on pending deletes. The floor at
      // localNextSetNumber (in resolveSetNumber, logSet.ts:119) guarantees we
      // never reuse a number held by a queued set, even if the DB max is
      // stale. A delete renumber that lands AFTER our probe will move numbers
      // below ours; a probe that reads BEFORE the renumber finishes gets
      // floored anyway. The only observable effect is a temporary gap
      // (set 1, set 3) that compaction fixes on reload. Fire-and-forget so
      // delete errors are still reported by handleDeleteSet.
      if (pendingSetRenumberRef.current) {
        pendingSetRenumberRef.current.catch(() => { /* reported by handleDeleteSet */ });
      }

      const blockWorkingSets = completedSets
        .filter((s) => s.exerciseBlockId === currentBlock.id && !s.isWarmup)
        .map((s) => ({ weightKg: s.weightKg }));

      let nextSetNumber = currentSetNumber;
      const result = await logSet(
        {
          supabase,
          onPhase: markSetPhase,
          applyOptimistic: (set) => {
            nextSetNumber = set.setNumber;
            completedSetsRef.current = [...completedSetsRef.current, set];
            setCompletedSets((prevSets) => [...prevSets, set]);
            setCurrentSetNumber(set.setNumber + 1);
            logSetToStore(currentBlock.id, set);
            // setLogTiming: local commit + first frame after it (approximates paint)
            schedulePaintMark();
          },
          rollbackOptimistic: (set) => {
            completedSetsRef.current = completedSetsRef.current.filter((s) => s.id !== set.id);
            setCompletedSets((prevSets) => prevSets.filter((s) => s.id !== set.id));
            setCurrentSetNumber(set.setNumber);
            deleteSetFromStore(currentBlock.id, set.id);
          },
          onSyncState: (id, state) =>
            setSetSync((prev) => {
              if (state === 'saving') return { ...prev, [id]: 'saving' };
              return { ...prev, [id]: state };
            }),
        },
        {
          setId,
          exerciseBlockId: currentBlock.id,
          // Counted from the block's live sets, not from `currentSetNumber`.
          // The counter is choreography — it drives rest/AMRAP/"last set"
          // decisions — and it only ever moves forward, so a deleted set left
          // its number spent and every later set inherited the hole ("Set 1,
          // Set 3"). The number that reaches the DATABASE is derived from what
          // is actually logged, which is dense by construction (B1's
          // compaction) and therefore self-correcting.
          localNextSetNumber: nextSetNumberForBlock(completedSetsRef.current, currentBlock.id),
          weightKg: data.weightKg,
          reps: data.reps,
          rpe: data.rpe,
          loggedAt,
          setType,
          blockWorkingSets,
          // Stamp the location this set was actually performed at so it feeds
          // the right calibration track for local-scope exercises: this
          // exercise's own machine if one is pinned, otherwise the session's
          // gym (null = legacy/unknown).
          locationId: resolveEffectiveLocation(
            blockLocations[currentBlock.id],
            sessionLocationId
          ),
          parentSetId: data.parentSetId || null,
          note: data.note || null,
          feedback: data.feedback,
          bodyweightData: data.bodyweightData,
        }
      );

      if (result.status === 'rejected') {
        // Optimistic state was already unwound by rollbackOptimistic.
        console.error('Failed to save set:', result.error);
        setSetSync((prev) => { const next = { ...prev }; delete next[setId]; return next; });
        setError(`Failed to save set: ${result.error.message}`);
        showError('Failed to save set - please try again');
        endSetTiming(); // setLogTiming
        return null;
      }

      const newSet = result.set;
      if (result.status === 'queued') refreshOutboxCount();
      // Whether the set row exists in the DB yet — decides if the joint pain
      // event below may carry the set_log_id FK or must omit it (queued sets
      // haven't been inserted, so referencing them would violate the FK).
      const setRowPersisted = result.status === 'saved';

      // Logging a set past a pending soreness ask dismisses it for the
      // session (records null; the muscle is never re-asked). Zero extra taps.
      {
        const blockMuscle = resolvePrimaryMuscle(currentBlock.exercise?.primaryMuscle);
        if (
          blockMuscle &&
          firstBlockIdByMuscle[blockMuscle] === currentBlock.id &&
          recentMuscleSessions[blockMuscle] &&
          !muscleSorenessAsked[blockMuscle]
        ) {
          recordSorenessAsked(blockMuscle, null);
        }
      }

      // OPTIMIZATION: Defer joint pain event insert to avoid blocking the
      // critical path. It's already fire-and-forget (void), just move it off
      // the synchronous execution stack. Capture the discomfort value to
      // satisfy TypeScript's null checks in the async closure.
      if (data.feedback?.discomfort && session) {
        const capturedDiscomfort = data.feedback.discomfort;
        queueMicrotask(() => {
          insertJointPainEvent(
            supabase,
            {
              ...eventFromSetDiscomfort({
                userId: session.userId,
                sessionId: session.id,
                exerciseId: currentBlock.exerciseId,
                setLogId: setRowPersisted ? setId : null,
                discomfort: capturedDiscomfort,
              }),
              readinessSnapshot: buildReadinessSnapshotNow(),
            }
          );
        });
      }

      // Learn this gym's position from the first set logged with a fresh fix
      // (services/gymAutoSelect.shouldLearnGymPosition): a gym trained at for
      // months may have none, and could then never be picked automatically.
      if (
        !gymLearnAttemptedRef.current &&
        positionFix &&
        Date.now() - positionFix.takenAt <= 10 * 60 * 1000
      ) {
        gymLearnAttemptedRef.current = true;
        const gymId = resolveEffectiveLocation(blockLocations[currentBlock.id], sessionLocationId);
        if (shouldLearnGymPosition({ gymId, gyms: gymLocations, position: positionFix })) {
          void stampGymCoordinates(gymId);
        }
      }

      // Undo toast (P1-4) — same pattern as nutrition's delete-undo.
      addToast('success', `Set ${nextSetNumber} logged`, 5000, {
        label: 'Undo',
        onClick: () => { void undoLoggedSet(setId, currentBlock.id); },
      });

      // OPTIMIZATION: Defer PR detection off the critical path. The celebration
      // can appear a few ms later without impacting the perceived snappiness of
      // logging the next set. Capture the closure state needed for detection.
      queueMicrotask(() => {
        const prHistory = exerciseHistories[currentBlock.exerciseId];
        const pr = detectLiveSetPr({
          set: { ...data, setType },
          priorSessionSets: completedSets.filter((s) => s.exerciseBlockId === currentBlock.id),
          previousBest: prBaselineFromRecord(prHistory?.personalRecord),
          isDeload: session?.isDeload ?? false,
          exercise: currentBlock.exercise,
        });
        if (pr) {
          const unitLabel = preferences.units === 'lb' ? 'lbs' : 'kg';
          // The set that earned it (rep exercises only: e1RM never fires
          // for duration sets, whose reps field holds seconds).
          const prSetReps = getSetReps(data, currentBlock.exercise);
          const fmtKg = (kg: number) => {
            const v = convertWeightForDisplay(kg, preferences.units, 1);
            return `${Number.isInteger(v) ? v.toFixed(0) : v} ${unitLabel}`;
          };
          setPrCelebration({
            id: setId,
            exerciseName: currentBlock.exercise.name,
            ...prCelebrationCopy(pr, fmtKg, {
              beginner: beginnerMode,
              set: prSetReps !== null ? { weightKg: data.weightKg, repCount: prSetReps } : undefined,
            }),
          });
        }
      });

      // Motion capture (experimental): the "Log set" tap ends any running
      // auto capture and attaches it to this set (silently dropped when it
      // has fewer than 3 detected reps). A logged WARMUP set instead
      // discards the capture outright — warmup motion must never attach to
      // anything or bleed into the next working set.
      if (setType === 'warmup') {
        discardMotionCapture();
      } else {
        collectMotionForSet(setId, currentBlock.exerciseId);
      }

      // Dropset logic: check if we need to show dropset prompt instead of rest timer
      const dropsetsConfigured = (currentBlock.dropsetsPerSet ?? 0) > 0;
      const isNormalSet = setType === 'normal';
      const isDropsetSet = setType === 'dropset';

      if (isNormalSet && dropsetsConfigured) {
        // Normal set completed with dropsets configured - show dropset prompt immediately
        // NO rest timer - dropsets should be immediate
        setPendingDropset({
          parentSetId: newSet.id,
          parentWeight: data.weightKg,
          blockId: currentBlock.id,
          dropNumber: 1,
          totalDrops: currentBlock.dropsetsPerSet ?? 1,
        });
        setShowRestTimer(false);
      } else if (isDropsetSet && pendingDropset) {
        // Just completed a dropset - check if more drops remaining
        if (pendingDropset.dropNumber < pendingDropset.totalDrops) {
          // More drops to go - update to next drop
          setPendingDropset({
            ...pendingDropset,
            parentSetId: newSet.id,
            parentWeight: data.weightKg,
            dropNumber: pendingDropset.dropNumber + 1,
          });
          setShowRestTimer(false);
        } else {
          // Final drop complete - NOW start rest timer
          setPendingDropset(null);
          startWorkingRest();
        }
      } else if (currentBlock.supersetGroupId) {
        // Superset flow (pairs, manual, rest-after-last) — decision in the pure
        // computeSupersetAdvance so the round-robin is unit-tested. completedByBlock
        // must include the just-logged set for the current block.
        setPendingDropset(null);
        const completedByBlock: Record<string, number> = {};
        for (const s of completedSets) {
          if (s.isWarmup || s.setType === 'warmup') continue;
          completedByBlock[s.exerciseBlockId] = (completedByBlock[s.exerciseBlockId] ?? 0) + 1;
        }
        completedByBlock[currentBlock.id] = (completedByBlock[currentBlock.id] ?? 0) + 1; // include this set
        const step = computeSupersetAdvance(blocks, currentBlockIndex, completedByBlock);
        if (step) {
          setShowRestTimer(step.startRest);
          if (step.startRest) {
            startWorkingRest();
          }
          if (step.nextIndex !== currentBlockIndex) {
            setCurrentBlockIndex(step.nextIndex);
            setCurrentSetNumber(step.nextSetNumber);
          }
        } else {
          // Degenerate group -> normal rest.
          startWorkingRest();
        }
      } else {
        // Normal flow - start rest timer
        setPendingDropset(null);
        startWorkingRest();
      }
      setError(null);

      // OPTIMIZATION: Block reordering can happen immediately in local state for
      // instant UI response, but the persistence can be deferred off the
      // critical path.
      if (setType !== 'warmup' && !isDraggingBlockRef.current) {
        const isWorkingSet = (s: SetLog) => !s.isWarmup && s.setType !== 'warmup';
        const hadWorkingSets = completedSets.some(
          (s) => s.exerciseBlockId === currentBlock.id && isWorkingSet(s)
        );
        if (!hadWorkingSets) {
          const startedBlockIds = new Set(
            completedSets.filter(isWorkingSet).map((s) => s.exerciseBlockId)
          );
          const prevBlocks = blocksRef.current;
          const reordered = moveJustStartedBlock(prevBlocks, startedBlockIds, currentBlock.id);
          if (reordered) {
            setBlocks(reordered);
            setCurrentBlockIndex((prevIdx) => {
              const prevId = prevBlocks[prevIdx]?.id;
              const nextIdx = reordered.findIndex((b) => b.id === prevId);
              return nextIdx >= 0 ? nextIdx : prevIdx;
            });
            // Defer the persistence off the critical path
            queueMicrotask(() => {
              persistBlockOrder(reordered);
            });
          }
        }
      }

      // OPTIMIZATION: Defer sanity checks and AMRAP calibration off the critical
      // path. These are important but don't need to block the next set's UI.
      // Capture the closure state needed for these checks.
      queueMicrotask(async () => {
        if (currentExercise && setType === 'normal') {
          const setLog = {
            exerciseName: currentExercise.name,
            weight: data.weightKg,
            reps: data.reps,
            reportedRIR: 10 - data.rpe,
            isWarmup: false,
            setNumber: currentSetNumber,
          };

          const checkContext = {
            workingWeight: currentBlock.targetWeightKg,
            currentTimestamp: new Date(),
            previousSets: currentBlockSets.map(s => ({
              exerciseName: currentExercise.name,
              weight: s.weightKg,
              reps: getSetReps(s, currentExercise) ?? 0,
              reportedRIR: 10 - s.rpe,
              isWarmup: s.isWarmup,
              setNumber: s.setNumber,
            })),
          };

          const checkResult = checkSetSanity(setLog, checkContext);
          if (checkResult) {
            setSanityCheckResult(checkResult);
          }

          // AMRAP calibration processing (deferred except for display updates)
          const repTotalExercise =
            resolveProgressionModel(
              (currentExercise as { progressionModel?: 'e1rm' | 'rep_total' | null }).progressionModel,
              exerciseHistories[currentExercise.id]?.estimableSetCount ?? 0,
              exerciseHistories[currentExercise.id]?.inestimableSetCount ?? 0
            ) === 'rep_total';
          const safetyTier = getFailureSafetyTier(currentExercise.name);
          const isLastSet = currentSetNumber >= currentBlock.targetSets;
          const isAmrapEligible =
            !repTotalExercise && safetyTier === 'push_freely' && isLastSet && data.rpe >= 9.5;

          if (isAmrapEligible) {
            const reportedRIR = 10 - data.rpe;
            const calibResult = calibrationEngineRef.current.addSetLog({
              exerciseId: currentExercise.id,
              exerciseName: currentExercise.name,
              weight: data.weightKg,
              prescribedReps: { min: currentBlock.targetRepRange[0], max: currentBlock.targetRepRange[1] },
              actualReps: data.reps,
              reportedRIR: Math.max(0, Math.round(reportedRIR)),
              wasAMRAP: true,
              timestamp: new Date(),
            });

            if (calibResult) {
              setCalibrationResult(calibResult);
              setCalibrationBlockId(currentBlock.id);

              const calibWithMeta = {
                ...calibResult,
                exerciseId: currentExercise.id,
                weightKg: data.weightKg,
                setLogId: setId,
              };
              setSessionCalibrations(prev => [...prev, calibWithMeta]);

              // Persist calibration (best-effort, deferred)
              try {
                markSetPhase('auth_getuser_sent');
                const { data: { user } } = await supabase.auth.getUser();
                markSetPhase('auth_getuser_done');
                if (user) {
                  supabase.from('amrap_calibrations').insert({
                    user_id: user.id,
                    workout_session_id: sessionId,
                    set_log_id: setId,
                    exercise_id: currentExercise.id,
                    exercise_name: calibResult.exerciseName,
                    weight_kg: data.weightKg,
                    predicted_max_reps: calibResult.predictedMaxReps,
                    actual_max_reps: calibResult.actualMaxReps,
                    bias: calibResult.bias,
                    bias_interpretation: calibResult.biasInterpretation,
                    confidence_level: calibResult.confidenceLevel,
                    data_points: calibResult.dataPoints,
                    raw_predicted_max_reps: calibResult.rawPredictedMaxReps ?? calibResult.predictedMaxReps,
                    method: calibResult.method ?? 'fatigue_adjusted_v2',
                    calibrated_at: calibResult.lastCalibrated.toISOString(),
                  }).then(({ error }: { error: Error | null }) => {
                    if (error) console.error('Failed to save AMRAP calibration:', error);
                  });
                }
              } catch (calibErr) {
                console.error('Skipping AMRAP calibration persist (offline?):', calibErr);
              }
            }
          }
          
          // Non-AMRAP comparison sets for calibration
          if (!repTotalExercise && safetyTier === 'push_freely' && !isAmrapEligible && setType === 'normal') {
            const reportedRIR = 10 - data.rpe;
            calibrationEngineRef.current.addSetLog({
              exerciseId: currentExercise.id,
              exerciseName: currentExercise.name,
              weight: data.weightKg,
              prescribedReps: { min: currentBlock.targetRepRange[0], max: currentBlock.targetRepRange[1] },
              actualReps: data.reps,
              reportedRIR: Math.max(0, Math.round(reportedRIR)),
              wasAMRAP: false,
              timestamp: new Date(),
            });
          }

          // Clear AMRAP accepted state when last set is completed
          if (isLastSet) {
            setAmrapAcceptedBlockId(null);
          }
        }
      });

      // Return the set ID for optional feedback
      endSetTiming(); // setLogTiming
      return setId;
    } catch (err) {
      console.error('Failed to save set:', err);
      setError(err instanceof Error ? err.message : 'Failed to save set - please try again');
      showError('Failed to save set - please try again');
      endSetTiming(); // setLogTiming
      return null;
    }
  };

  // Update feedback on an existing set
  const handleSetFeedbackUpdate = async (setId: string, feedback: SetFeedback) => {
    const supabase = createUntypedClient();

    // Determine quality based on feedback
    let quality: 'stimulative' | 'effective' | 'junk' = 'effective';
    if (feedback.form === 'ugly') {
      quality = 'junk';
    } else if (feedback.repsInTank <= 2) {
      quality = 'stimulative';
    }

    const qualityReason =
      feedback.form === 'clean'
        ? 'Clean form'
        : feedback.form === 'some_breakdown'
          ? 'Some form breakdown'
          : 'Form breakdown';

    // Convert RIR to RPE (rirToRpe handles all RepsInTank values incl. 3 → 7;
    // an inline ternary here previously collapsed RIR 3 to RPE 10)
    const rpe = rirToRpe(feedback.repsInTank);

    // Same write path as an edit (lib/training/logSet): a set still in the
    // outbox is patched there, and a write that cannot be delivered right now
    // is queued instead of lost. Only a real server refusal is an error — and
    // it is SAID, not just logged: a silently dropped RIR/form change looks
    // exactly like a saved one.
    let patchedQueued = false;
    try {
      const { queued, error } = await persistSetEdit(
        { supabase },
        {
          setId,
          patch: {
            feedback: JSON.stringify(feedback),
            quality,
            quality_reason: qualityReason,
            rpe,
          },
          stampEdited: false,
        }
      );
      if (error) {
        console.error('Failed to update set feedback:', error);
        showError('Could not save that change to the set — please try again');
        return;
      }
      patchedQueued = queued;
      if (queued) void reconcileSetSync();
    } catch (err) {
      console.error('Failed to update set feedback:', err);
      showError('Could not save that change to the set — please try again');
      return;
    }

    // Update local state
    setCompletedSets(prevSets =>
      prevSets.map(set =>
        set.id === setId
          ? { ...set, feedback, quality, qualityReason, rpe }
          : set
      )
    );

    // Sync to store for resume functionality
    const setToUpdate = completedSets.find(s => s.id === setId);
    if (setToUpdate) {
      updateSetInStore(setToUpdate.exerciseBlockId, setId, { feedback, quality, qualityReason, rpe });
    }

    // Discomfort newly added to an already-logged set → record the pain event.
    // A set still queued in the offline outbox has no set_logs row yet, so the
    // event omits the set_log_id FK rather than referencing a missing row.
    if (feedback.discomfort && !setToUpdate?.feedback?.discomfort && session && setToUpdate) {
      const block = blocks.find((b) => b.id === setToUpdate.exerciseBlockId);
      if (block) {
        void insertJointPainEvent(
          supabase,
          {
            ...eventFromSetDiscomfort({
              userId: session.userId,
              sessionId: session.id,
              exerciseId: block.exerciseId,
              setLogId: patchedQueued ? null : setId,
              discomfort: feedback.discomfort,
            }),
            readinessSnapshot: buildReadinessSnapshotNow(),
          }
        );
      }
    }
  };

  // Two-tap joint picker on a COMPLETED set row: merge the discomfort into the
  // set's existing feedback (or synthesize one from the logged RPE) and reuse
  // the standard feedback-update path, which also records the pain event.
  const handleSetJointPain = useCallback(
    (setId: string, discomfort: SetDiscomfort) => {
      const target = completedSets.find((s) => s.id === setId);
      if (!target) return;
      const feedback: SetFeedback = target.feedback
        ? { ...target.feedback, discomfort }
        : { repsInTank: Math.max(0, Math.min(4, Math.round(rpeToRir(target.rpe)))) as RepsInTank, form: 'clean', discomfort };
      void handleSetFeedbackUpdate(setId, feedback);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [completedSets, session, blocks]
  );

  const handleSetEdit = async (setId: string, data: { weightKg: number; reps: number; rpe: number; repsInTank?: RepsInTank; bodyweightData?: BodyweightData }) => {
    const existingSet = completedSets.find(s => s.id === setId);
    // Quality recompute + the lossy RIR/RPE resync rule live in the domain
    // module (lib/training/logSet) so an edit made by the headless driver
    // produces exactly the same row as one made in the UI.
    const { patch, quality, feedback: updatedFeedback, bodyweightData: updatedBodyweightData } =
      buildSetEditPatch(existingSet, data);

    // Update local state using functional update to avoid stale closure
    setCompletedSets(prevSets => prevSets.map(set =>
      set.id === setId
        ? {
            ...set,
            weightKg: data.weightKg,
            reps: data.reps,
            rpe: data.rpe,
            quality,
            bodyweightData: updatedBodyweightData,
            feedback: updatedFeedback ?? set.feedback,
          }
        : set
    ));

    // Sync to store for resume functionality
    if (existingSet) {
      updateSetInStore(existingSet.exerciseBlockId, setId, {
        weightKg: data.weightKg,
        reps: data.reps,
        rpe: data.rpe,
        quality,
        bodyweightData: updatedBodyweightData,
        ...(updatedFeedback ? { feedback: updatedFeedback } : {}),
      });
    }

    try {
      // An edit that cannot be delivered right now (offline, timeout, 5xx) is
      // queued by persistSetEdit, so local state and the server converge when
      // connectivity returns. `updateError` is only ever a real refusal.
      const { queued, error: updateError } = await persistSetEdit(
        { supabase: createUntypedClient() },
        { setId, patch }
      );
      if (queued) void reconcileSetSync();
      if (updateError) {
        console.error('Failed to update set:', updateError);
        setError(`Failed to update set: ${updateError.message}`);
        showError('Could not save the edit — the set on the server is unchanged');
      } else {
        setError(null);
      }
    } catch (err) {
      console.error('Failed to update set:', err);
      setError(err instanceof Error ? err.message : 'Failed to update set');
    }
  };

  const handleDeleteSet = async (setId: string) => {
    // Find the set before deleting to get the blockId for store sync
    const setToDelete = completedSetsRef.current.find(s => s.id === setId);

    // The renumbering PLAN has to exist NOW, because persistSetDeletion below
    // is handed its `changes` synchronously: the same compaction local state
    // applies must be written to the database (B1). It used to be captured
    // inside the `setCompletedSets` updater — but React only runs an updater
    // eagerly when the component has no other pending work, and this page
    // re-renders every second (workout + rest timers), so the updater usually
    // ran at the NEXT render, after `changes` had already been read as []. The
    // database kept its gap (1,3) while the screen showed 1,2. So the plan is
    // computed here from the current sets, outside the updater. The updater
    // re-plans from `prevSets` (pure, same answer) so a state update queued
    // just before this one is still respected.
    const deletionPlan = planSetDeletion(completedSetsRef.current, setId);
    const renumberChanges: SetNumberChange[] = deletionPlan?.changes ?? [];
    if (deletionPlan) completedSetsRef.current = deletionPlan.sets;
    setCompletedSets(prevSets => planSetDeletion(prevSets, setId)?.sets ?? prevSets);

    // Sync to store for resume functionality
    if (setToDelete) {
      deleteSetFromStore(setToDelete.exerciseBlockId, setId);
    }
    setSetSync(prev => { const next = { ...prev }; delete next[setId]; return next; });

    // Give back the number the deleted set was holding. `currentSetNumber` is
    // the counter behind the "Set N" logger header, the target-sets comparison
    // and AMRAP eligibility, and it only ever counts UP — so without this a
    // delete left it one past where the block actually stands. That is what
    // made the numbering jump: the next set was written as 3 with only one set
    // on the block. It is derived from the same `completedSets` snapshot
    // `setToDelete` came from, minus this set, so it lands on the dense count.
    // Only the ACTIVE block's counter is meaningful; deleting a set on some
    // other block must leave it alone.
    if (setToDelete && setToDelete.exerciseBlockId === currentBlock?.id) {
      setCurrentSetNumber(
        nextSetNumberForBlock(
          deletionPlan?.sets ?? completedSets.filter(s => s.id !== setId),
          setToDelete.exerciseBlockId
        )
      );
    }

    const persist = (async () => {
      try {
        // One operation: the row goes, and the compaction local state just
        // applied is written with it, so the two numberings stay identical
        // (B1). The driver calls the same pair, so the harness cannot drift
        // into its own deletion semantics.
        const { queued, error: deleteError } = await persistSetDeletion(
          { supabase: createUntypedClient() },
          { setId, changes: renumberChanges }
        );
        if (queued) void reconcileSetSync();
        if (deleteError) {
          console.error('Failed to delete set:', deleteError);
          setError(`Failed to delete set: ${deleteError.message}`);
        } else {
          setError(null);
        }
      } catch (err) {
        console.error('Failed to delete set:', err);
        setError(err instanceof Error ? err.message : 'Failed to delete set');
      }
    })();

    // Published so the next logged set can wait for it — see the await in
    // handleSetComplete. Cleared once settled so the wait costs nothing in the
    // usual case where no delete is outstanding.
    pendingSetRenumberRef.current = persist;
    try {
      await persist;
    } finally {
      if (pendingSetRenumberRef.current === persist) pendingSetRenumberRef.current = null;
    }
  };

  /** Undo the just-logged set (toast action, P1-4). */
  const undoLoggedSet = async (setId: string, _blockId: string) => {
    // An undone set's PR celebration is no longer earned — pull it down.
    setPrCelebration((prev) => (prev?.id === setId ? null : prev));
    // No counter adjustment here: handleDeleteSet already returns the number to
    // the block's dense count. Decrementing again would double-count the undo.
    await handleDeleteSet(setId);
  };

  // Auto-adjust message state
  const [autoAdjustMessage, setAutoAdjustMessage] = useState<string | null>(null);

  // Auto-swap or remove exercises based on injuries using intelligent injury-aware swapper
  const autoAdjustForInjuries = async (injuries: { area: string; severity: 1 | 2 | 3 }[]) => {
    if (injuries.length === 0 || blocks.length === 0) return;
    
    const supabase = createUntypedClient();
    const adjustments: string[] = [];
    
    // Convert to InjuryContext format
    const injuryContexts: InjuryContext[] = injuries.map(i => ({
      area: i.area as InjuryArea,
      severity: i.severity
    }));
    
    // Fetch all exercises if not already loaded
    let exercisesToUse = availableExercises;
    if (exercisesToUse.length === 0) {
      const { data: allExercises } = await supabase
        .from('exercises')
        .select('id, name, primary_muscle, secondary_muscles, mechanic, equipment_required, default_rep_range, default_rir, is_bodyweight, hypertrophy_tier, exercise_type')
        .is('deleted_at', null) // hide merge-soft-deleted duplicates
        .order('name');

      if (allExercises) {
        exercisesToUse = allExercises;
        setAvailableExercises(allExercises);
      }
    }
    
    if (exercisesToUse.length === 0) {
      console.error('No exercises available for swap');
      return;
    }
    
    // Build full exercise list from available exercises
    const fullExercises: Exercise[] = exercisesToUse.map(ex => ({
      id: ex.id,
      name: ex.name,
      primaryMuscle: ex.primary_muscle,
      secondaryMuscles: ex.secondary_muscles || [],
      mechanic: ex.mechanic,
      defaultRepRange: [8, 12] as [number, number],
      defaultRir: 2,
      minWeightIncrementKg: 2.5,
      formCues: [],
      commonMistakes: [],
      setupNote: '',
      movementPattern: '',
      equipmentRequired: ex.equipment_required || [],
      isBodyweight: ex.is_bodyweight ?? undefined,
    }));

    // Get auto-swap results from the intelligent swapper, constrained to the
    // selected location's equipment so a swap never lands on gear the user
    // doesn't have.
    const workoutExercises = blocks.map(b => ({ id: b.id, exercise: b.exercise }));
    const swapResults = autoSwapForInjuries(
      workoutExercises,
      fullExercises,
      injuryContexts,
      locationUnavailableEquipmentIds
    );
    
    if (swapResults.length === 0) return;
    
    for (const result of swapResults) {
      const block = blocks.find(b => b.id === result.originalId);
      if (!block) continue;
      
      if (result.action === 'swapped' && result.replacement) {
        // Fetch full exercise data from database
        try {
          const { data: fullExData } = await supabase
            .from('exercises')
            .select('*')
            .eq('id', result.replacement.id)
            .single();
          
          if (fullExData) {
            // Update in database
            await supabase
              .from('exercise_blocks')
              .update({ exercise_id: result.replacement.id })
              .eq('id', block.id);
            
            // Update local state. Same mapping as the session load, so the
            // swapped-in exercise carries its bodyweight metadata.
            const completeExercise = mapLoadedExerciseRow(fullExData as LoadedExerciseRow);

            setBlocks(prevBlocks => prevBlocks.map(b =>
              b.id === block.id
                ? { ...b, exerciseId: result.replacement!.id, exercise: completeExercise }
                : b
            ));

            adjustments.push(`${result.originalName} → ${result.replacement.name}`);
          }
        } catch (err) {
          console.error('Failed to auto-swap exercise:', err);
        }
      } else if (result.action === 'removed') {
        // No safe alternative - remove the exercise
        try {
          // Delete from database
          await supabase
            .from('exercise_blocks')
            .delete()
            .eq('id', block.id);
          
          // Update local state
          setBlocks(prevBlocks => prevBlocks.filter(b => b.id !== block.id));
          
          adjustments.push(`Removed ${result.originalName}`);
        } catch (err) {
          console.error('Failed to remove exercise:', err);
        }
      }
    }
    
    // Show adjustment message
    if (adjustments.length > 0) {
      setAutoAdjustMessage(`Auto-adjusted for injury: ${adjustments.join('; ')}`);
      // Clear message after 8 seconds
      setTimeout(() => setAutoAdjustMessage(null), 8000);
    }
  };

  // Handle applying injuries and saving to session
  const handleApplyInjuries = async () => {
    try {
      const supabase = createUntypedClient();
      
      // Update session's pre_workout_check_in with temporary injuries
      const { data: sessionData } = await supabase
        .from('workout_sessions')
        .select('pre_workout_check_in')
        .eq('id', sessionId)
        .single();
      
      const existingCheckIn = sessionData?.pre_workout_check_in || {};
      
      await supabase
        .from('workout_sessions')
        .update({
          pre_workout_check_in: {
            ...existingCheckIn,
            temporaryInjuries: temporaryInjuries,
          },
        })
        .eq('id', sessionId);
      
      // Auto-adjust exercises based on injuries
      await autoAdjustForInjuries(temporaryInjuries);
      
      // Regenerate AI coach notes with the updated injury context
      if (temporaryInjuries.length > 0) {
        regenerateAiCoachNotes(temporaryInjuries);
      }
      
      setShowInjuryModal(false);
    } catch (err) {
      console.error('Failed to save injury data:', err);
      setShowInjuryModal(false);
    }
  };

  const handleTargetSetsChange = async (blockId: string, newTargetSets: number): Promise<void | false> => {
    // Clamp to the DB CHECK range (1..10) and never below the sets already
    // logged for the block — a target under the logged count would render the
    // block "complete with missing sets" and corrupt next-session planning.
    const loggedCount = completedSets.filter(
      (s) => s.exerciseBlockId === blockId && !s.isWarmup && s.setType !== 'warmup'
    ).length;
    const targetSets = Math.min(10, Math.max(1, loggedCount, newTargetSets));

    const prevTargetSets = blocks.find((b) => b.id === blockId)?.targetSets;
    if (prevTargetSets === undefined || targetSets === prevTargetSets) return;

    // Update local state immediately
    setBlocks(prevBlocks => prevBlocks.map(block =>
      block.id === blockId
        ? { ...block, targetSets }
        : block
    ));

    // Persist with the same offline posture as set logging (P0-2): a
    // connectivity failure queues the patch (idempotent — keyed per block, so
    // repeated adjustments replace each other) instead of erroring mid-workout;
    // only a real server rejection rolls the optimistic change back.
    const rollback = () =>
      setBlocks(prevBlocks => prevBlocks.map(block =>
        block.id === blockId ? { ...block, targetSets: prevTargetSets } : block
      ));
    const entryId = `block-target-sets:${blockId}`;
    const enqueue = async () => {
      await enqueueRowUpdate(entryId, 'exercise_blocks', blockId, {
        target_sets: targetSets,
      });
      refreshOutboxCount();
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueue();
        setError(null);
        return;
      }

      // An earlier adjustment for this block is still queued (edit-before-
      // sync): merge the new value into the queued patch and let the flush
      // deliver it — a direct write here could later be clobbered when the
      // stale queued patch flushes after it.
      if (await updateQueuedSet(entryId, { target_sets: targetSets })) {
        refreshOutboxCount();
        setError(null);
        return;
      }

      const supabase = createUntypedClient();
      const { error: updateError } = await supabase
        .from('exercise_blocks')
        .update({ target_sets: targetSets })
        .eq('id', blockId);

      if (updateError && isNetworkError(updateError)) {
        // Connectivity died mid-write: queue it, keep the optimistic state.
        await enqueue();
        setError(null);
      } else if (updateError) {
        console.error('Failed to update target sets:', updateError);
        rollback();
        setError(`Failed to update sets: ${updateError.message}`);
        showError('Could not update sets — please try again');
        return false;
      } else {
        setError(null);
      }
    } catch (err) {
      console.error('Failed to update target sets:', err);
      // Thrown fetch failures are connectivity-shaped too — queue, don't error.
      if (isNetworkError(err instanceof Error ? err : { message: String(err) })) {
        await enqueue();
        setError(null);
      } else {
        rollback();
        setError(err instanceof Error ? err.message : 'Failed to update sets');
        return false;
      }
    }
  };

  // One-tap plateau action: update the block's target rep range (same
  // local-state + exercise_blocks update path as target sets / notes).
  const handleRepRangeChange = async (blockId: string, range: [number, number]) => {
    // Update local state immediately
    setBlocks(prevBlocks => prevBlocks.map(block =>
      block.id === blockId
        ? { ...block, targetRepRange: range }
        : block
    ));

    // Update in database
    try {
      const supabase = createUntypedClient();
      const { error: updateError } = await supabase
        .from('exercise_blocks')
        .update({ target_rep_range: range })
        .eq('id', blockId);

      if (updateError) {
        console.error('Failed to update rep range:', updateError);
        setError(`Failed to update rep range: ${updateError.message}`);
      } else {
        setError(null);
        showSuccess(`Rep range updated to ${range[0]}–${range[1]}`);
      }
    } catch (err) {
      console.error('Failed to update rep range:', err);
      setError(err instanceof Error ? err.message : 'Failed to update rep range');
    }
  };

  const handleBlockNoteUpdate = async (blockId: string, note: string | null) => {
    // Update local state immediately
    setBlocks(prevBlocks => prevBlocks.map(block =>
      block.id === blockId
        ? { ...block, note }
        : block
    ));

    // Update in database
    try {
      const supabase = createUntypedClient();
      const { error: updateError } = await supabase
        .from('exercise_blocks')
        .update({ note })
        .eq('id', blockId);

      if (updateError) {
        console.error('Failed to update exercise note:', updateError);
        setError(`Failed to update note: ${updateError.message}`);
      } else {
        setError(null);
      }
    } catch (err) {
      console.error('Failed to update exercise note:', err);
      setError(err instanceof Error ? err.message : 'Failed to update note');
    }
  };

  // Toggle individual exercise collapse
  const toggleBlockCollapse = useCallback((blockId: string) => {
    setCollapsedBlocks(prev => {
      const next = new Set(prev);
      if (next.has(blockId)) {
        next.delete(blockId);
      } else {
        next.add(blockId);
      }
      return next;
    });
  }, []);

  // Long press handlers for drag reorder
  const handleBlockLongPressStart = useCallback((index: number, clientY: number) => {
    longPressTimerRef.current = setTimeout(() => {
      // Save current collapse state before collapsing all for drag mode
      preCollapseStateRef.current = {
        allCollapsed,
        collapsedBlocks: new Set(collapsedBlocks),
      };

      // Get the element being dragged and its dimensions
      const element = document.querySelector(`[data-block-index="${index}"]`) as HTMLElement;
      if (element) {
        const rect = element.getBoundingClientRect();
        setDraggedBlockRect(rect);
        // Calculate offset from touch point to top of element - keeps preview under finger
        const touchOffset = clientY - rect.top;
        setDragTouchOffset(touchOffset);
        dragTouchOffsetRef.current = touchOffset;
        // Position preview so it stays under the finger
        setDragPosition({ x: rect.left, y: clientY - touchOffset });
      }

      setDraggedBlockIndex(index);
      setDraggedBlockId(blocksRef.current[index]?.id ?? null);
      setIsDraggingBlock(true);
      // Arm the drop latch synchronously — a release can land before the
      // ref-sync effect has run.
      isDraggingBlockRef.current = true;
      // Collapse all exercises for iPhone-style drag mode
      setAllCollapsed(true);

      if (navigator.vibrate) {
        navigator.vibrate(50);
      }
    }, 150); // short hold to activate drag — it's a dedicated touch-none handle, so a
             // long delay isn't needed to disambiguate from scrolling; keep just enough
             // to avoid a stray tap collapsing everything into drag mode
  }, [allCollapsed, collapsedBlocks]);

  const handleBlockLongPressEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  // Calculate the target index based on current drag position. Reads the
  // data-block-index attribute (rather than the DOM position) because the
  // list is rendered in two sections (started/current cards + the "Up next"
  // rows), so DOM order is not guaranteed to match block order.
  const calculateDragTargetIndex = useCallback((clientY: number): number => {
    if (!exerciseListRef.current || draggedBlockIndex === null) return draggedBlockIndex ?? 0;

    const listItems = exerciseListRef.current.querySelectorAll('[data-block-index]');
    let targetIndex = draggedBlockIndex;

    for (let i = 0; i < listItems.length; i++) {
      const item = listItems[i] as HTMLElement;
      const itemIndex = Number(item.dataset.blockIndex);
      if (Number.isNaN(itemIndex)) continue;
      const rect = item.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;

      if (clientY < midY) {
        targetIndex = itemIndex;
        break;
      }
      targetIndex = itemIndex + 1;
    }

    // Clamp to valid range
    return Math.max(0, Math.min(targetIndex, blocks.length - 1));
  }, [draggedBlockIndex, blocks.length]);

  const handleBlockDragMove = useCallback((clientY: number) => {
    if (!isDraggingBlock || draggedBlockIndex === null) return;

    // Update floating preview position - use touch offset to keep preview under finger
    if (draggedBlockRect) {
      setDragPosition({
        x: draggedBlockRect.left,
        y: clientY - dragTouchOffset
      });
    }

    // Calculate which position the item would drop at
    const targetIndex = calculateDragTargetIndex(clientY);
    if (targetIndex !== dragOverBlockIndex && targetIndex !== draggedBlockIndex) {
      setDragOverBlockIndex(targetIndex);
    }
  }, [isDraggingBlock, draggedBlockIndex, draggedBlockRect, dragTouchOffset, calculateDragTargetIndex, dragOverBlockIndex]);

  // Use refs to access latest values in document event listeners
  const draggedBlockIndexRef = useRef(draggedBlockIndex);
  const draggedBlockRectRef = useRef(draggedBlockRect);
  const dragOverBlockIndexRef = useRef(dragOverBlockIndex);

  // Keep refs in sync with state
  useEffect(() => {
    isDraggingBlockRef.current = isDraggingBlock;
    draggedBlockIndexRef.current = draggedBlockIndex;
    draggedBlockRectRef.current = draggedBlockRect;
    dragOverBlockIndexRef.current = dragOverBlockIndex;
  }, [isDraggingBlock, draggedBlockIndex, draggedBlockRect, dragOverBlockIndex]);

  // Serializes the order saves below. Drops are no longer blocked on the write,
  // so a second reorder can be requested while the first is still in flight;
  // interleaving the two would let the older write land last and leave the DB
  // holding an order the user never saw. Saves run one at a time, and a save
  // that a newer one has already superseded is skipped — every write covers
  // every block, so only the newest order matters.
  const orderSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const orderSaveSeqRef = useRef(0);

  // Persist the new block order. exercise_blocks."order" (the column the loader
  // sorts by) is UNIQUE per session, so write in two passes — park every block
  // on a temporary offset first, then write the final 1..n values — to avoid
  // transient unique-constraint collisions mid-update. Each pass fans out in
  // parallel: within a pass the targets are already collision-free, so the cost
  // is two round-trip waves rather than 2n sequential ones.
  //
  // Offline posture (same as target-sets patches): a failed or offline save is
  // queued into the outbox as per-block order patches so the order still lands
  // when connectivity returns, instead of silently reverting to the last saved
  // order on reload. The flush replays entries one row at a time, so the queue
  // carries the same park-then-final dance; entry ids are stable per block, so
  // a newer offline reorder replaces the queued rows rather than stacking.
  const persistBlockOrder = useCallback((ordered: ExerciseBlockWithExercise[]) => {
    const seq = ++orderSaveSeqRef.current;
    const ids = ordered.map((b) => b.id);

    // The flush applies entries oldest-first; the park loop is enqueued before
    // the write loop, and for same-millisecond puts the id tie-break also
    // keeps parks first ('block-order:park:' < 'block-order:write:').
    const enqueueOrder = async () => {
      for (let i = 0; i < ids.length; i++) {
        await enqueueRowUpdate(`block-order:park:${ids[i]}`, 'exercise_blocks', ids[i], {
          order: i + 1001,
        });
      }
      for (let i = 0; i < ids.length; i++) {
        await enqueueRowUpdate(`block-order:write:${ids[i]}`, 'exercise_blocks', ids[i], {
          order: i + 1,
        });
      }
    };

    orderSaveChainRef.current = orderSaveChainRef.current.then(async () => {
      if (seq !== orderSaveSeqRef.current) return; // superseded while queued
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          await enqueueOrder();
          return;
        }
        const supabase = createUntypedClient();
        const writePass = async (offset: number) => {
          const results = await Promise.all(
            ids.map((id, i) =>
              supabase.from('exercise_blocks').update({ order: i + offset }).eq('id', id)
            )
          );
          const failed = results.find((r) => r.error);
          if (failed?.error) throw failed.error;
        };
        await writePass(1001);
        await writePass(1);
        // Direct write landed: order entries a previous offline save queued
        // are stale now — drop them so a later flush can't clobber this
        // newer order with an older one.
        await Promise.all(
          ids.flatMap((id) => [
            removeQueuedSet(`block-order:park:${id}`),
            removeQueuedSet(`block-order:write:${id}`),
          ])
        );
      } catch (err) {
        console.error('Error saving reorder, queueing for outbox:', err);
        try {
          await enqueueOrder();
        } catch (queueErr) {
          // Memory-store worst case: the order reverts on the next load.
          console.error('Error queueing reorder:', queueErr);
        }
      }
    });

    return orderSaveChainRef.current;
  }, []);

  const handleBlockDragEnd = useCallback(() => {
    // A single touch/mouse release reaches this twice — once from the document
    // listener, once from the handle's own onTouchEnd/onMouseUp — and both see
    // the same pre-batch state, so without this latch the drop would be applied
    // (and persisted) twice.
    if (!isDraggingBlockRef.current) return;
    isDraggingBlockRef.current = false;

    const finalTargetIndex = dragOverBlockIndex ?? draggedBlockIndex;

    // Reorder and tear the drag down in the SAME commit. Persistence used to be
    // awaited here, which left the floating preview on screen for the length of
    // the round trips while the list underneath had already reordered — the
    // preview then re-read blocks[draggedBlockIndex] and rendered the displaced
    // exercise. The write is now fire-and-forget; the local order is the truth
    // the user sees, and a failure only means the next load re-sorts.
    if (draggedBlockIndex !== null && finalTargetIndex !== null && draggedBlockIndex !== finalTargetIndex) {
      const spliced = [...blocks];
      const [removed] = spliced.splice(draggedBlockIndex, 1);
      spliced.splice(finalTargetIndex, 0, removed);
      const newBlocks = spliced.map((b, i) => ({ ...b, order: i + 1 }));

      // Update local state immediately
      setBlocks(newBlocks);

      // Update current block index if needed
      if (currentBlockIndex === draggedBlockIndex) {
        setCurrentBlockIndex(finalTargetIndex);
      } else if (draggedBlockIndex < currentBlockIndex && finalTargetIndex >= currentBlockIndex) {
        setCurrentBlockIndex(currentBlockIndex - 1);
      } else if (draggedBlockIndex > currentBlockIndex && finalTargetIndex <= currentBlockIndex) {
        setCurrentBlockIndex(currentBlockIndex + 1);
      }

      void persistBlockOrder(newBlocks);
    }

    setDraggedBlockIndex(null);
    setDraggedBlockId(null);
    setDragOverBlockIndex(null);
    setIsDraggingBlock(false);
    setDragPosition(null);
    setDraggedBlockRect(null);

    // Restore pre-drag collapse state
    if (preCollapseStateRef.current) {
      setAllCollapsed(preCollapseStateRef.current.allCollapsed);
      setCollapsedBlocks(preCollapseStateRef.current.collapsedBlocks);
      preCollapseStateRef.current = null;
    }
  }, [draggedBlockIndex, dragOverBlockIndex, blocks, currentBlockIndex, persistBlockOrder]);

  // Identity-stable wrappers around the drag handlers and the ⋮ menu builder,
  // for the grip/menu that now live inside the memoized ExerciseCard header.
  // The card's memo comparator ignores function props, so these must never
  // change identity while always calling the freshest logic (latest-ref
  // pattern). The reorder/collapse logic itself is untouched.
  const gripHandlersRef = useRef({
    start: handleBlockLongPressStart,
    end: handleBlockLongPressEnd,
    drop: handleBlockDragEnd,
  });
  gripHandlersRef.current = {
    start: handleBlockLongPressStart,
    end: handleBlockLongPressEnd,
    drop: handleBlockDragEnd,
  };
  const handleGripDragStart = useCallback((index: number, clientY: number) => {
    gripHandlersRef.current.start(index, clientY);
  }, []);
  const handleGripDragEnd = useCallback(() => {
    gripHandlersRef.current.end();
    void gripHandlersRef.current.drop();
  }, []);
  const handleGripDragCancel = useCallback(() => {
    gripHandlersRef.current.end();
  }, []);

  // buildRowMenuItems is defined later in the render body (it reads
  // render-scope helpers); the ref is (re)assigned right after its definition.
  const rowMenuItemsBuilderRef = useRef<((index: number) => RowMenuItem[]) | null>(null);
  const getRowMenuItems = useCallback(
    (index: number) => rowMenuItemsBuilderRef.current?.(index) ?? [],
    []
  );

  // Document-level touch/mouse event listeners for drag
  useEffect(() => {
    if (!isDraggingBlock) return;

    const handleDocumentMove = (clientY: number) => {
      if (!isDraggingBlockRef.current || draggedBlockIndexRef.current === null) return;

      // Update floating preview position - use touch offset to keep preview under finger
      if (draggedBlockRectRef.current) {
        setDragPosition({
          x: draggedBlockRectRef.current.left,
          y: clientY - dragTouchOffsetRef.current
        });
      }

      // Calculate which position the item would drop at (attribute-based:
      // DOM order can differ from block order with the "Up next" section)
      if (!exerciseListRef.current) return;
      const listItems = exerciseListRef.current.querySelectorAll('[data-block-index]');
      let targetIndex = draggedBlockIndexRef.current;

      for (let i = 0; i < listItems.length; i++) {
        const item = listItems[i] as HTMLElement;
        const itemIndex = Number(item.dataset.blockIndex);
        if (Number.isNaN(itemIndex)) continue;
        const rect = item.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;

        if (clientY < midY) {
          targetIndex = itemIndex;
          break;
        }
        targetIndex = itemIndex + 1;
      }

      // Clamp to valid range
      targetIndex = Math.max(0, Math.min(targetIndex, blocks.length - 1));

      if (targetIndex !== draggedBlockIndexRef.current) {
        setDragOverBlockIndex(targetIndex);
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      handleDocumentMove(e.touches[0].clientY);
    };

    const handleMouseMove = (e: MouseEvent) => {
      handleDocumentMove(e.clientY);
    };

    const handleTouchEnd = () => {
      handleBlockDragEnd();
    };

    const handleMouseUp = () => {
      handleBlockDragEnd();
    };

    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('touchend', handleTouchEnd);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('touchend', handleTouchEnd);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingBlock, blocks.length, handleBlockDragEnd]);

  const handleExerciseSwap = async (blockId: string, newExercise: Exercise, todayOnly = false) => {
    // Capture original exercise info before swap for override tracking
    const originalBlock = blocksRef.current.find(b => b.id === blockId);
    // Sets already logged against this block were performed on the ORIGINAL
    // exercise. Re-pointing the block at the replacement would re-file them
    // (history, e1RM, PRs) under an exercise the lifter never did them on.
    const loggedSets = completedSetsRef.current.filter(s => s.exerciseBlockId === blockId);

    // Put the block back on its original exercise (in-place path only — the
    // new-block path changes local state only after its insert succeeded).
    const rollbackInPlace = () => {
      if (!originalBlock) return;
      setBlocks(prevBlocks => prevBlocks.map(block =>
        block.id === blockId
          ? { ...block, exerciseId: originalBlock.exerciseId, exercise: originalBlock.exercise }
          : block
      ));
    };

    try {
      const supabase = createUntypedClient();

      // Fetch full exercise data from database (for hypertrophy scores, equipment, etc.)
      const { data: fullExerciseData, error: fetchError } = await supabase
        .from('exercises')
        .select('*')
        .eq('id', newExercise.id)
        .single();

      if (fetchError || !fullExerciseData) {
        console.error('Failed to fetch exercise data:', fetchError);
      }
      // Create complete exercise object with all fields — the same mapping
      // the session load uses, so bodyweight metadata survives the swap. Falls
      // back to the passed exercise data when the fetch failed.
      const replacement: Exercise =
        fetchError || !fullExerciseData
          ? newExercise
          : mapLoadedExerciseRow(fullExerciseData as LoadedExerciseRow);

      let swapped = false;

      if (originalBlock && loggedSets.length > 0) {
        // The block has history: leave it (and its sets) on the original
        // exercise and give the replacement a block of its own for the sets
        // still owed.
        const loggedWorking = loggedSets.filter(
          (s) => !s.isWarmup && s.setType !== 'warmup'
        ).length;
        const remainingSets = Math.min(10, Math.max(1, originalBlock.targetSets - loggedWorking));

        // Get max order from database to avoid duplicate key error
        const { data: maxOrderResult } = await supabase
          .from('exercise_blocks')
          .select('order')
          .eq('workout_session_id', sessionId)
          .order('order', { ascending: false })
          .limit(1)
          .single();

        const { data: newBlockRow, error: blockError } = await supabase
          .from('exercise_blocks')
          .insert({
            workout_session_id: sessionId,
            exercise_id: newExercise.id,
            order: (maxOrderResult?.order || 0) + 1,
            target_sets: remainingSets,
            target_rep_range: originalBlock.targetRepRange,
            target_rir: originalBlock.targetRir,
            target_weight_kg: originalBlock.targetWeightKg,
            target_rest_seconds: originalBlock.targetRestSeconds,
            suggestion_reason: `Swapped from ${originalBlock.exercise.name}`,
            // The muscle is already warm from the sets logged on the original.
            warmup_protocol: { sets: [] },
          })
          .select()
          .single();

        if (blockError || !newBlockRow) {
          // Nothing changed locally, so there is nothing to roll back.
          console.error('Failed to swap exercise:', blockError);
          setError(`Failed to swap exercise: ${blockError?.message ?? 'no block returned'}`);
          showError('Could not swap the exercise — please try again');
          return;
        }

        const newBlock: ExerciseBlockWithExercise = {
          id: newBlockRow.id,
          workoutSessionId: newBlockRow.workout_session_id,
          exerciseId: newBlockRow.exercise_id,
          order: newBlockRow.order,
          supersetGroupId: null,
          supersetOrder: null,
          targetSets: newBlockRow.target_sets,
          targetRepRange: newBlockRow.target_rep_range,
          targetRir: newBlockRow.target_rir,
          targetWeightKg: originalBlock.targetWeightKg,
          targetRestSeconds: newBlockRow.target_rest_seconds,
          progressionType: null,
          suggestionReason: newBlockRow.suggestion_reason,
          warmupProtocol: [],
          note: null,
          dropsetsPerSet: newBlockRow.dropsets_per_set ?? 0,
          dropPercentage: newBlockRow.drop_percentage ?? 0.25,
          exercise: replacement,
        };

        // The original block is done at the sets actually logged on it, so it
        // reads complete instead of forever owing sets that moved to the
        // replacement. (With only warmups logged there is no valid smaller
        // target — the DB range is 1..10 — so it is left as planned.)
        const originalTarget =
          loggedWorking > 0 && loggedWorking < originalBlock.targetSets
            ? loggedWorking
            : originalBlock.targetSets;
        if (originalTarget !== originalBlock.targetSets) {
          const { error: shrinkError } = await supabase
            .from('exercise_blocks')
            .update({ target_sets: originalTarget })
            .eq('id', blockId);
          if (shrinkError) console.error('Failed to close out swapped block:', shrinkError);
        }

        // Replacement sits directly after the exercise it replaces.
        const withNewBlock = (list: ExerciseBlockWithExercise[]) => {
          const at = list.findIndex(b => b.id === blockId);
          const next = list.map(b => (b.id === blockId ? { ...b, targetSets: originalTarget } : b));
          next.splice(at === -1 ? next.length : at + 1, 0, newBlock);
          return next;
        };
        const reordered = withNewBlock(blocksRef.current);
        setBlocks(withNewBlock);
        setCurrentBlockIndex(reordered.findIndex(b => b.id === newBlock.id));
        setCurrentSetNumber(1);
        setPendingDropset(prev => (prev?.blockId === blockId ? null : prev));
        void persistBlockOrder(reordered);
        swapped = true;
      } else {
        // No sets logged: re-point the block in place (optimistic, rolled
        // back if the write does not land — otherwise later sets would be
        // shown under the new exercise but stored under the old one).
        setBlocks(prevBlocks => prevBlocks.map(block =>
          block.id === blockId
            ? { ...block, exerciseId: replacement.id!, exercise: replacement }
            : block
        ));

        // Update in database
        const { error: updateError } = await supabase
          .from('exercise_blocks')
          .update({ exercise_id: newExercise.id })
          .eq('id', blockId);

        if (updateError) {
          console.error('Failed to swap exercise:', updateError);
          rollbackInPlace();
          setError(`Failed to swap exercise: ${updateError.message}`);
          showError('Could not swap the exercise — please try again');
        } else {
          swapped = true;
        }
      }

      if (swapped) {
        setError(null);

        // Save exercise override to mesocycle for future sessions
        if (!todayOnly && session?.mesocycleId && originalBlock) {
          try {
            // Fetch current mesocycle overrides
            const { data: mesocycle } = await supabase
              .from('mesocycles')
              .select('exercise_overrides')
              .eq('id', session.mesocycleId)
              .single();

            const currentOverrides = (mesocycle?.exercise_overrides || []) as ExerciseOverride[];
            const updatedOverrides = addExerciseOverride(
              currentOverrides,
              originalBlock.exerciseId,
              originalBlock.exercise.name,
              newExercise.id!,
              newExercise.name
            );

            // Save updated overrides
            await supabase
              .from('mesocycles')
              .update({ exercise_overrides: updatedOverrides })
              .eq('id', session.mesocycleId);
          } catch (overrideErr) {
            // Don't fail the swap if override save fails
            console.error('Failed to save exercise override:', overrideErr);
          }
        }
      }
    } catch (err) {
      console.error('Failed to swap exercise:', err);
      if (loggedSets.length === 0) rollbackInPlace();
      setError(err instanceof Error ? err.message : 'Failed to swap exercise');
      showError('Could not swap the exercise — please try again');
    }
  };

  // Handle deleting an exercise from the workout
  const handleExerciseDelete = async (blockId: string) => {
    // Find the exercise name for the toast message
    const blockToDelete = blocks.find(b => b.id === blockId);
    const exerciseName = blockToDelete?.exercise.name || 'Exercise';

    try {
      const supabase = createUntypedClient();

      // First delete any set logs for this block
      // Note: This is redundant since we have ON DELETE CASCADE, but kept for safety
      const { error: setsError } = await supabase
        .from('set_logs')
        .delete()
        .eq('exercise_block_id', blockId);

      if (setsError) {
        console.error('Failed to delete set logs:', setsError);
        // Don't fail the operation - cascade delete will handle it
      }

      // Then delete the exercise block
      const { error: blockError } = await supabase
        .from('exercise_blocks')
        .delete()
        .eq('id', blockId);

      if (blockError) {
        console.error('Failed to delete exercise block:', blockError);
        showError(`Failed to remove ${exerciseName}: ${blockError.message}`);
        setError(`Failed to delete exercise: ${blockError.message}`);
        return;
      }

      // The block's sets go with it — everywhere they live, not just in
      // React state. A set still waiting in the outbox would otherwise flush
      // against a block that no longer exists (and be refused), and the
      // persisted store's copy keeps the resume pill counting sets that are
      // gone.
      const removedSets = completedSetsRef.current.filter(s => s.exerciseBlockId === blockId);
      for (const removed of removedSets) {
        deleteSetFromStore(blockId, removed.id);
      }
      try {
        const queuedEntries = await listOutbox();
        for (const entry of queuedEntries) {
          if (entry.table !== 'set_logs') continue;
          const belongsToBlock =
            entry.row?.exercise_block_id === blockId ||
            removedSets.some(s => s.id === setIdForOutboxEntry(entry));
          if (belongsToBlock) await removeQueuedSet(entry.id);
        }
      } catch {
        // Outbox unavailable — nothing queued to clean up.
      }
      setSetSync(prev => {
        if (!removedSets.some(s => s.id in prev)) return prev;
        const next = { ...prev };
        for (const removed of removedSets) delete next[removed.id];
        return next;
      });
      refreshOutboxCount();

      // Update local state - remove the block and update set logs. The index
      // fix-up is computed from the blocks as they are NOW (blocksRef) and
      // applied through a functional update, not from the `currentBlockIndex`
      // this handler closed over before its awaits — and not from inside the
      // setBlocks updater, where a state setter does not belong.
      const deletedIndex = blocksRef.current.findIndex(b => b.id === blockId);
      const remainingCount = blocksRef.current.filter(b => b.id !== blockId).length;
      setBlocks(prevBlocks => prevBlocks.filter(b => b.id !== blockId));
      // Keep the current block pointing at the same exercise: deleting an
      // earlier block (e.g. a swiped-away up-next row after a reorder)
      // shifts everything after it down by one.
      setCurrentBlockIndex(prevIndex => {
        if (deletedIndex !== -1 && deletedIndex < prevIndex) return prevIndex - 1;
        if (prevIndex >= remainingCount) return Math.max(0, remainingCount - 1);
        return prevIndex;
      });

      completedSetsRef.current = completedSetsRef.current.filter(s => s.exerciseBlockId !== blockId);
      setCompletedSets(prevSets => prevSets.filter(s => s.exerciseBlockId !== blockId));
      setError(null);
      showSuccess(`${exerciseName} removed from workout`);

    } catch (err) {
      console.error('Failed to delete exercise:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete exercise';
      showError(`Failed to remove ${exerciseName}: ${errorMessage}`);
      setError(errorMessage);
    }
  };

  // Toggle superset between two adjacent exercises
  const toggleSuperset = async (blockIndex: number) => {
    if (blockIndex >= blocks.length - 1) return;
    
    const block1 = blocks[blockIndex];
    const block2 = blocks[blockIndex + 1];
    
    // Check if they're already in a superset together
    const areSupersetted = block1.supersetGroupId && block1.supersetGroupId === block2.supersetGroupId;
    
    try {
      const supabase = createUntypedClient();
      
      if (areSupersetted) {
        // Remove superset - clear both blocks' superset fields
        const { error: unlinkError } = await supabase
          .from('exercise_blocks')
          .update({ superset_group_id: null, superset_order: null })
          .in('id', [block1.id, block2.id]);
        // Local state follows the database, not the tap: showing a change
        // the server does not have means it silently reverts on reload.
        if (unlinkError) throw unlinkError;

        // Update local state
        setBlocks(prevBlocks => prevBlocks.map(b => 
          b.id === block1.id || b.id === block2.id
            ? { ...b, supersetGroupId: null, supersetOrder: null }
            : b
        ));
      } else {
        // Create superset - generate a new group ID
        const newGroupId = crypto.randomUUID();
        
        const { error: firstError } = await supabase
          .from('exercise_blocks')
          .update({ superset_group_id: newGroupId, superset_order: 1 })
          .eq('id', block1.id);
        if (firstError) throw firstError;

        const { error: secondError } = await supabase
          .from('exercise_blocks')
          .update({ superset_group_id: newGroupId, superset_order: 2 })
          .eq('id', block2.id);
        if (secondError) {
          // Half a superset is worse than none: undo the first half
          // (best-effort) so the pair is not left one-sided in the database.
          await supabase
            .from('exercise_blocks')
            .update({ superset_group_id: null, superset_order: null })
            .eq('id', block1.id);
          throw secondError;
        }

        // Update local state
        setBlocks(prevBlocks => prevBlocks.map(b => {
          if (b.id === block1.id) return { ...b, supersetGroupId: newGroupId, supersetOrder: 1 };
          if (b.id === block2.id) return { ...b, supersetGroupId: newGroupId, supersetOrder: 2 };
          return b;
        }));
      }
    } catch (err) {
      console.error('Failed to toggle superset:', err);
      setError('Failed to toggle superset');
      showError(
        areSupersetted
          ? 'Could not unlink the superset — please try again'
          : 'Could not create the superset — please try again'
      );
    }
  };

  // Dissolve an entire superset cluster by its group id. Mirrors the unlink
  // branch of toggleSuperset (same columns nulled, same DB shape) but selects
  // by group rather than by two adjacent ids, so "Unlink from superset" works
  // from any member even if a drag-reorder left the pair non-adjacent.
  const unlinkSupersetGroup = async (groupId: string) => {
    if (!groupId) return;
    const memberIds = blocks.filter((b) => b.supersetGroupId === groupId).map((b) => b.id);
    if (memberIds.length === 0) return;

    setBlocks((prevBlocks) =>
      prevBlocks.map((b) =>
        b.supersetGroupId === groupId
          ? { ...b, supersetGroupId: null, supersetOrder: null }
          : b
      )
    );

    try {
      const supabase = createUntypedClient();
      await supabase
        .from('exercise_blocks')
        .update({ superset_group_id: null, superset_order: null })
        .in('id', memberIds);
    } catch (err) {
      console.error('Failed to unlink superset:', err);
      setError('Failed to unlink superset');
    }
  };

  const handleNextExercise = () => {
    // Advance to the next block with work left. Performed-order moves started
    // blocks to sit BEFORE the current one, so after a backtrack the pending
    // blocks can all be at lower indices — search forward first, then wrap.
    const nextIndex = findNextExerciseIndex();
    if (nextIndex !== -1) {
      setCurrentBlockIndex(nextIndex);
      // Resume a partially-done block at its next set, not set 1.
      setCurrentSetNumber(getSetsForBlock(blocks[nextIndex].id).length + 1);
      // Clear AMRAP accepted state when changing blocks
      setAmrapAcceptedBlockId(null);
      // Keep rest timer running - need rest between sets even when switching exercises
    }
  };

  // "Skip today" on an up-next row: persist skipped_at on the block; the block
  // stays on the session (undoable) but is excluded from progress, summary,
  // and progression/feedback derivations.
  const handleSkipBlock = async (blockId: string): Promise<void | false> => {
    setSkippedBlockIds((prev) => {
      const next = new Set(prev);
      next.add(blockId);
      return next;
    });
    try {
      const supabase = createUntypedClient();
      const { error: skipError } = await supabase
        .from('exercise_blocks')
        .update({ skipped_at: new Date().toISOString() })
        .eq('id', blockId);
      if (skipError) throw skipError;
    } catch (err) {
      console.error('Failed to skip exercise:', err);
      setSkippedBlockIds((prev) => {
        const next = new Set(prev);
        next.delete(blockId);
        return next;
      });
      showError('Could not skip the exercise. Please try again.');
      return false;
    }
  };

  const handleUnskipBlock = async (blockId: string) => {
    setSkippedBlockIds((prev) => {
      const next = new Set(prev);
      next.delete(blockId);
      return next;
    });
    try {
      const supabase = createUntypedClient();
      const { error: unskipError } = await supabase
        .from('exercise_blocks')
        .update({ skipped_at: null })
        .eq('id', blockId);
      if (unskipError) throw unskipError;
    } catch (err) {
      console.error('Failed to restore exercise:', err);
      setSkippedBlockIds((prev) => {
        const next = new Set(prev);
        next.add(blockId);
        return next;
      });
      showError('Could not restore the exercise. Please try again.');
    }
  };

  // Fetch exercises when add exercise modal opens
  const fetchExercises = async (muscle?: string) => {
    const supabase = createUntypedClient();
    let query = supabase
      .from('exercises')
      .select('id, name, primary_muscle, secondary_muscles, movement_pattern, mechanic, equipment_required, equipment_class, default_rep_range, default_rir, is_bodyweight, hypertrophy_tier, exercise_type')
      .is('deleted_at', null) // hide merge-soft-deleted duplicates
      .order('name');

    if (muscle) {
      query = query.eq('primary_muscle', muscle);
    }

    const { data } = await query;
    if (data) {
      setAvailableExercises(data);
    }
  };

  // Top-tier staple exercises per muscle group, surfaced in the collapsed
  // picker view even for users with no training history.
  const stapleExerciseIds = useMemo(
    () => computeStapleExerciseIds(
      availableExercises.map((ex) => ({ id: ex.id, muscle: ex.primary_muscle, tier: ex.hypertrophy_tier }))
    ),
    [availableExercises]
  );

  // Re-collapse the long tail whenever the muscle filter changes, so each
  // body-part view starts from the curated default.
  useEffect(() => {
    setShowAllExercises(false);
  }, [selectedMuscleFilter]);

  // Preload the exercise library while the workout is empty so the
  // quick-add chips on the empty state can resolve names immediately.
  useEffect(() => {
    if (phase === 'workout' && blocks.length === 0 && availableExercises.length === 0) {
      fetchExercises();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, blocks.length, availableExercises.length]);

  // Setup flow reads the location's per-exercise blocklist as an array.
  const setupUnavailableExerciseIds = useMemo(
    () => Array.from(unavailableExerciseIds),
    [unavailableExerciseIds]
  );

  // Empty workout: the normal workout page with the empty-state panel is the
  // default; the target-picker plan builder is opt-in (_lib/emptyWorkoutView).
  const [emptySetupMode, setEmptySetupMode] = useState<EmptySetupMode>('manual');
  const workoutBodyView = resolveWorkoutBodyView(blocks.length, emptySetupMode);

  // Most-used exercises (last 90 days) for the empty-state quick-add chips
  const quickAddExercises = useMemo(() => {
    if (availableExercises.length === 0 || frequentExerciseIds.size === 0) return [];
    const byId = new Map(availableExercises.map((ex) => [ex.id, ex]));
    return Array.from(frequentExerciseIds.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => byId.get(id))
      .filter((ex): ex is AvailableExercise => Boolean(ex))
      .slice(0, 8);
  }, [availableExercises, frequentExerciseIds]);

  const handleOpenAddExercise = () => {
    setShowAddExercise(true);
    setShowAllExercises(false);
    fetchExercises();
  };

  const handleMuscleFilter = (muscle: string) => {
    setSelectedMuscle(muscle);
    if (muscle) {
      fetchExercises(muscle);
    } else {
      fetchExercises();
    }
  };

  // `addedEarlierInBatch` carries exercises already added by a multi-add loop
  // (select-multiple modal, copy-last-workout) — `blocks` in this closure is
  // stale for the whole batch, so warmup logic must also consider them.
  // `plan` (setup flow Start) supplies the draft's own targets; every other
  // caller gets the mid-workout defaults. Resolves true once the block landed.
  const handleAddExercise = async (
    exercise: AvailableExercise,
    addedEarlierInBatch: AvailableExercise[] = [],
    plan?: {
      targetSets: number;
      targetRepRange: [number, number];
      targetRir: number;
      targetRestSeconds: number;
      reason?: string;
    }
  ): Promise<boolean> => {
    setIsAddingExercise(true);
    setError(null);

    try {
      const supabase = createUntypedClient();
      const isCompound = exercise.mechanic === 'compound';

      // Use exercise's configured defaults, with sensible fallbacks based on mechanic type
      const exerciseRepRange =
        plan?.targetRepRange ?? exercise.default_rep_range ?? ((isCompound ? [6, 10] : [10, 15]) as [number, number]);
      const exerciseRir = plan?.targetRir ?? exercise.default_rir ?? 2;

      // Get weight recommendation for the new exercise. Duration exercises
      // (seconds in the reps field) never get an e1RM/bodyweight-heuristic
      // load estimate — the engine seeds from logged history only.
      const addedIsDuration =
        (exercise as { exercise_type?: string | null }).exercise_type === 'duration_based';
      let suggestedWeight = 0;
      if (addedIsDuration) {
        console.warn(
          `[workout] ${exercise.name} is duration-based — skipping cold-start load estimation; the time range is the prescription.`
        );
      }
      if (userProfile && session?.userId) {
        const repRange = { min: exerciseRepRange[0], max: exerciseRepRange[1] };
        const targetRir = exerciseRir;
        let weightRec: WorkingWeightRecommendation | undefined;

        // Check if we have exercise history for this exercise (using exercise.id)
        // If not in cache, fetch it from the database (for exercises added mid-workout)
        let exerciseHistory: ExerciseHistoryData | undefined = exerciseHistories[exercise.id];
        if (!exerciseHistory) {
          // Fetch history for this exercise since it wasn't in the original
          // query — location-scoped for local-scope exercises when the session
          // has a known location.
          const addedScope = deriveProgressionScope({
            equipmentRequired: (exercise as { equipment_required?: string[] | null }).equipment_required,
            isBodyweight: (exercise as { is_bodyweight?: boolean | null }).is_bodyweight,
            name: exercise.name,
            scopeOverride:
              (exercise as { progression_scope_override?: ProgressionScope | null })
                .progression_scope_override ?? null,
          });
          const revision = historyRevisionRef.current;
          // Register before the first await so a GPS correction while adding
          // a machine can request its new history and discard the old result.
          const exerciseType = (exercise as { exercise_type?: ExerciseType | null }).exercise_type ?? undefined;
          midSessionHistoryRef.current.set(exercise.id, {
            scope: addedScope, exerciseType, userId: session.userId,
          });
          const fetchedHistory = await fetchExerciseHistory(
            exercise.id,
            session.userId,
            sessionLocationId
              ? { progressionScope: addedScope, currentLocationId: sessionLocationId, confirmedOnly: true }
              : undefined,
            exerciseType
          );
          exerciseHistory = addedScope === 'global' || revision === historyRevisionRef.current
            ? fetchedHistory ?? undefined
            : undefined;
          if (exerciseHistory) {
            setExerciseHistories(prev => ({
              ...prev,
              [exercise.id]: exerciseHistory!,
            }));
          }
        }
        const knownE1RM = exerciseHistory?.estimatedE1RM;

        // Duration exercise: seed the load from last session if any; never
        // from the e1RM/bodyweight-heuristic estimator.
        if (addedIsDuration) {
          const lastSet = exerciseHistory?.lastWorkoutSets?.[0];
          suggestedWeight = lastSet?.weightKg ?? 0;
          // Fall through to the warmup/insert logic below with the seeded (or
          // zero) load — zero renders as "find a challenging load" in the card.
        }

        // Cold-start transfer inputs: no direct history → seed from a related
        // logged exercise's e1RM before profile heuristics.
        const estimateOpts = {
          transferCandidates,
          targetMeta: {
            primaryMuscle: exercise.primary_muscle,
            movementPattern: exercise.movement_pattern,
            equipmentRequired: exercise.equipment_required,
          },
        };

        // Use calibration data if available
        if (addedIsDuration) {
          // handled above — no estimator call
        } else if (userProfile.calibratedLifts && userProfile.calibratedLifts.length > 0) {
          weightRec = quickWeightEstimateWithCalibration(
            exercise.name,
            repRange,
            targetRir,
            userProfile.weightKg,
            userProfile.heightCm,
            userProfile.bodyFatPercent,
            userProfile.experience,
            userProfile.calibratedLifts,
            userProfile.regionalData,
            preferences.units,
            knownE1RM,
            estimateOpts
          );
        } else {
          weightRec = quickWeightEstimate(
            exercise.name,
            repRange,
            targetRir,
            userProfile.weightKg,
            userProfile.heightCm,
            userProfile.bodyFatPercent,
            userProfile.experience,
            userProfile.regionalData,
            preferences.units,
            knownE1RM,
            estimateOpts
          );
        }

        if (weightRec && weightRec.confidence !== 'find_working_weight') {
          // recommendedWeight is in display units (kg or lb based on user preference)
          // Convert back to kg for storage since target_weight_kg expects kg
          suggestedWeight = inputWeightToKg(weightRec.recommendedWeight, preferences.units);
        }
      }

      // Check if this is the first exercise for this muscle group in the
      // workout, or if the muscle is already warm from completed sets
      // (including working sets that hit it as a secondary muscle)
      const muscleAlreadyWarmedUp = blocks.some(
        block => muscleMatchesGroup(block.exercise.primaryMuscle, exercise.primary_muscle)
      ) || addedEarlierInBatch.some(
        prev => muscleMatchesGroup(prev.primary_muscle, exercise.primary_muscle)
      ) || isMuscleWarmedUp(exercise.primary_muscle, { completedSets, blocks });
      
      // Generate warmup for first exercise of each muscle group (compound or isolation)
      // If starting with an isolation, you still need warmups for that muscle group
      const shouldWarmup = !muscleAlreadyWarmedUp;
      const workingWeight = suggestedWeight > 0 ? suggestedWeight : 60;
      const warmupSets = shouldWarmup ? generateWarmupProtocol({
        workingWeight,
        exercise: {
          id: exercise.id,
          name: exercise.name,
          primaryMuscle: exercise.primary_muscle,
          secondaryMuscles: [],
          mechanic: exercise.mechanic,
          defaultRepRange: exerciseRepRange,
          defaultRir: exerciseRir,
          minWeightIncrementKg: 2.5,
          formCues: [],
          commonMistakes: [],
          setupNote: '',
          movementPattern: '',
          equipmentRequired: exercise.equipment_required || [],
        },
        isFirstExercise: blocks.length === 0 && addedEarlierInBatch.length === 0, // First exercise overall gets general warmup
      }) : [];

      // Get max order from database to avoid duplicate key error
      const { data: maxOrderResult } = await supabase
        .from('exercise_blocks')
        .select('order')
        .eq('workout_session_id', sessionId)
        .order('order', { ascending: false })
        .limit(1)
        .single();
      
      const maxExistingOrder = maxOrderResult?.order || 0;
      const newOrder = maxExistingOrder + 1;

      const { data: newBlock, error: blockError } = await supabase
        .from('exercise_blocks')
        .insert({
          workout_session_id: sessionId,
          exercise_id: exercise.id,
          order: newOrder,
          target_sets: plan?.targetSets ?? (isCompound ? 4 : 3),
          target_rep_range: exerciseRepRange,
          target_rir: exerciseRir,
          target_weight_kg: suggestedWeight,
          target_rest_seconds: plan?.targetRestSeconds ?? (isCompound ? 180 : 90),
          suggestion_reason: [
            plan ? (plan.reason ? `Planned • ${plan.reason}` : 'Planned') : 'Added mid-workout',
            suggestedWeight > 0 ? `Suggested ${formatWeight(suggestedWeight, preferences.units)}` : null,
          ]
            .filter(Boolean)
            .join(' • '),
          warmup_protocol: { sets: warmupSets },
        })
        .select()
        .single();

      if (blockError) {
        throw new Error(`Failed to create exercise block: ${blockError.message}`);
      }
      
      if (!newBlock) {
        throw new Error('No data returned after creating exercise block');
      }

      // Fetch full exercise data
      const { data: exerciseData, error: exerciseError } = await supabase
        .from('exercises')
        .select('*')
        .eq('id', exercise.id)
        .single();

      if (exerciseError || !exerciseData) {
        throw new Error(`Failed to fetch exercise data: ${exerciseError?.message || 'Not found'}`);
      }

      // Add to blocks state with suggested weight
      const newBlockWithExercise: ExerciseBlockWithExercise = {
        id: newBlock.id,
        workoutSessionId: newBlock.workout_session_id,
        exerciseId: newBlock.exercise_id,
        order: newBlock.order,
        supersetGroupId: null,
        supersetOrder: null,
        targetSets: newBlock.target_sets,
        targetRepRange: newBlock.target_rep_range,
        targetRir: newBlock.target_rir,
        targetWeightKg: suggestedWeight,  // Use the calculated suggested weight
        targetRestSeconds: newBlock.target_rest_seconds,
        progressionType: null,
        suggestionReason: newBlock.suggestion_reason,
        warmupProtocol: warmupSets,
        note: null,
        dropsetsPerSet: newBlock.dropsets_per_set ?? 0,
        dropPercentage: newBlock.drop_percentage ?? 0.25,
        // Same mapping as the session load. Built by hand this dropped
        // is_bodyweight / bodyweight_type, so a pull-up added mid-workout
        // rendered a plain weight stepper with no Bodyweight/Weighted/Assisted
        // control until the page was reloaded.
        exercise: mapLoadedExerciseRow(exerciseData as LoadedExerciseRow),
      };

      setBlocks(prevBlocks => [...prevBlocks, newBlockWithExercise]);
      setExerciseSearch('');
      setSelectedMuscle('');

      // Navigate to the new exercise and reset set number to 1 (new block has no sets)
      setCurrentBlockIndex(blocks.length);
      setCurrentSetNumber(1);
      return true;
    } catch (err) {
      console.error('Failed to add exercise:', err);
      setError(err instanceof Error ? err.message : 'Failed to add exercise');
      return false;
    } finally {
      setIsAddingExercise(false);
    }
  };

  // Toggle exercise selection for multi-add
  const toggleExerciseSelection = (exercise: AvailableExercise) => {
    setSelectedExercisesToAdd(prev => {
      const isSelected = prev.some(e => e.id === exercise.id);
      if (isSelected) {
        return prev.filter(e => e.id !== exercise.id);
      } else {
        return [...prev, exercise];
      }
    });
  };

  // Toggle favorite status for an exercise
  const toggleFavorite = async (exerciseId: string) => {
    const supabase = createUntypedClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const isFavorite = favoriteExerciseIds.has(exerciseId);
    
    // Check if preference exists
    const { data: existing } = await supabase
      .from('user_exercise_preferences')
      .select('id')
      .eq('user_id', user.id)
      .eq('exercise_id', exerciseId)
      .single();
    
    if (existing) {
      // Update existing preference
      await supabase
        .from('user_exercise_preferences')
        .update({ is_favorite: !isFavorite })
        .eq('user_id', user.id)
        .eq('exercise_id', exerciseId);
    } else {
      // Create new preference
      await supabase
        .from('user_exercise_preferences')
        .insert({
          user_id: user.id,
          exercise_id: exerciseId,
          status: 'active',
          is_favorite: !isFavorite,
        });
    }
    
    // Update local state
    setFavoriteExerciseIds(prev => {
      const next = new Set(prev);
      if (isFavorite) {
        next.delete(exerciseId);
      } else {
        next.add(exerciseId);
      }
      return next;
    });
  };

  // Add all selected exercises
  const handleAddSelectedExercises = async () => {
    if (selectedExercisesToAdd.length === 0) return;

    // Setup flow: the picker is choosing for the draft plan, not the session.
    if (planAddRef.current) {
      planAddRef.current(selectedExercisesToAdd.map((e) => e.id));
      planAddRef.current = null;
      handleCloseAddExerciseModal();
      return;
    }
    
    setIsAddingExercise(true);

    // Add exercises one by one, tracking what's been added so warmup logic
    // doesn't treat every exercise in the batch as the first of its muscle
    const addedSoFar: AvailableExercise[] = [];
    for (const exercise of selectedExercisesToAdd) {
      await handleAddExercise(exercise, addedSoFar);
      addedSoFar.push(exercise);
      // Drop the landed exercise from the pending selection immediately —
      // leaving it selected until the whole batch finishes double-counts it
      // (once as a real block, once as pending), so the picker's total climbs
      // to nearly 2x mid-batch and snaps back when the modal closes.
      setSelectedExercisesToAdd((prev) => prev.filter((e) => e.id !== exercise.id));
    }

    // Clear selections and close modal
    setSelectedExercisesToAdd([]);
    setShowAddExercise(false);
    setShowMuscleDropdown(false);
    setSelectedMuscleFilter(null);
    setSelectedEquipmentGroups([]);
    setExerciseSearch('');
    setIsAddingExercise(false);
  };

  // Setup flow Start: create the plan's blocks in order through the normal
  // add path (weight estimate + warmups), with the draft's own targets.
  const handleStartPlan = async ({ items, exercisesById, reviewDecisions }: StartPlanPayload) => {
    const addedSoFar: AvailableExercise[] = [];
    // AI review accept/dismiss log — recorded once the session has blocks
    // (best-effort, via the outbox; never blocks the start).
    const recordReviewDecisions = () => {
      if (session?.userId && reviewDecisions.length > 0) {
        void enqueuePlanReviewDecisions(createUntypedClient(), {
          userId: session.userId,
          sessionId,
          decisions: reviewDecisions,
        });
      }
    };
    for (const item of items) {
      const ex = exercisesById.get(item.exerciseId);
      if (!ex) continue;
      const available = setupExerciseToAvailable(ex);
      const ok = await handleAddExercise(available, addedSoFar, {
        targetSets: item.sets,
        targetRepRange: item.repRange,
        targetRir: item.targetRir,
        targetRestSeconds: item.restSeconds,
        reason: item.reason,
      });
      if (!ok) {
        if (addedSoFar.length > 0) recordReviewDecisions();
        return {
          ok: false,
          error:
            addedSoFar.length === 0
              ? 'Could not start — check your connection and try again.'
              : `Started with ${addedSoFar.length} of ${items.length} exercises — add the rest from the list.`,
        };
      }
      addedSoFar.push(available);
    }
    recordReviewDecisions();
    return { ok: true };
  };

  // Empty-state shortcut: copy the exercises from the user's most recent
  // completed workout into this session (skipped blocks excluded).
  const handleCopyLastWorkout = async () => {
    if (isCopyingLastWorkout || isAddingExercise) return;
    setIsCopyingLastWorkout(true);
    setError(null);

    try {
      const supabase = createUntypedClient();
      // Local session read — getUser() hits the network and reads a blip as
      // "logged out"; RLS still enforces the token on the queries themselves.
      const userId = await getLocalUserId(supabase);
      if (!userId) throw new Error('Not signed in');

      // Most recently completed session other than this one
      const { data: lastSession, error: lastSessionError } = await supabase
        .from('workout_sessions')
        .select('id')
        .eq('user_id', userId)
        .not('completed_at', 'is', null)
        .neq('id', sessionId)
        .order('completed_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastSessionError) throw lastSessionError;
      if (!lastSession) {
        showError('No previous workout found to copy.');
        return;
      }

      const { data: lastBlocks, error: lastBlocksError } = await supabase
        .from('exercise_blocks')
        .select('exercise_id, order, exercises(id, name, primary_muscle, mechanic, equipment_required, default_rep_range, default_rir, is_bodyweight, exercise_type)')
        .eq('workout_session_id', lastSession.id)
        .is('skipped_at', null)
        .order('order', { ascending: true });

      if (lastBlocksError) throw lastBlocksError;

      const seenExerciseIds = new Set<string>();
      const exercisesToAdd: AvailableExercise[] = [];
      for (const block of lastBlocks ?? []) {
        // Supabase returns the joined row as an object for many-to-one FKs,
        // but the untyped client can surface it as a single-element array.
        const joined = Array.isArray(block.exercises) ? block.exercises[0] : block.exercises;
        if (!joined || seenExerciseIds.has(joined.id)) continue;
        seenExerciseIds.add(joined.id);
        exercisesToAdd.push(joined as AvailableExercise);
      }

      if (exercisesToAdd.length === 0) {
        showError('Your last workout had no exercises to copy.');
        return;
      }

      const addedSoFar: AvailableExercise[] = [];
      for (const exercise of exercisesToAdd) {
        await handleAddExercise(exercise, addedSoFar);
        addedSoFar.push(exercise);
      }
    } catch (err) {
      console.error('Failed to copy last workout:', err);
      showError('Could not copy your last workout. Please try again.');
    } finally {
      setIsCopyingLastWorkout(false);
    }
  };

  // Close modal and clear selections
  const handleCloseAddExerciseModal = () => {
    planAddRef.current = null;
    setShowAddExercise(false);
    setShowMuscleDropdown(false);
    setSelectedExercisesToAdd([]);
    setSelectedMuscleFilter(null);
    setSelectedEquipmentGroups([]);
    setExerciseSearch('');
  };

  // Handle custom exercise creation success
  const handleCustomExerciseSuccess = async (exerciseId: string) => {
    try {
      // Fetch the newly created exercise
      const supabase = createUntypedClient();
      const { data: newExercise, error } = await supabase
        .from('exercises')
        .select('id, name, primary_muscle, secondary_muscles, mechanic, default_rep_range, default_rir, exercise_type')
        .eq('id', exerciseId)
        .single();

      if (error || !newExercise) {
        throw new Error('Failed to fetch created exercise');
      }

      // Add it to the available exercises list
      setAvailableExercises(prev => [...prev, {
        id: newExercise.id,
        name: newExercise.name,
        primary_muscle: newExercise.primary_muscle,
        secondary_muscles: newExercise.secondary_muscles || [],
        mechanic: newExercise.mechanic,
        default_rep_range: newExercise.default_rep_range,
        default_rir: newExercise.default_rir,
      }]);

      if (customSwapBlockId) {
        // Created from a swap flow: replace the target block instead of adding.
        // handleExerciseSwap refetches the full exercise row, so a minimal
        // Exercise shape is enough here.
        const swappedOut = blocks.find(b => b.id === customSwapBlockId)?.exercise.name;
        await handleExerciseSwap(customSwapBlockId, {
          id: newExercise.id,
          name: newExercise.name,
          primaryMuscle: newExercise.primary_muscle,
          secondaryMuscles: newExercise.secondary_muscles || [],
          mechanic: newExercise.mechanic,
          defaultRepRange: newExercise.default_rep_range || [8, 12],
          defaultRir: newExercise.default_rir ?? 2,
          minWeightIncrementKg: 2.5,
          formCues: [],
          commonMistakes: [],
          setupNote: '',
          movementPattern: '',
          equipmentRequired: [],
        }, temporarySwap);
        setShowSwapForInjury(null);
        setCustomSwapBlockId(null);
        setShowCustomExercise(false);
        if (swappedOut) {
          setAutoAdjustMessage(`✓ Swapped ${swappedOut} → ${newExercise.name}`);
          setTimeout(() => setAutoAdjustMessage(null), 5000);
        }
        return;
      }

      // Setup flow picking for the draft plan: hand the new exercise to the
      // plan (after the setup catalog refetches it) instead of the session.
      if (planAddRef.current) {
        const addToPlan = planAddRef.current;
        planAddRef.current = null;
        await queryClient.invalidateQueries({ queryKey: ['exercises', 'setup-catalog'] });
        addToPlan([newExercise.id]);
        setShowCustomExercise(false);
        handleCloseAddExerciseModal();
        return;
      }

      // Now add it to the workout
      await handleAddExercise({
        id: newExercise.id,
        name: newExercise.name,
        primary_muscle: newExercise.primary_muscle,
        secondary_muscles: newExercise.secondary_muscles || [],
        mechanic: newExercise.mechanic,
        default_rep_range: newExercise.default_rep_range,
        default_rir: newExercise.default_rir,
      });

      // Close the custom exercise modal and the underlying add-exercise
      // picker so the user returns straight to the workout.
      setShowCustomExercise(false);
      setShowAddExercise(false);
      setShowMuscleDropdown(false);
      setSelectedExercisesToAdd([]);
      setSelectedMuscleFilter(null);
      setSelectedEquipmentGroups([]);
      setExerciseSearch('');
    } catch (err) {
      console.error('Failed to add custom exercise to workout:', err);
      setError(err instanceof Error ? err.message : 'Failed to add exercise to workout');
    }
  };

  // B1: when an ad-hoc workout reaches the summary, check whether it matches
  // the active mesocycle's next pending session. A match arms the
  // count-toward-mesocycle prompt shown after the summary is submitted.
  // Ref-guarded to run the queries once per visit; if the check is still in
  // flight when the user taps Finish, they just navigate as before (no prompt).
  const claimCheckStarted = useRef(false);
  useEffect(() => {
    if (phase !== 'summary' || claimCheckStarted.current) return;
    if (!session || session.mesocycleId) return;
    if (session.state === 'completed' && session.completedAt) return; // viewing history
    claimCheckStarted.current = true;

    (async () => {
      try {
        const supabase = createUntypedClient();
        const { data: mesoRows } = await supabase
          .from('mesocycles')
          .select('id, days_per_week, current_week, total_weeks, program_data, exercise_overrides')
          .eq('user_id', session.userId)
          .or('is_active.eq.true,state.eq.active')
          .order('created_at', { ascending: false })
          .limit(1);
        const meso = mesoRows?.[0];
        if (!meso) return;
        // Freestyle users train without their plan (lib/training/trainingStyle):
        // asking them to count each workout toward it is the plan UI they hid.
        const { style } = await fetchTrainingStyle(supabase, session.userId);
        if (style === 'freestyle') return;

        const completed = await countCompletedSessions(supabase, meso.id);
        const programSession = getSessionFromProgramData(
          meso.program_data,
          sessionIndexFromCompleted(completed, meso.days_per_week),
          meso.current_week,
          meso.total_weeks
        );
        if (!programSession || programSession.exercises.length === 0) return;

        const planned = applyExerciseOverrides(
          programSession.exercises,
          (meso.exercise_overrides ?? []) as ExerciseOverride[]
        );
        const loggedBlockIds = new Set(
          completedSets.filter((s) => !s.isWarmup).map((s) => s.exerciseBlockId)
        );
        const logged = blocks
          .filter((b) => !skippedBlockIds.has(b.id) && loggedBlockIds.has(b.id))
          .map((b) => ({ name: b.exercise.name, primaryMuscle: b.exercise.primaryMuscle }));

        const match = matchAdhocToPlannedSession(logged, planned);
        if (match.isMatch) {
          setClaimCandidate({ mesocycleId: meso.id, dayName: programSession.dayName });
        }
      } catch (err) {
        // Non-fatal: without a candidate the finish flow behaves as before.
        console.error('Ad-hoc claim check failed:', err);
      }
    })();
  }, [phase, session, blocks, completedSets, skippedBlockIds]);

  // Finishing is easy to hit by accident (header + bottom bar) and the
  // summary screen has no way back, so always confirm first. The confirm
  // popup doubles as the per-muscle pump/workload ask (MuscleGroupFeedbackModal).
  const handleWorkoutComplete = () => {
    setShowFinishConfirm(true);
  };

  // Muscle groups with at least one working set this session — the rows the
  // finish popup asks about. Also seeds from any legacy per-exercise block
  // feedback (resumed sessions logged before the popup existed).
  const finishFeedbackMuscles = useMemo<StandardMuscleGroup[]>(() => {
    const loggedBlockIds = new Set(
      completedSets.filter((s) => !s.isWarmup).map((s) => s.exerciseBlockId)
    );
    const seen = new Set<StandardMuscleGroup>();
    const muscles: StandardMuscleGroup[] = [];
    for (const block of blocks) {
      if (skippedBlockIds.has(block.id) || !loggedBlockIds.has(block.id)) continue;
      const muscle = resolvePrimaryMuscle(block.exercise?.primaryMuscle);
      if (muscle && !seen.has(muscle)) {
        seen.add(muscle);
        muscles.push(muscle);
      }
    }
    return muscles;
  }, [blocks, completedSets, skippedBlockIds]);

  // Legacy per-exercise pump/workload answers (blocks logged before the
  // finish popup existed, e.g. a resumed session). Seeds the popup so the
  // visible selections match what would submit, and backstops the summary's
  // initialMuscleRatings merge.
  const finishLegacyRatings = useMemo<MuscleFeedbackRatings>(
    () =>
      rollUpExerciseFeedback(
        blocks
          .filter((b) => !skippedBlockIds.has(b.id))
          .flatMap((b) => {
            const muscle = resolvePrimaryMuscle(b.exercise?.primaryMuscle);
            return muscle
              ? [{ muscle, pump: b.pump ?? null, workload: b.workload ?? null }]
              : [];
          })
      ),
    [blocks, skippedBlockIds]
  );

  const confirmFinishWorkout = (ratings: MuscleFeedbackRatings = {}) => {
    setShowFinishConfirm(false);
    setFinishMuscleRatings(ratings);
    // Snapshot the duration ONCE, from the same elapsed value the header timer
    // has been showing (paused time already excluded). Frozen here so the
    // summary never re-derives a live, still-ticking duration.
    const durationSeconds = workoutTimer.elapsedSeconds;
    setFinishSnapshot({
      durationSeconds,
      completedAt: new Date().toISOString(),
    });
    setPhase('summary');

    // Tapping Finish IS finishing. The summary's questions are optional, so
    // the workout is saved as completed right now — closing the app or
    // leaving the summary without "Save & finish" used to leave it stuck
    // in_progress (missing from history and progress). "Save & finish" then
    // re-submits with the user's answers; the completion write and the
    // post-finish work are idempotent (see _lib/finishWorkout).
    if (session && session.state !== 'completed') {
      const working = completedSets.filter((set) => !set.isWarmup);
      const avgRpe =
        working.length > 0 ? working.reduce((sum, set) => sum + set.rpe, 0) / working.length : 0;
      const lastSetTimestamp =
        completedSets.length > 0
          ? completedSets.reduce(
              (latest, set) => (set.loggedAt > latest ? set.loggedAt : latest),
              completedSets[0].loggedAt
            )
          : undefined;
      void submitFinishOptimistic(
        {
          supabase: createUntypedClient(),
          sessionId,
          session,
          // Stay on the summary; the user can still add answers.
          navigate: () => {},
          showClaimPrompt: null,
          onCompletionSynced: () => void invalidateWorkoutDerivedCaches(queryClient),
        },
        {
          sessionRpe:
            session.sessionRpe ?? (working.length > 0 ? Math.min(10, Math.max(1, Math.round(avgRpe))) : 7),
          notes: session.sessionNotes ?? '',
          muscleFeedback: [],
          durationSeconds,
          lastSetTimestamp,
        }
      ).catch((err) => console.error('Early finish save failed (Save & Finish will retry):', err));
    }
  };

  const handleCancelWorkout = async () => {
    if (!session) return;

    setIsCancelling(true);
    try {
      const supabase = createUntypedClient();

      const { ok, errors } = await cancelWorkoutSession(supabase, {
        sessionId: session.id,
        mesocycleId: session.mesocycleId ?? null,
        blockIds: blocks.map(b => b.id),
      });
      if (!ok) {
        // Don't tear down and navigate away on a failed/timed-out cleanup: a
        // mesocycle session is deliberately NOT reset to planned in that case
        // (see cancelWorkoutSession), so leaving would strand it mid-state.
        // Keep the workout open and let the user retry.
        console.error('Cancel workout cleanup errors:', errors);
        setError('Failed to cancel workout. Please try again.');
        return;
      }

      // Clear store state and navigate back to dashboard. A cancelled
      // workout must not leave a rest countdown (or its notification) behind.
      restTimer.dismiss();
      // Before navigating away: the watch discards its Health workout.
      watchControls.endWorkout('cancelled');
      endWorkoutSession();
      // Home's resume button and hero re-read live state (useLiveHeroWorkout).
      void queryClient.invalidateQueries({ queryKey: ['workout'] });
      router.push('/dashboard');
    } catch (err) {
      console.error('Failed to cancel workout:', err);
      setError('Failed to cancel workout. Please try again.');
    } finally {
      setIsCancelling(false);
      setShowCancelModal(false);
    }
  };

  // Optimistic finish (see _lib/finishWorkout): the completion + feedback
  // writes are queued in the durable outbox and the UI responds immediately
  // — the old flow awaited two timeout-less network round-trips here, which
  // froze the "Save & finish" tap for 10-15s on a slow connection and LOST
  // the completion entirely when offline.
  const handleSummarySubmit = async (
    data: SessionSummarySubmitData,
    options?: { viewReport?: boolean }
  ) => {
    if (!session) {
      finishToDashboard();
      return;
    }

    // "Any joint issues today?" — record session-level pain events (no
    // exercise/set attribution). Best-effort; never blocks the finish flow.
    if (data.jointReport) {
      const severity = data.jointReport.severity === 'significant' ? 'pain' : 'twinge';
      const joints: JointPainJoint[] =
        data.jointReport.joints.length > 0 ? data.jointReport.joints : ['other'];
      const supabase = createUntypedClient();
      for (const joint of joints) {
        void insertJointPainEvent(supabase, {
          userId: session.userId,
          sessionId: session.id,
          joint,
          severity,
          readinessSnapshot: buildReadinessSnapshotNow(),
        });
      }
    }

    // B1: ad-hoc workout that matches the mesocycle's next pending session —
    // show the claim prompt instead of navigating (the queued writes sync in
    // the background while the user decides).
    const claimArmed = !session.mesocycleId && !!claimCandidate;
    if (claimArmed) setSubmittedSessionRpe(data.sessionRpe);

    // Find the last logged set's timestamp for abandoned session detection
    const lastSetTimestamp = completedSets.length > 0
      ? completedSets.reduce((latest, set) => 
          set.loggedAt > latest ? set.loggedAt : latest, 
          completedSets[0].loggedAt
        )
      : undefined;

    await submitFinishOptimistic(
      {
        supabase: createUntypedClient(),
        sessionId,
        session,
        navigate: options?.viewReport ? () => finishToReport(data) : finishToDashboard,
        showClaimPrompt: claimArmed ? () => setShowClaimPrompt(true) : null,
        // Once the completion is visible in the DB, mark the cached-first
        // history/analytics queries stale — the SPA context survives the
        // navigate() above, so this runs ~a flush later and the History list
        // (24h staleTime) picks up the new session instead of serving the
        // pre-workout snapshot the calendar view has already moved past.
        onCompletionSynced: () => void invalidateWorkoutDerivedCaches(queryClient),
      },
      // Persist the same frozen duration the summary is showing.
      { 
        ...data, 
        durationSeconds: finishSnapshot?.durationSeconds ?? null,
        lastSetTimestamp,
      }
    );
  };

  const finishToDashboard = () => {
    endWorkoutSession();
    // Request App Store review after successful workout save (iOS only, with cooldown)
    void requestReviewAfterWorkout();
    router.push('/dashboard');
  };

  // "View full report →": finish exactly like Save & Finish, but stay on this
  // page — flipping the local session to completed re-renders the summary
  // phase as the read-only full report (the same view history links to).
  const finishToReport = (data: {
    sessionRpe: number;
    notes: string;
    isDeload: boolean;
  }) => {
    endWorkoutSession();
    // Request App Store review after successful workout save (iOS only, with cooldown)
    void requestReviewAfterWorkout();
    setSession((prev) =>
      prev
        ? {
            ...prev,
            state: 'completed',
            completedAt: finishSnapshot?.completedAt ?? new Date().toISOString(),
            durationSeconds: finishSnapshot?.durationSeconds ?? prev.durationSeconds,
            sessionRpe: data.sessionRpe,
            sessionNotes: data.notes,
            isDeload: data.isDeload,
          }
        : prev
    );
  };

  // ---------------------------------------------------------------------
  // Training location (which gym / which machine)
  // ---------------------------------------------------------------------

  const locationNameById = (id: string | null): string | null =>
    id ? gymLocations.find((l) => l.id === id)?.name ?? null : null;

  const sessionLocationName = locationNameById(sessionLocationId);

  // Phone position: picks the gym automatically when the workout opens
  // (services/gymAutoSelect), learns gym positions, and ranks the picker's
  // "Near you" list. Share an in-flight request with the picker, including
  // when the user confirms a gym before the first reading comes back.
  // Null (denied, unavailable, indoors with no fix) changes nothing: the
  // session keeps its default gym and the picker its plain list.
  const [positionFix, setPositionFix] = useState<PositionFix | null>(null);
  const positionRequest = useRef<Promise<PositionFix | null> | null>(null);
  const readGymPosition = useCallback(() => {
    if (!positionRequest.current) {
      positionRequest.current = getGymPosition().finally(() => { positionRequest.current = null; });
    }
    return positionRequest.current;
  }, []);
  // The user picked this workout's gym themselves (here or in the
  // pre-workout sheet): automatic selection never overrides that.
  const sessionGymChosenRef = useRef(false);
  const gymLearnAttemptedRef = useRef(false);
  useEffect(() => {
    if (locationPickerTarget?.kind !== 'session') return;
    if (positionFix && Date.now() - positionFix.takenAt <= 60_000) return;
    void readGymPosition().then(setPositionFix);
  }, [locationPickerTarget, positionFix, readGymPosition]);

  /**
   * Learn a gym's position the first time the user picks it with a usable
   * fix: they are standing in it, which beats any address form. Only fills a
   * blank — never rewrites learned coordinates on the strength of one fix —
   * and silently skips on a pre-migration database (missing column) or a
   * junk fix. Fire-and-forget: the location change already succeeded and
   * must not appear to fail over metadata.
   *
   * The fill-only rule is enforced IN the write (`latitude IS NULL` filter),
   * not by checking the in-memory list first: this runs inside an onSelect
   * closure whose `gymLocations` can be a render stale — a gym created in
   * the picker moments ago isn't in it yet, and a stale-array pre-check
   * would silently skip exactly the gym that most needs its first fix.
   */
  const stampGymCoordinates = async (
    locationId: string | null,
    options: { overwrite?: boolean } = {}
  ) => {
    if (!locationId) return;
    const fix = options.overwrite && positionRequest.current
      ? await positionRequest.current
      : positionFix;
    if (!fix || Date.now() - fix.takenAt > 10 * 60 * 1000) return;
    if (fix.accuracyM > AUTO_SELECT_MAX_ACCURACY_M) return;
    // An explicit pick with an accurate fix may CORRECT a learned position:
    // automatic selection relies on these coordinates, and a wrong one would
    // otherwise mis-pick that gym forever.
    const overwrite = options.overwrite;
    const supabase = createUntypedClient();
    let update = supabase
      .from('gym_locations')
      .update({ latitude: fix.latitude, longitude: fix.longitude })
      .eq('id', locationId);
    if (!overwrite) update = update.is('latitude', null);
    const { data, error } = await update.select('id');
    if (!error && (data?.length ?? 0) > 0) {
      setGymLocations((prev) =>
        prev.map((l) =>
          l.id === locationId
            ? { ...l, latitude: fix.latitude, longitude: fix.longitude }
            : l
        )
      );
    }
  };

  /**
   * What to say when a location move fails.
   *
   * `rolledBack` is the honest distinction: the helpers put the session/block
   * row back when the set re-stamp fails, so the usual failure leaves nothing
   * changed and "try again" is true. When even that compensating write failed,
   * the row moved and its sets did not — the session really is split — and
   * telling the user to just retry would hide it.
   */
  const locationFailureMessage = (rolledBack: boolean, detail?: string): string => {
    // `detail` is the database's own error (code: message). Phones have no
    // reachable console, so appending it here is the only way a failure can
    // be diagnosed from a screenshot instead of "try again" guesswork.
    const suffix = detail ? ` (${detail})` : '';
    if (!rolledBack) {
      return `Location change failed partway — reopen this workout and set it again to re-file the sets${suffix}`;
    }
    return isOnline
      ? `Could not change the location — nothing was changed, please try again${suffix}`
      : "Can't change location while offline — sets keep logging where they were";
  };

  /**
   * Re-read every exercise's history against a new location assignment.
   *
   * The rows themselves are already in memory and don't change — only which of
   * them count as "this machine's track" does. Recomputing here (rather than
   * waiting for the next load) is what makes the change feel like a correction
   * instead of a setting: the suggestion on the card updates to this machine's
   * numbers immediately.
   */
  const rescopeHistories = (
    nextSessionLocationId: string | null,
    nextBlockLocations: Record<string, string | null>
  ) => {
    const revision = ++historyRevisionRef.current;
    const source = historyScopeSourceRef.current;
    if (source) {
      const rebuilt = buildExerciseHistories(
        source.blocks,
        buildHistoryScopeOptions(
          nextSessionLocationId,
          nextBlockLocations,
          blocks,
          source.scopeByExercise
        ),
        source.modalityByExercise
      );
      // Merge, don't replace: exercises added mid-session aren't in these rows
      // and replacing would blank their cards. They're refreshed below.
      setExerciseHistories((prev) => ({ ...prev, ...rebuilt }));
    }

    // Refetch the mid-session additions against their new effective location.
    for (const [exerciseId, meta] of Array.from(midSessionHistoryRef.current.entries())) {
      if (meta.scope === 'global') continue;
      // An async refetch must not leave the previous gym visible or win a
      // race against a newer selection (including a failed move's rollback).
      setExerciseHistories((prev) => {
        const next = { ...prev };
        delete next[exerciseId];
        return next;
      });
      const block = blocks.find((b) => b.exerciseId === exerciseId);
      const effective = resolveEffectiveLocation(
        block ? nextBlockLocations[block.id] : null,
        nextSessionLocationId
      );
      void fetchExerciseHistory(
        exerciseId,
        meta.userId,
        effective ? { progressionScope: meta.scope, currentLocationId: effective, confirmedOnly: true } : undefined,
        meta.exerciseType
      ).then((history) => {
        if (history && revision === historyRevisionRef.current) {
          setExerciseHistories((prev) => ({ ...prev, [exerciseId]: history }));
        }
      });
    }
  };

  /**
   * Move the whole workout to another gym: persist it, move already-logged
   * sets onto the new track, re-scope suggestions. `manual` is the picker;
   * `auto` is automatic selection from the phone's position, which offers a
   * Change button instead of treating the move as ground truth for the gym's
   * coordinates.
   */
  const moveSessionLocation = async (locationId: string | null, source: 'manual' | 'auto') => {
    const supabase = createUntypedClient();
    const previous = sessionLocationId;
    setSessionLocationId(locationId);
    rescopeHistories(locationId, blockLocations);

    // Blocks pinned to their own machine keep it: "I was at a different gym
    // than I thought" must not silently un-pin a deliberate choice.
    const inheritingBlockIds = blocks.filter((b) => !blockLocations[b.id]).map((b) => b.id);
    const result = await updateSessionLocation(supabase, {
      sessionId,
      locationId,
      previousLocationId: previous,
      blockIdsToRestamp: inheritingBlockIds,
    });

    if (result.unsupported) {
      setSessionLocationId(previous);
      rescopeHistories(previous, blockLocations);
      showError('Location tracking needs a database update — nothing was changed');
      return;
    }
    if (!result.ok) {
      // Reverting matters more than the message: sets logged from here on
      // read the same state, so an un-reverted UI would keep filing them
      // under a location the database never accepted.
      setSessionLocationId(previous);
      rescopeHistories(previous, blockLocations);
      showError(locationFailureMessage(result.rolledBack, result.detail));
      return;
    }
    if (source === 'auto') {
      addToast(
        'success',
        `Training at ${locationNameById(locationId) ?? 'this location'} · picked from your location`,
        6000,
        { label: 'Change', onClick: () => setLocationPickerTarget({ kind: 'session' }) }
      );
      return;
    }
    showSuccess(
      locationId
        ? `Training at ${locationNameById(locationId) ?? 'this location'}${
            result.restampedSets > 0 ? ` · ${result.restampedSets} logged sets moved` : ''
          }`
        : 'Workout location cleared'
    );
    markGymChosen(sessionId);
    // The user just told us which gym they're standing in — the best
    // ground truth this gym's coordinates will ever get.
    void stampGymCoordinates(locationId, { overwrite: true });
  };

  /**
   * Apply the picker's choice: persist it, move any already-logged sets onto
   * the new track, and re-scope suggestions.
   *
   * The optimistic order matters. State updates first so the sheet closes on a
   * chip that already reads right; the write follows and only reverts on a
   * hard failure. A database that predates the migrations reports the columns
   * missing, which the helpers treat as "this build doesn't do location
   * scoping" — the picker then leaves the UI unchanged rather than showing a
   * selection that nothing is stored behind.
   */
  const applyLocationChange = async (locationId: string | null) => {
    const target = locationPickerTarget;
    if (!target) return;
    setLocationPickerTarget(null);

    const supabase = createUntypedClient();

    if (target.kind === 'session') {
      sessionGymChosenRef.current = true;
      if (locationId === sessionLocationId) {
        markGymChosen(sessionId);
        // Re-picking the current gym is still a confirmation of WHERE the
        // user is — the most common flow (session defaulted correctly, user
        // taps to confirm) and, for a gym with no learned coordinates yet,
        // the only stamp it may ever get.
        void stampGymCoordinates(locationId, { overwrite: true });
        return;
      }
      await moveSessionLocation(locationId, 'manual');
      return;
    }

    const block = blocks.find((b) => b.id === target.blockId);
    if (!block) return;
    const previous = blockLocations[block.id] ?? null;
    if (locationId === previous) return;

    const nextBlockLocations = { ...blockLocations, [block.id]: locationId };
    setBlockLocations(nextBlockLocations);
    rescopeHistories(sessionLocationId, nextBlockLocations);

    const result = await updateBlockLocation(supabase, {
      blockId: block.id,
      locationId,
      previousLocationId: previous,
      effectiveLocationId: resolveEffectiveLocation(locationId, sessionLocationId),
      previousEffectiveLocationId: resolveEffectiveLocation(previous, sessionLocationId),
    });

    if (result.unsupported || !result.ok) {
      const reverted = { ...blockLocations, [block.id]: previous };
      setBlockLocations(reverted);
      rescopeHistories(sessionLocationId, reverted);
      showError(
        result.unsupported
          ? 'Per-exercise locations need a database update — nothing was changed'
          : locationFailureMessage(result.rolledBack, result.detail)
      );
      return;
    }

    const movedNote = result.restampedSets > 0 ? ` · ${result.restampedSets} logged sets moved` : '';
    showSuccess(
      locationId
        ? `${block.exercise.name} tracked at ${locationNameById(locationId) ?? 'this location'}${movedNote}`
        : `${block.exercise.name} follows the workout location again${movedNote}`
    );
  };

  // Automatic gym selection (services/gymAutoSelect): once per workout, when
  // it opens. The position fix can take seconds, so the callback reads the
  // LATEST sets/gym/move function through refs — never values captured when
  // the request started (a set logged meanwhile must block the move).
  const autoGymLatestRef = useRef({ completedSets, sessionLocationId, gymLocations, moveSessionLocation });
  autoGymLatestRef.current = { completedSets, sessionLocationId, gymLocations, moveSessionLocation };
  const canCheckGym = phase !== 'loading' && phase !== 'summary' &&
    !!session && session.state !== 'completed' && gymLocations.length > 0;
  useEffect(() => {
    if (!canCheckGym) return;
    let cancelled = false;
    if (wasGymChosen(sessionId)) sessionGymChosenRef.current = true;
    void readGymPosition().then((fix) => {
      if (cancelled || !fix) return;
      setPositionFix(fix);
      const latest = autoGymLatestRef.current;
      const gymId = chooseAutoGym({
        gyms: latest.gymLocations,
        position: fix,
        currentGymId: latest.sessionLocationId,
        chosenManually: sessionGymChosenRef.current,
        hasLoggedSets: latest.completedSets.length > 0,
      });
      if (gymId) void latest.moveSessionLocation(gymId, 'auto');
    });
    return () => { cancelled = true; };
  }, [canCheckGym, readGymPosition, sessionId]);

  /**
   * Create a location from inside the picker and hand it back so the caller can
   * select it. The machine you've never logged before is exactly the case where
   * the location doesn't exist yet, so sending the user to Settings mid-set
   * would defeat the point.
   */
  const handleCreateLocation = async (name: string): Promise<GymLocation | null> => {
    const supabase = createUntypedClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;

    const { data, error } = await supabase
      .from('gym_locations')
      .insert({ user_id: user.id, name, is_default: gymLocations.length === 0 })
      .select('id, name, is_default')
      .single();

    if (error || !data) {
      console.error('[workout] failed to create location:', error);
      return null;
    }

    const created = data as GymLocation;
    setGymLocations((prev) => [...prev, created]);
    return created;
  };

  // Toggle the deload flag mid-workout (from the header ⋮ menu). Durable +
  // optimistic: the header/banner reflect it immediately and the choice is
  // queued in the IndexedDB outbox — the same durable path the finish flow
  // uses for workout_sessions updates. We deliberately DON'T roll back the
  // local flag on a connectivity failure: a lifter who marks a deload offline
  // and finishes offline must keep it (the summary seeds from session.isDeload,
  // and the finish patch re-persists the same value), otherwise a light session
  // would silently leak back into PR/e1RM data. A stable entryId coalesces
  // repeated toggles to the latest value.
  const handleToggleDeloadSession = async () => {
    if (!session) return;
    const next = !session.isDeload;
    setSession((prev) => (prev ? { ...prev, isDeload: next } : prev));
    try {
      await enqueueRowUpdate(`deload:${sessionId}`, 'workout_sessions', sessionId, {
        is_deload: next,
      });
      // Best-effort immediate sync; if offline it stays queued and the existing
      // outbox flushers (dashboard mount / 'online' / page poll) push it later.
      void flushSetOutbox(createUntypedClient());
    } catch (err) {
      // Outbox unavailable (broken IndexedDB) — fall back to a direct write.
      // The local flag stays set regardless; the finish patch is the backstop.
      console.error('Failed to queue deload flag, attempting direct write:', err);
      void createUntypedClient()
        .from('workout_sessions')
        .update({ is_deload: next })
        .eq('id', sessionId)
        .then(({ error }: { error: unknown }) => {
          if (error) console.error('Direct deload flag write failed:', error);
        });
    }
  };

  const handleDeclineClaim = async () => {
    // "Keep as extra": release the session's post-processing, which was
    // parked behind the open claim prompt so a to-be-claimed session couldn't
    // double-count into the standalone fatigue history. Resolves once the
    // decision is durably recorded; the settlement runs in the background.
    if (session) {
      await declineClaimOptimistic({
        supabase: createUntypedClient(),
        sessionId,
        session,
        sessionRpe: submittedSessionRpe,
      });
    }
    setShowClaimPrompt(false);
    finishToDashboard();
  };

  // Count the completed ad-hoc session toward the mesocycle: link it via
  // mesocycle_id (session counting, week advancement, and weekly-rollover
  // feedback all key off that), then run the same post-session updates a
  // programmed session gets — they were skipped at finish because the
  // session had no mesocycle_id yet. Optimistic like the finish itself: the
  // link is queued durably and synced in the background, so the tap never
  // hangs on the network.
  const handleConfirmClaim = async () => {
    if (claimCandidate && session) {
      // Resolves once the claim is queued durably in IndexedDB (a few ms) —
      // the network sync stays in the background. Awaiting it closes the
      // kill-window between accepting the tap and persisting the claim.
      await confirmClaimOptimistic({
        supabase: createUntypedClient(),
        sessionId,
        session,
        mesocycleId: claimCandidate.mesocycleId,
        sessionRpe: submittedSessionRpe,
      });
    }
    setShowClaimPrompt(false);
    finishToDashboard();
  };

  // The start's preview has done its job once the screen is up. A first set
  // logged on it is replayed here, through the same handleSetComplete →
  // logSet path as a tap on the card (it was never written on its own). The
  // block ids are only known now, so the exercise is the match: it must be
  // the block the screen opened on, with nothing logged on it yet.
  // The start preview the lifter is looking at stays on screen when the
  // full workout finishes loading, until they log set 1 on it or tap "Show
  // full workout". Swapping it out on load moved "Log set" from mid-screen
  // to the bottom bar under their finger, so the first tap hit nothing (UX
  // panel: 4 of 5 first taps failed). The store clears its copy on load, so
  // keep our own.
  const [heldPreview, setHeldPreview] = useState<typeof startPreview>(null);
  const [previewReleased, setPreviewReleased] = useState(false);
  useEffect(() => {
    if (phase === 'loading' && startPreview && startPreview.exercises.length > 0 && !heldPreview) {
      setHeldPreview(startPreview);
    }
  }, [phase, startPreview, heldPreview]);
  // A set already logged on the preview releases it: nothing left to tap there.
  const holdingPreview = phase === 'workout' && !!heldPreview && !previewReleased && !previewEarlySet;
  // Persist that release: replaying the set consumes previewEarlySet, and
  // the preview must not come back over the live workout then (Codex review
  // on #873).
  useEffect(() => {
    if (previewEarlySet && !previewReleased) setPreviewReleased(true);
  }, [previewEarlySet, previewReleased]);

  const earlySetReplayedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (phase === 'loading') return;
    clearPendingWorkoutPreview(sessionId);
    // While the preview is held, set 1 (if any) waits for the release.
    if (holdingPreview) return;
    // Whatever happens next, the preview is done.
    if (heldPreview && !previewReleased) setPreviewReleased(true);
    // Only the live workout can take the set. On any other phase (a load
    // error above all) it stays held, unconsumed: the error screen names it so
    // it isn't lost silently (Codex review on #871).
    if (phase !== 'workout') return;
    if (earlySetReplayedForRef.current === sessionId) return;
    earlySetReplayedForRef.current = sessionId;
    const early = takeEarlyLoggedSet(sessionId);
    if (!early) return;
    if (
      !currentBlock ||
      currentBlock.exerciseId !== early.exerciseId ||
      getSetsForBlock(currentBlock.id).length > 0
    ) {
      showError("Your first set couldn't be added automatically. Please log it again.");
      return;
    }
    void handleSetComplete({
      weightKg: early.weightKg,
      reps: early.repCount,
      rpe: early.rpe,
      note: early.note,
      setType: 'normal',
      feedback: early.feedback,
    });
    // Runs once, when the screen reaches the live workout (and the preview,
    // if one was held, is released).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sessionId, holdingPreview]);
  const heldEarlySet = phase === 'error' ? getEarlyLoggedSet(sessionId) : null;

  // Apple Watch: mirror the active set and take logs/navigation back. A watch
  // log goes through the active ExerciseCard's completeLoggedSet, i.e. this
  // page's handleSetComplete → logSet (outbox) — never a separate write.
  const watchRestEndsAtS = restTimer.endsAt != null ? Math.round(restTimer.endsAt / 1000) : null;
  const watchRest = useMemo(
    () =>
      watchRestEndsAtS != null
        ? { endsAt: watchRestEndsAtS * 1000, totalSeconds: restTimer.initialSeconds }
        : null,
    [watchRestEndsAtS, restTimer.initialSeconds]
  );
  const watchControls = useWatchBridge({
    enabled: phase === 'workout' && !showFinishConfirm,
    // Finishing moves to the summary (the workout is saved as completed
    // there); the watch then ends + saves its Health workout. Cancel calls
    // watchControls.endWorkout('cancelled') itself before navigating away.
    ended: phase === 'summary' ? 'completed' : null,
    sessionId,
    blocks,
    currentBlockIndex,
    skippedBlockIds,
    rest: watchRest,
    defaultRestSeconds: currentBlock?.targetRestSeconds ?? 180,
    currentBlockCompletedSets: currentBlock ? getSetsForBlock(currentBlock.id).length : 0,
    unit: preferences.units,
    goToBlock: (index) => {
      const target = blocks[index];
      if (!target) return;
      setCurrentBlockIndex(index);
      // Resume a partially-done block at its next set (as handleNextExercise does).
      setCurrentSetNumber(getSetsForBlock(target.id).length + 1);
      setAmrapAcceptedBlockId(null);
    },
    finishWorkout: handleWorkoutComplete,
  });

  // Apple Watch live heart rate (display-only, like motion — never read by
  // suggestions, RIR, progression or rest). Readings are kept in memory; the
  // rest timer shows the live BPM and each completed set its avg / max and
  // the HR at the end of the rest before it. Nothing renders without a watch.
  useWatchHeartRateListener(phase === 'workout', sessionId);
  const heartRateSetsRef = useRef(completedSets);
  heartRateSetsRef.current = completedSets;
  const heartRateBlocksRef = useRef(blocks);
  heartRateBlocksRef.current = blocks;
  // Stable identity so the memoized ExerciseCards don't re-render for it;
  // each line subscribes to the readings itself.
  const renderSetHeartRate = useCallback(
    (set: SetLog) => {
      const loggedAtMs = Date.parse(set.loggedAt);
      if (!Number.isFinite(loggedAtMs)) return null;
      let previousLoggedAtMs: number | null = null;
      for (const other of heartRateSetsRef.current) {
        const t = Date.parse(other.loggedAt);
        if (other.id !== set.id && t < loggedAtMs && (previousLoggedAtMs == null || t > previousLoggedAtMs)) {
          previousLoggedAtMs = t;
        }
      }
      const exercise = heartRateBlocksRef.current.find((b) => b.id === set.exerciseBlockId)?.exercise;
      const heldSeconds = getSetDuration(set, exercise);
      const workSeconds =
        heldSeconds != null
          ? estimateSetWorkSeconds(heldSeconds, true)
          : estimateSetWorkSeconds(getSetReps(set, exercise) ?? 0, false);
      return (
        <SetHeartRateLine
          sessionId={sessionId}
          setNumber={set.setNumber}
          loggedAtMs={loggedAtMs}
          workSeconds={workSeconds}
          previousLoggedAtMs={previousLoggedAtMs}
        />
      );
    },
    [sessionId]
  );

  if (holdingPreview && heldPreview) {
    return (
      <WorkoutStartPreview
        preview={heldPreview}
        stage={null}
        unit={previewUnit}
        earlySet={previewEarlySet}
        onLogFirstSet={(set) => {
          recordEarlyLoggedSet(sessionId, set);
          setPreviewReleased(true);
        }}
        onShowFull={() => setPreviewReleased(true)}
      />
    );
  }

  if (phase === 'loading') {
    // A start that just navigated here knows its exercises: show the first
    // one, usable, while the rows are written and this screen loads.
    if (startPreview && startPreview.exercises.length > 0) {
      return (
        <WorkoutStartPreview
          preview={startPreview}
          stage={pendingBuildStage}
          unit={previewUnit}
          earlySet={previewEarlySet}
          onLogFirstSet={(set) => recordEarlyLoggedSet(sessionId, set)}
        />
      );
    }
    // Skeleton matching the workout layout instead of a full-screen spinner
    // (P2-16) — mirrors this route's loading.tsx so route-level and
    // in-page loading states look identical.
    return (
      <div className="max-w-2xl mx-auto space-y-4" aria-busy="true">
        <div className="animate-pulse py-4">
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="h-7 bg-fill rounded w-40" />
              <div className="h-4 bg-fill rounded w-28" />
            </div>
            <div className="h-11 w-24 bg-fill rounded-lg" />
          </div>
        </div>
        <p role="status" className="text-subhead text-ink-3">
          {pendingBuildStage === 'building'
            ? 'Picking weights from your history…'
            : pendingBuildStage === 'saving'
              ? 'Saving your exercises…'
              : fromCreate
                ? 'Starting workout…'
                : 'Loading workout…'}
        </p>
        <SkeletonExercise />
        <SkeletonExercise />
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div className="max-w-lg mx-auto py-8">
        <Card className="text-center py-8">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-status-bad/20 flex items-center justify-center">
            <svg className="w-8 h-8 text-status-bad" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </div>
          <p className="text-headline font-medium text-ink">Error loading workout</p>
          <p className="text-ink-3 mt-1">{error}</p>
          {heldEarlySet && (
            <p className="mt-3 rounded-lg bg-status-warn/10 px-3 py-2 text-subhead text-ink" data-testid="workout-error-early-set">
              The set you logged before the workout opened ({formatWeight(heldEarlySet.weightKg, preferences.units)} × {heldEarlySet.repCount}) wasn&apos;t saved. Log it again once your workout opens.
            </p>
          )}
          <Button className="mt-4" onClick={() => router.push('/dashboard/workout')}>
            Go back
          </Button>
        </Card>
      </div>
    );
  }

  if (phase === 'summary' && session) {
    // Check if this is a previously completed workout (viewing from history)
    const isViewingCompleted = session.state === 'completed' && !!session.completedAt;
    
    // Build exercise histories for PR detection in summary
    const exerciseHistoriesForSummary = Object.entries(exerciseHistories).reduce((acc, [exerciseId, history]) => {
      const exercise = blocks.find(b => b.exerciseId === exerciseId)?.exercise;
      // Same baseline as the live celebration: heaviest weight lifted, most
      // reps at it, best e1RM, and the sets already lifted.
      const baseline = prBaselineFromRecord(history.personalRecord);
      acc[exerciseId] = {
        exerciseId,
        exerciseName: exercise?.name || 'Exercise',
        previousBest: baseline ? {
          weight: baseline.weightKg,
          reps: baseline.reps,
          e1rm: baseline.e1rm,
          liftedSets: baseline.liftedSets,
        } : undefined,
      };
      return acc;
    }, {} as Record<string, { exerciseId: string; exerciseName: string; previousBest?: { weight: number; reps: number; e1rm: number; liftedSets?: { weightKg: number; count: number }[] } }>);
    
    return (
      <div className="py-8">
        <SessionSummary
          session={isViewingCompleted ? session : {
            ...session,
            state: 'completed',
            // Frozen once at Finish — using Date.now() here would re-render a
            // new completion time every tick.
            completedAt: finishSnapshot?.completedAt ?? session.completedAt,
          }}
          exerciseBlocks={blocks.filter((b) => !skippedBlockIds.has(b.id))}
          skippedBlocks={blocks.filter((b) => skippedBlockIds.has(b.id))}
          allSets={completedSets}
          exerciseHistories={exerciseHistoriesForSummary}
          amrapCalibrations={sessionCalibrations}
          enhancedAthleteMode={enhancedAthleteModeActive}
          unit={preferences.units}
          durationSeconds={
            isViewingCompleted ? session.durationSeconds : finishSnapshot?.durationSeconds ?? null
          }
          onSubmit={isViewingCompleted ? undefined : handleSummarySubmit}
          onSaveAndViewReport={
            isViewingCompleted ? undefined : (data) => handleSummarySubmit(data, { viewReport: true })
          }
          initialMuscleRatings={(() => {
            // Base: legacy per-exercise block feedback (sessions resumed from
            // before the finish popup). The popup's answers win per field.
            const merged: MuscleFeedbackRatings = { ...finishLegacyRatings };
            for (const [muscle, rating] of Object.entries(finishMuscleRatings)) {
              const key = muscle as StandardMuscleGroup;
              merged[key] = { ...merged[key], ...rating };
            }
            return merged;
          })()}
          readOnly={isViewingCompleted}
        />
        <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
          {isViewingCompleted ? (
            <>
              <Button variant="outline" onClick={() => router.push('/dashboard/history')}>
                ← Back to History
              </Button>
              {SOCIAL_FEATURES_ENABLED && (
                <Button variant="outline" onClick={() => setShowShareModal(true)}>
                  Share workout
                </Button>
              )}
            </>
          ) : (
            SOCIAL_FEATURES_ENABLED && (
              <Button variant="outline" onClick={() => setShowShareModal(true)}>
                Post to your feed
              </Button>
            )
          )}
        </div>
        
        {/* Share Workout Modal (community sharing — hidden with the social features) */}
        {SOCIAL_FEATURES_ENABLED && <ShareWorkoutModal
          workoutSessionId={sessionId}
          isOpen={showShareModal}
          onClose={() => setShowShareModal(false)}
          onSuccess={() => {
            setShowShareModal(false);
            // Optionally show success message or refresh
          }}
        />}

        {/* B1: offer to count a matching ad-hoc workout toward the mesocycle */}
        <ConfirmModal
          isOpen={showClaimPrompt}
          onClose={handleDeclineClaim}
          onConfirm={handleConfirmClaim}
          title="Count toward your training block?"
          message={`This workout looks like ${claimCandidate?.dayName ?? 'your next planned session'}. Counting it advances your program to the next session — otherwise it stays an extra workout.`}
          confirmText="Count it"
          cancelText="Keep as extra"
        />
      </div>
    );
  }

  // Opt-in plan builder ("Build a plan for me" on the empty workout): the
  // target picker -> auto-built draft -> Start flow. Its "Build manually"
  // drops back to the normal workout page below. An empty workout otherwise
  // renders the normal page with the empty-state panel in the list slot.
  if (workoutBodyView === 'plan-setup') {
    return (
      <div className="max-w-2xl mx-auto flex flex-col min-h-[calc(100vh-9rem)] pb-8">
        {/* Header: back chevron + title/timer on the left, Finish on the right */}
        <div className="sticky top-0 z-10 bg-canvas py-4 -mx-4 px-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1 min-w-0">
              <button
                onClick={() => router.push('/dashboard/log')}
                aria-label="Minimize workout"
                title="Minimize workout"
                className="w-11 h-11 -ml-2 flex-shrink-0 flex items-center justify-center rounded-lg text-ink-2 hover:bg-fill hover:text-ink transition-colors"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.25} d="M15 19l-7-7 7-7" />
                </svg>
              </button>
              <div className="min-w-0">
                <h1 className="text-large-title font-bold text-ink">Workout</h1>
                <div className="flex items-center gap-1.5 text-ink-2 mt-0.5">
                  <svg className="w-4 h-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <circle cx="12" cy="12" r="9" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
                  </svg>
                  <span className="tabular-nums">{workoutTimer.formattedTime}</span>
                  <span className="text-ink-3">·</span>
                  <span className="truncate">Building a plan</span>
                </div>
              </div>
            </div>
            <button
              onClick={handleWorkoutComplete}
              className="flex-shrink-0 px-6 py-3 rounded-2xl bg-fill text-ink-2 text-headline font-semibold hover:bg-sep hover:text-ink-2 transition-colors"
            >
              Finish
            </button>
          </div>
        </div>

        {/* Setup flow: pick targets → auto-built draft → Start. "Build
            manually" returns to the empty workout page. */}
        <WorkoutSetupFlow
          sessionId={sessionId}
          unavailableEquipmentIds={locationUnavailableEquipmentIds}
          unavailableExerciseIds={setupUnavailableExerciseIds}
          usageCounts={frequentExerciseIds}
          onBuildManually={() => setEmptySetupMode('manual')}
          onRequestAddToPlan={(add) => {
            planAddRef.current = add;
            setShowAddExercise(true);
            setShowAllExercises(false);
            fetchExercises();
          }}
          onStart={handleStartPlan}
          disabled={isAddingExercise || isCopyingLastWorkout}
          pickStepExtras={
            <>
              {/* Inline readiness detail (map, zones, forecast), collapsed. */}
              <EmptyWorkoutReadiness
                quickAddExercises={[]}
                onAddExercise={handleAddExercise}
                disabled={isAddingExercise || isCopyingLastWorkout}
              />

              {/* Alternative: copy the previous workout wholesale */}
              <button
                onClick={handleCopyLastWorkout}
                disabled={isAddingExercise || isCopyingLastWorkout}
                className="mt-10 mx-auto flex items-center gap-2 text-ink-2 hover:text-ink font-medium disabled:opacity-50 transition-colors"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                {isCopyingLastWorkout ? 'Copying last workout…' : 'Copy last workout instead'}
              </button>
            </>
          }
        />

        {/* Destructive escape hatch pinned to the bottom */}
        <button
          onClick={() => setShowCancelModal(true)}
          className="mt-auto pt-16 mx-auto text-status-bad hover:text-status-bad font-medium transition-colors"
        >
          Discard workout
        </button>

        {/* Add Exercise Modal */}
        {showAddExercise && (
          <AddExercisePicker
            variant="empty"
            availableExercises={availableExercises}
            exerciseSearch={exerciseSearch}
            onExerciseSearchChange={setExerciseSearch}
            selectedMuscleFilter={selectedMuscleFilter}
            onSelectedMuscleFilterChange={setSelectedMuscleFilter}
            selectedEquipmentGroups={selectedEquipmentGroups}
            onToggleEquipmentGroup={toggleEquipmentGroup}
            showMuscleDropdown={showMuscleDropdown}
            onShowMuscleDropdownChange={setShowMuscleDropdown}
            showSortDropdown={showSortDropdown}
            onShowSortDropdownChange={setShowSortDropdown}
            showLocationDropdown={showLocationDropdown}
            onShowLocationDropdownChange={setShowLocationDropdown}
            exerciseSortOption={exerciseSortOption}
            onExerciseSortOptionChange={setExerciseSortOption}
            showAllExercises={showAllExercises}
            onToggleShowAllExercises={() => setShowAllExercises((v) => !v)}
            gymLocations={gymLocations}
            selectedLocationFilter={selectedLocationFilter}
            onSelectedLocationFilterChange={setSelectedLocationFilter}
            unavailableEquipmentIds={locationUnavailableEquipmentIds}
            unavailableExerciseIds={unavailableExerciseIds}
            stapleExerciseIds={stapleExerciseIds}
            frequentExerciseIds={frequentExerciseIds}
            lastDoneExercises={lastDoneExercises}
            favoriteExerciseIds={favoriteExerciseIds}
            onToggleFavorite={toggleFavorite}
            selectedExercisesToAdd={selectedExercisesToAdd}
            onToggleExerciseSelection={toggleExerciseSelection}
            isAddingExercise={isAddingExercise}
            sessionDuration={pickerSessionDuration}
            onClose={handleCloseAddExerciseModal}
            onAddSelected={handleAddSelectedExercises}
          />
        )}

        {/* Cancel Workout confirmation — must exist in this branch too, or the
            header button above is a no-op on empty workouts (P0-1). */}
        {showCancelModal && (
          <CancelWorkoutModal
            totalCompletedSets={0}
            isCancelling={isCancelling}
            onKeepGoing={() => setShowCancelModal(false)}
            onConfirm={handleCancelWorkout}
          />
        )}

        {/* Finish confirmation — same early-return branch caveat as above.
            No sets logged → no muscles to rate; degrades to a plain confirm. */}
        <MuscleGroupFeedbackModal
          isOpen={showFinishConfirm}
          onClose={() => setShowFinishConfirm(false)}
          onConfirm={confirmFinishWorkout}
          muscles={finishFeedbackMuscles}
          initialRatings={finishLegacyRatings}
          message="No sets have been logged yet. Finish anyway?"
        />
      </div>
    );
  }

  // Check if a block is complete (getSetsForBlock is declared near the top of
  // the component)
  const isBlockComplete = (block: ExerciseBlockWithExercise) => {
    const blockSets = getSetsForBlock(block.id);
    return blockSets.length >= block.targetSets;
  };

  // "Next Exercise →" target: the next block that still has work to do (not
  // skipped, fewer working sets than target). Performed-order keeps started
  // blocks BEFORE the current one, so after a backtrack the pending blocks can
  // all sit at lower indices — search forward from the current block first,
  // then wrap to the top. -1 when nothing but the current block has work left.
  const findNextExerciseIndex = (): number => {
    const hasWorkLeft = (b: ExerciseBlockWithExercise) =>
      !skippedBlockIds.has(b.id) && !isBlockComplete(b);
    for (let i = currentBlockIndex + 1; i < blocks.length; i++) {
      if (hasWorkLeft(blocks[i])) return i;
    }
    for (let i = 0; i < currentBlockIndex; i++) {
      if (hasWorkLeft(blocks[i])) return i;
    }
    return -1;
  };

  // Calculate overall workout progress (skipped blocks excluded)
  const activeBlocks = blocks.filter(b => !skippedBlockIds.has(b.id));
  const totalPlannedSets = activeBlocks.reduce((sum, b) => sum + b.targetSets, 0);
  const totalCompletedSets = completedSets.filter(s => !s.isWarmup && s.setType !== 'warmup').length;
  const overallProgress = totalPlannedSets > 0 ? (totalCompletedSets / totalPlannedSets) * 100 : 0;

  // The block under the finger during a reorder, looked up by id so the
  // floating preview can never re-target itself when the list reorders.
  const draggedBlock = draggedBlockId
    ? blocks.find((b) => b.id === draggedBlockId) ?? null
    : null;

  // Duration estimate copy. Before the first set the honest number is the whole
  // planned session; once the timer runs it's elapsed + what's left, and the
  // hint says whether the model has been corrected by today's actual pace.
  const durationTotalLabel = formatDurationEstimate(durationEstimate.projectedTotalSeconds);
  const durationHint =
    durationEstimate.totalSets === 0
      ? 'Add exercises to see how long this will take'
      : `Estimated ${durationTotalLabel} total · ${durationEstimate.totalSets} sets across ` +
        `${durationEstimate.exerciseCount} exercise${durationEstimate.exerciseCount === 1 ? '' : 's'}` +
        (durationEstimate.isCalibrated ? ' · adjusted to your pace today' : '');

  // Header: workout label + per-exercise progress segments (skipped excluded)
  // Derived from activeBlocks (skipped excluded) so it matches the resume
  // pill, which is fed the same filtered block list via the store sync.
  const workoutLabel = deriveWorkoutLabel(activeBlocks.map(b => b.exercise.primaryMuscle));
  const headerSegments: ExerciseSegmentStatus[] = activeBlocks.map((b) =>
    isBlockComplete(b) ? 'completed' : b.id === currentBlock?.id ? 'active' : 'pending'
  );
  const currentExerciseNumber =
    Math.max(0, activeBlocks.findIndex((b) => b.id === currentBlock?.id)) + 1;

  // Up-next rows: non-active blocks with nothing logged yet (skipped ones
  // render greyed with an Undo). Everything else stays in the main list.
  //
  // While reordering, everything is ONE list in block order: two sections
  // (with the "Up next" heading between them) made rows jump across the split
  // and dropped exercises land somewhere other than where they were let go
  // (user report). And an exercise placed ABOVE the current one stays in the
  // main list where it was put, instead of reappearing down in Up next.
  const isBlockInMainList = (index: number) => {
    const b = blocks[index];
    if (!b) return false;
    if (isDraggingBlock) return true;
    return index <= currentBlockIndex || getSetsForBlock(b.id).length > 0;
  };
  const upNextEntries = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ index }) => !isBlockInMainList(index));

  // Truncate an interpolated exercise name so the row menu keeps a fixed width.
  const truncateName = (s: string, n = 24) =>
    s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;

  // Superset-cluster adjacency for a main-list row. A "cluster" is two adjacent
  // blocks sharing a supersetGroupId (v1 is pairs-only). If a drag-reorder left
  // the pair non-adjacent, neither side reports clustered — the row then renders
  // the degraded per-row indigo border instead of the continuous cluster chrome.
  const getClusterInfo = (index: number) => {
    const block = blocks[index];
    const group = block?.supersetGroupId ?? null;
    if (!group) {
      return { inGroup: false, clustered: false, isFirst: false, isLast: false, slot: null as string | null, restSeconds: 0 };
    }
    const prev = blocks[index - 1];
    const next = blocks[index + 1];
    const adjPrev = !!prev && prev.supersetGroupId === group;
    const adjNext = !!next && next.supersetGroupId === group;
    const clustered = adjPrev || adjNext;
    // Slot letter by list position among adjacent members (A above B), so a
    // drag that inverted supersetOrder never shows "B" above "A".
    const slot = clustered ? (adjPrev ? 'B' : 'A') : null;
    // Rest shown on the cluster header = the last member's per-set rest (the
    // round-robin rests after the last block of a round; see supersetFlow).
    const lastMember = adjNext ? next : block;
    return {
      inGroup: true,
      clustered,
      isFirst: clustered && !adjPrev,
      isLast: clustered && !adjNext,
      slot,
      restSeconds: lastMember.targetRestSeconds ?? 0,
    };
  };

  // Single overflow menu for a main-list row: the one most-relevant link/unlink
  // action (pairs-only rules), then Swap / Plate calculator / Watch form, then
  // the destructive Remove below a separator. Reuses the existing mutations
  // (toggleSuperset / unlinkSupersetGroup / page-level swap / delete-confirm).
  const buildRowMenuItems = (index: number): RowMenuItem[] => {
    const block = blocks[index];
    const items: RowMenuItem[] = [];

    // Exercise info sheet — formerly the ⓘ button in the card header (the
    // exercise name still opens the same sheet directly).
    items.push({
      key: 'info',
      label: 'Exercise info',
      icon: <IconInfoCircle size={16} className="text-ink-2" stroke={2} />,
      onSelect: () => {
        setDetailsInitialTab(undefined);
        setSelectedExerciseForDetails(block.exercise);
      },
    });

    const inCluster = block.supersetGroupId !== null;
    const next = blocks[index + 1];
    const prev = blocks[index - 1];
    const nextInList = index + 1 < blocks.length && isBlockInMainList(index + 1);
    const prevInList = index - 1 >= 0 && isBlockInMainList(index - 1);
    const isLastMainRow = !blocks.some((b, i) => i > index && isBlockInMainList(i));

    const linkIcon = (
      <svg className="h-4 w-4 text-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 010 5.656l-3 3a4 4 0 01-5.656-5.656l1.5-1.5m8.656-4.328a4 4 0 015.656 5.656l-1.5 1.5" />
      </svg>
    );

    // Never show two link options — pick the single most relevant.
    if (inCluster) {
      items.push({
        key: 'unlink',
        label: 'Unlink from superset',
        icon: linkIcon,
        onSelect: () => { if (block.supersetGroupId) void unlinkSupersetGroup(block.supersetGroupId); },
      });
    } else if (nextInList && next && next.supersetGroupId === null) {
      items.push({
        key: 'link-next',
        label: `Link with ${truncateName(next.exercise.name)}`,
        icon: linkIcon,
        onSelect: () => void toggleSuperset(index),
      });
    } else if (isLastMainRow && prevInList && prev && prev.supersetGroupId === null) {
      items.push({
        key: 'link-prev',
        label: `Link with ${truncateName(prev.exercise.name)}`,
        icon: linkIcon,
        onSelect: () => void toggleSuperset(index - 1),
      });
    }

    items.push({
      key: 'swap',
      label: 'Swap exercise',
      icon: (
        <svg className="h-4 w-4 text-status-warn" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
        </svg>
      ),
      onSelect: () => {
        setTemporarySwap(false);
        setSwapTargetBlockId(block.id);
        setSwapSearchQuery('');
        if (availableExercises.length === 0) fetchExercises();
        setShowPageLevelSwapModal(true);
      },
    });

    // Which machine this lift is on. Sits next to Swap because it answers the
    // question Swap gets misused for: users duplicate an exercise per gym
    // ("Hip Adduction (annex)") to stop two stacks averaging together, which
    // fragments volume and muscle mapping. This does it properly — one
    // exercise, two calibration tracks.
    {
      const override = blockLocations[block.id] ?? null;
      const overrideName = override ? locationNameById(override) : null;
      items.push({
        key: 'location',
        label: hasLocationOverride(override, sessionLocationId)
          ? `Machine: ${truncateName(overrideName ?? 'elsewhere')}`
          : 'Different machine?',
        icon: (
          <IconMapPin
            size={16}
            className={
              hasLocationOverride(override, sessionLocationId)
                ? 'text-action'
                : 'text-ink-2'
            }
            stroke={2}
          />
        ),
        onSelect: () => setLocationPickerTarget({ kind: 'exercise', blockId: block.id }),
      });
    }

    items.push({
      key: 'plates',
      label: 'Plate calculator',
      icon: (
        <svg className="h-4 w-4 text-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
        </svg>
      ),
      onSelect: () => {
        const initial = block.targetWeightKg > 0 ? block.targetWeightKg : undefined;
        setPlateCalculatorWeight(initial);
        setPlateCalculatorBlockId(block.id);
        setShowPlateCalculator(true);
      },
    });

    items.push({
      key: 'watch',
      label: 'Watch form',
      icon: (
        <svg className="h-4 w-4 text-red-500" viewBox="0 0 24 24" fill="currentColor">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      ),
      onSelect: () => {
        window.open(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(block.exercise.name + ' exercise form')}`,
          '_blank',
          'noopener,noreferrer'
        );
      },
    });

    items.push({
      key: 'remove',
      label: 'Remove',
      separatorBefore: true,
      destructive: true,
      icon: (
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
        </svg>
      ),
      onSelect: () => setDeleteConfirmBlock({ id: block.id, name: block.exercise.name }),
    });

    return items;
  };
  // Keep the stable getRowMenuItems wrapper (passed to the memoized
  // ExerciseCard) pointed at this render's builder.
  rowMenuItemsBuilderRef.current = buildRowMenuItems;

  // Expand a collapsed exercise row (collapse UI state only — session state is
  // untouched). Leaving collapse-all mode keeps every other exercise collapsed
  // so exactly the tapped row expands.
  const revealBlock = (blockId: string) => {
    if (allCollapsed) {
      setAllCollapsed(false);
      setCollapsedBlocks(new Set(blocks.filter((b) => b.id !== blockId).map((b) => b.id)));
    } else {
      setCollapsedBlocks((prev) => {
        if (!prev.has(blockId)) return prev;
        const next = new Set(prev);
        next.delete(blockId);
        return next;
      });
    }
  };

  // Vertical shift applied to non-dragged rows while a drag is in flight
  const getDragTranslateY = (index: number, isBeingDragged: boolean): number => {
    if (!isDraggingBlock || draggedBlockIndex === null || dragOverBlockIndex === null || isBeingDragged) {
      return 0;
    }
    const itemHeight = 60; // Approximate height of a collapsed item
    if (draggedBlockIndex < dragOverBlockIndex) {
      // Dragging down: items between original and target shift up
      if (index > draggedBlockIndex && index <= dragOverBlockIndex) return -itemHeight;
    } else if (draggedBlockIndex > dragOverBlockIndex) {
      // Dragging up: items between target and original shift down
      if (index >= dragOverBlockIndex && index < draggedBlockIndex) return itemHeight;
    }
    return 0;
  };

  const restBarVisible = showRestTimer && !pendingDropset;
  // Any bottom-anchored chrome present → reserve room below the in-flow action
  // bar so the fixed stack never covers it. The toast can stack on top of the
  // timer, so when it's showing reserve the taller amount.
  // One toast at a time: the sanity-check toast waits while a regular toast
  // (e.g. "Set 3 logged · Undo") is up, so it never stacks on top of it and
  // the Undo stays reachable; it shows once that toast is gone.
  const sanityToastVisible = !!sanityCheckResult && toasts.length === 0;
  const bottomPad =
    sanityToastVisible || toasts.length > 0 ? 'pb-56' : restBarVisible ? 'pb-32' : 'pb-8';

  // Top-of-screen banners, most important first (WorkoutNoticeStack shows
  // one and collapses the rest behind "N more notes").
  const workoutNotices: WorkoutNotice[] = [];
  if (failedSyncCount > 0) {
    workoutNotices.push({
      key: 'sync-failed',
      node: (
        <div
          className="flex items-center gap-2.5 rounded-xl border border-status-bad/45 bg-status-bad/10 px-4 py-2.5 text-subhead text-status-bad"
          role="alert"
          data-testid="sync-failed-banner"
        >
          <span aria-hidden="true">⚠</span>
          <span className="flex-1">
            {failedSyncCount} set change{failedSyncCount !== 1 ? 's' : ''} couldn&rsquo;t be saved to
            your account. {failedSyncCount !== 1 ? 'They are' : 'It is'} kept on this phone — edit
            the marked set or retry.
          </span>
          <button
            type="button"
            onClick={retryFailedSync}
            className="flex-shrink-0 rounded-lg border border-status-bad/45 px-2.5 py-1 font-medium"
          >
            Retry
          </button>
        </div>
      ),
    });
  }
  if (!isOnline) {
    workoutNotices.push({
      key: 'offline',
      node: (
        <div
          className="flex items-center gap-2.5 rounded-xl border border-status-warn/45 bg-status-warn/10 px-4 py-2.5 text-subhead text-status-warn"
          role="status"
        >
          <span aria-hidden="true">⚠</span>
          <span>
            You&rsquo;re offline — sets are saved on this phone and will sync automatically.
            {outboxSize > 0 && ` ${outboxSize} set${outboxSize !== 1 ? 's' : ''} queued.`}
          </span>
        </div>
      ),
    });
  }
  if (error) {
    workoutNotices.push({
      key: 'error',
      node: (
        <div className="p-3 bg-status-bad/10 border border-status-bad/30 rounded-lg flex items-center gap-2">
          <svg className="w-5 h-5 text-status-bad flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span className="text-subhead text-status-bad">{error}</span>
          <button 
            onClick={() => setError(null)} 
            className="ml-auto p-1 hover:bg-status-bad/20 rounded"
          >
            <svg className="w-4 h-4 text-status-bad" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      ),
    });
  }
  if (idlePrompt.shouldShowPrompt) {
    workoutNotices.push({
      key: 'idle',
      node: (
        <IdleWorkoutPrompt
          onDismiss={idlePrompt.dismissPrompt}
          onFinish={handleWorkoutComplete}
        />
      ),
    });
  }
  if (baseReadinessModulation?.banner && !readinessBannerDismissed && !readinessOverridden) {
    workoutNotices.push({
      key: 'readiness',
      node: (
        <div className="flex items-center gap-3 bg-status-warn-tint text-status-warn text-subhead px-4 py-2.5 rounded-card">
          <span className="flex-1">{baseReadinessModulation.banner}</span>
          <button
            onClick={() => setReadinessOverridden(true)}
            className="flex-shrink-0 font-semibold underline underline-offset-2"
          >
            Train as planned
          </button>
          <button
            onClick={() => setReadinessBannerDismissed(true)}
            className="flex-shrink-0 p-0.5"
            aria-label="Dismiss"
          >
            <IconX size={14} />
          </button>
        </div>
      ),
    });
  }
  if (!recalcDismissed && staleTargetCount > 0) {
    workoutNotices.push({
      key: 'recalc',
      node: (
        <RecalcTargetsBanner
          staleCount={staleTargetCount}
          changes={staleTargetChanges}
          unit={preferences.units}
          isApplying={isRecalculating}
          onApply={applyRecalc}
          onDismiss={() => setRecalcDismissed(true)}
        />
      ),
    });
  }
  if (coachMessage && aiCoachNotesEnabled) {
    workoutNotices.push({
      key: 'coach',
      node: (
        <Card className="overflow-hidden border-action/20 bg-action/5 ">
          <button
            onClick={() => setShowCoachMessage(!showCoachMessage)}
            className="w-full p-4 flex items-center gap-3 text-left"
          >
            <div className="w-10 h-10 rounded-full bg-action-tint flex items-center justify-center flex-shrink-0">
              <IconBarbell className="h-5 w-5 text-action" stroke={1.75} aria-hidden="true" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-ink">Coach&apos;s notes</p>
              <p className="text-subhead text-ink-2 truncate">
                {showCoachMessage ? 'Tap to collapse' : coachMessage.greeting}
              </p>
            </div>
            <svg 
              className={`w-5 h-5 text-ink-2 transition-transform ${showCoachMessage ? 'rotate-180' : ''}`} 
              fill="none" 
              viewBox="0 0 24 24" 
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          
          {showCoachMessage && (
            <div className="px-4 pb-4 space-y-4">
              {/* Greeting & Overview */}
              <div className="pl-13 space-y-2">
                <p className="text-ink font-medium">{coachMessage.greeting}</p>
                <p className="text-subhead text-ink-2">{coachMessage.overview}</p>
              </div>

              {/* AI-Powered Coach Notes - only show if enabled */}
              {aiCoachNotesEnabled && (
                <>
                  {isLoadingAiNotes ? (
                    <div className="ml-13 p-3 rounded-lg bg-fill border border-sep">
                      <div className="flex items-center gap-3">
                        <LoadingAnimation type="dots" size="sm" />
                        <p className="text-subhead text-ink-2">Your coach is reviewing your session...</p>
                      </div>
                    </div>
                  ) : aiCoachNotes ? (
                    <div className="ml-13 p-3 rounded-lg bg-action/10 border border-action/20">
                      <div className="flex items-start gap-2">
                        <IconMessageCircle className="h-5 w-5 flex-shrink-0 text-action mt-0.5" stroke={1.75} aria-hidden="true" />
                        <p className="text-subhead text-action leading-relaxed">
                          {aiCoachNotes}
                        </p>
                      </div>
                    </div>
                  ) : coachMessage.personalizedInsight && (
                    <div className="ml-13 p-3 rounded-lg bg-action/10 border border-action/20">
                      <p className="text-subhead text-action">
                        {coachMessage.personalizedInsight}
                      </p>
                    </div>
                  )}
                </>
              )}

              {/* Tips */}
              <div className="space-y-2">
                <p className="text-caption font-semibold text-ink-3 pl-13">
                  Pro tips
                </p>
                <div className="pl-13 space-y-1">
                  {coachMessage.tips.map((tip, idx) => (
                    <p key={idx} className="text-caption text-ink-2 flex gap-2">
                      <span className="text-action">•</span>
                      {tip}
                    </p>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>
      ),
    });
  }

  return (
    <div className={`max-w-2xl mx-auto space-y-6 ${bottomPad}`}>
      {/* Pause overlay - shown when workout is paused */}
      <PauseOverlay
        isPaused={workoutTimer.isPaused}
        elapsedTime={workoutTimer.formattedTime}
        onResume={workoutTimer.resume}
      />

      {/* Auto-adjust message */}
      {autoAdjustMessage && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-full mx-4">
          <div className="bg-action-tint dark:bg-action/20 backdrop-blur-sm border border-action/40 dark:border-action/30 rounded-xl px-4 py-3 shadow-lg flex items-center gap-3">
            <IconRefresh className="h-5 w-5 flex-shrink-0 text-action" stroke={1.75} aria-hidden="true" />
            <p className="text-subhead text-on-action dark:text-action flex-1">{autoAdjustMessage}</p>
            <button
              onClick={() => setAutoAdjustMessage(null)}
              className="text-action hover:text-on-action dark:text-action dark:hover:text-action"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      )}
      
      {/* Workout header */}
      <WorkoutHeader
        workoutName={workoutLabel}
        exerciseNumber={currentExerciseNumber}
        exerciseTotal={activeBlocks.length}
        segments={headerSegments}
        remainingDurationLabel={
          durationEstimate.remainingSets > 0
            ? formatDurationEstimate(durationEstimate.remainingSeconds)
            : null
        }
        remainingDurationHint={durationHint}
        startedAt={session?.startedAt ?? null}
        timerStarted={timerStartedAt !== null}
        workoutTimer={workoutTimer}
        allCollapsed={allCollapsed}
        onToggleAllCollapsed={() => setAllCollapsed(!allCollapsed)}
        showToolsMenu={showToolsMenu}
        onToggleToolsMenu={() => setShowToolsMenu((v) => !v)}
        onCloseToolsMenu={() => setShowToolsMenu(false)}
        injuryCount={temporaryInjuries.length}
        onOpenInjuryModal={() => setShowInjuryModal(true)}
        onOpenReadinessModal={() => setShowReadinessModal(true)}
        onOpenMuscleReadiness={() => setShowMuscleReadinessSheet(true)}
        onOpenPlateCalculator={() => { setPlateCalculatorBlockId(null); setShowPlateCalculator(true); }}
        locationName={sessionLocationName}
        onOpenLocationPicker={() => setLocationPickerTarget({ kind: 'session' })}
        isDeload={session?.isDeload ?? false}
        onToggleDeload={handleToggleDeloadSession}
        onCancelWorkout={() => setShowCancelModal(true)}
        onAddExercise={handleOpenAddExercise}
        onSaveAsTemplate={() => setShowSaveTemplateModal(true)}
        onFinishWorkout={handleWorkoutComplete}
        onMinimize={() => router.push('/dashboard/log')}
      />

      {session && currentBlock && !skippedBlockIds.has(currentBlock.id) && (() => {
        const gym = resolveEffectiveLocation(blockLocations[currentBlock.id], sessionLocationId);
        const next = blocks.findIndex((b, i) => i > currentBlockIndex && !skippedBlockIds.has(b.id) && !isBlockComplete(b));
        return <GymTools key={JSON.stringify([currentBlock.id, currentBlock.exerciseId, gym])}
          user={session.userId} gym={gym} gymName={locationNameById(gym)}
          exercise={currentBlock.exerciseId} name={currentBlock.exercise.name}
          showBusy={!isBlockComplete(currentBlock)}
          canDefer={next >= 0 && !currentBlock.supersetGroupId && currentBlockSets.length === 0}
          onDefer={() => {
            const reordered = deferBlock(blocks, currentBlockIndex);
            if (!reordered || next < 0 || currentBlockSets.length) return;
            setBlocks(reordered);
            setCurrentBlockIndex(next - 1);
            void persistBlockOrder(reordered);
          }}
          onSwap={() => {
            setTemporarySwap(true);
            setSwapTargetBlockId(currentBlock.id);
            setSwapSearchQuery('');
            if (!availableExercises.length) fetchExercises();
            setShowPageLevelSwapModal(true);
          }} />;
      })()}
      {session && !!activeBlocks.length && <SessionTools blocks={blocks} done={completedSets}
        skipped={skippedBlockIds} user={session.userId} session={session.id} deload={session.isDeload}
        resize={handleTargetSetsChange} skip={handleSkipBlock} pair={toggleSuperset} />}
      {/* One banner at a time; the rest behind "N more notes". */}
      <WorkoutNoticeStack notices={workoutNotices} />

      {/* Weekly volume strip: per-muscle rolling-7-day sets (incl. this session)
          vs the MEV–MRV band, for the muscles this workout trains. Tapping a
          chip opens the full "What to train" volume + recovery sheet. Hidden
          on an empty workout, where the empty state's "Muscle readiness" and
          "Sets this week" rows open the same sheet (show less up front).
          Beginner mode hides it: MEV/MRV bands are noise in week one (the
          same sheet stays one tap away in the header menu). */}
      {workoutBodyView !== 'empty' && !beginnerMode && (
      <WorkoutVolumeStrip
        rows={weeklyVolumeRows}
        isLoading={weeklyVolumeLoading}
        onOpenDetail={() => setShowMuscleReadinessSheet(true)}
        suggestions={volumeDeficitSuggestions}
        onAddSetsToBlock={(blockId, addSets) => {
          const block = blocks.find((b) => b.id === blockId);
          if (block) handleTargetSetsChange(blockId, block.targetSets + addSets);
        }}
        onAddExerciseForMuscle={(muscle) => {
          // Land the user in the picker already filtered to the deficit
          // muscle; a stale search string would override the filter view.
          setExerciseSearch('');
          setSelectedMuscleFilter(muscle);
          handleOpenAddExercise();
        }}
      />
      )}

      {/* First workout guidance */}
      {isFirstWorkout && showBeginnerTips && workoutNotices.length === 0 && (
        <InlineHint id="first-workout-intro">
          <div>
            <p className="font-medium mb-2">Welcome to your first workout!</p>
            <ul className="space-y-1 text-subhead text-on-action dark:text-action">
              <li>• <strong>Log each set</strong> - Enter weight and reps after completing a set</li>
              <li>• <strong>Rate difficulty</strong> - tell us how many more reps you could have done</li>
              <li>• <strong>Use rest timer</strong> - Optimal rest helps maximize your gains</li>
              <li>• <strong>Track form</strong> - Rate your form to ensure quality reps</li>
            </ul>
            <p className="text-caption text-action dark:text-action mt-2">
              We&apos;ll learn your patterns and personalize recommendations as you train!
            </p>
          </div>
        </InlineHint>
      )}

      {/* Empty workout: the exercise-list slot shows how to start (Add exercise,
          Quick Add ranked by readiness) and this week's volume + recovery per
          muscle. Unmounts as soon as the first block lands. */}
      {workoutBodyView === 'empty' && (
        <EmptyWorkoutStart
          onAddExercise={handleOpenAddExercise}
          onCopyLastWorkout={handleCopyLastWorkout}
          isCopyingLastWorkout={isCopyingLastWorkout}
          onBuildPlan={() => setEmptySetupMode('plan')}
          disabled={isAddingExercise || isCopyingLastWorkout}
          readiness={
            <EmptyWorkoutReadiness
              quickAddExercises={quickAddExercises}
              onAddExercise={handleAddExercise}
              disabled={isAddingExercise || isCopyingLastWorkout}
              onOpenDetail={() => setShowMuscleReadinessSheet(true)}
            />
          }
        />
      )}

      {/* All exercises list — tight 7px inter-row gap (adjacent superset
          members collapse this gap to render as one continuous cluster). */}
      <div className="space-y-[7px]" ref={exerciseListRef}>
        {blocks.map((block, index) => {
          // Upcoming (not-yet-started, non-active) blocks render in the
          // compact "Up next" list below instead of as full cards.
          if (!isBlockInMainList(index)) return null;

          const blockSets = getSetsForBlock(block.id);
          const isComplete = blockSets.length >= block.targetSets;
          const isCurrent = index === currentBlockIndex;
          const isRowCollapsed = allCollapsed || collapsedBlocks.has(block.id);
          const isBeingDragged = draggedBlockId === block.id;

          // "3/8"-style position badge: position among non-skipped exercises /
          // their total, so it stays correct after reordering AND after
          // skipping an exercise. Falls back to the raw index for a skipped
          // block that still renders in the main list (it has logged sets).
          const activePos = activeBlocks.findIndex((b) => b.id === block.id);
          const positionLabel = activePos >= 0
            ? `${activePos + 1}/${activeBlocks.length}`
            : `${index + 1}/${blocks.length}`;

          // Superset cluster chrome (indigo, distinct from green "done"/blue
          // "current"). Adjacent same-group members render as one continuous
          // bordered cluster; a drag-split pair degrades to a per-row border.
          const cluster = getClusterInfo(index);
          const clusterClasses = cluster.clustered
            ? [
                'bg-action/[0.06] border-l border-r border-action/40 px-2.5',
                cluster.isFirst ? 'border-t rounded-t-xl pt-1' : 'border-t border-action/20 !mt-0',
                cluster.isLast ? 'border-b rounded-b-xl pb-2' : '',
              ].join(' ')
            : cluster.inGroup
              ? 'border-l-2 border-action/40 rounded-l pl-2' // degraded (drag-split) fallback
              : '';

          // Calculate if this item should be visually shifted during drag
          const translateY = getDragTranslateY(index, isBeingDragged);

          return (
            <div
              key={block.id}
              id={`exercise-${index}`}
              data-block-index={index}
              data-superset-group={block.supersetGroupId ?? undefined}
              data-superset-clustered={cluster.clustered ? 'true' : undefined}
              style={{ transform: translateY ? `translateY(${translateY}px)` : undefined }}
              className={`transition-transform duration-200 ease-out ${
                isCurrent ? '' : 'opacity-80'
              } ${clusterClasses} ${
                isBeingDragged ? 'opacity-0 pointer-events-none' : ''
              }`}
              onClick={(e) => {
                // Only activate if not already current and click wasn't on an interactive element
                if (!isCurrent && !isDraggingBlock) {
                  const target = e.target as HTMLElement;
                  const isInteractive = target.closest('button, input, select, textarea, a, [data-drag-handle]');
                  if (!isInteractive) {
                    setCurrentBlockIndex(index);
                    setCurrentSetNumber(blockSets.length + 1);
                  }
                }
              }}
            >
              {/* Superset cluster eyebrow — only on the first member of an
                  adjacent cluster; names the group and its round rest. */}
              {cluster.isFirst && (
                <div
                  data-testid="superset-eyebrow"
                  className="flex items-center justify-between px-1 pt-1.5 pb-2 text-caption font-semibold text-action"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 010 5.656l-3 3a4 4 0 01-5.656-5.656l1.5-1.5m8.656-4.328a4 4 0 015.656 5.656l-1.5 1.5" />
                    </svg>
                    Superset
                  </span>
                  {cluster.restSeconds > 0 && (
                    <span className="font-medium normal-case text-[#8f7ff0]">{cluster.restSeconds}s rest</span>
                  )}
                </div>
              )}
              {/* Collapsed state — a single compact list row (grip · slot ·
                  position · name · sets/muscle meta · ⋮ · expand chevron),
                  visually in line with the "Up next" rows; the current
                  exercise keeps a primary accent ring. The expanded card
                  below stays MOUNTED (CSS-hidden) so in-progress set inputs
                  survive collapse/expand. */}
              {isRowCollapsed && (
                <div
                  className={`flex items-center gap-2 rounded-lg px-2 py-0.5 transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-fill/60 ring-1 ring-action/50'
                      : isComplete
                        ? 'bg-status-ok/5 hover:bg-fill/50'
                        : 'bg-fill/40 hover:bg-fill/60'
                  }`}
                  onClick={(e) => {
                    // Tap anywhere non-interactive: activate + expand (same as
                    // the old collapsed preview's "Tap to start").
                    if (isDraggingBlock) return;
                    const target = e.target as HTMLElement;
                    if (target.closest('button, input, select, textarea, a, [data-drag-handle]')) return;
                    e.stopPropagation();
                    setCurrentBlockIndex(index);
                    setCurrentSetNumber(blockSets.length + 1);
                    revealBlock(block.id);
                  }}
                >
                  {/* Drag grip — long press to reorder; ≥44×44 hit area */}
                  <div
                    data-drag-handle
                    aria-label="Hold to reorder exercise"
                    className="-my-1.5 -ml-2 flex min-h-[44px] min-w-[40px] flex-shrink-0 cursor-grab touch-none items-center justify-center text-ink-3 active:cursor-grabbing"
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressStart(index, e.touches[0].clientY);
                    }}
                    onTouchEnd={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressEnd();
                      handleBlockDragEnd();
                    }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressStart(index, e.clientY);
                    }}
                    onMouseUp={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressEnd();
                      handleBlockDragEnd();
                    }}
                    onMouseLeave={handleBlockLongPressEnd}
                  >
                    <IconGripVertical size={16} stroke={2} />
                  </div>
                  {/* Superset slot letter (A/B) — the hidden card suppresses
                      its own copy while collapsed, so this is the block's only
                      superset-slot node. */}
                  {cluster.slot && (
                    <div
                      data-testid="superset-slot"
                      className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-action-tint text-caption font-bold text-action"
                      aria-label={`Superset position ${cluster.slot}`}
                    >
                      {cluster.slot}
                    </div>
                  )}
                  {/* Position badge */}
                  <span
                    data-testid="position-badge"
                    className={`flex-shrink-0 rounded-md px-1.5 py-1 text-caption font-bold leading-none transition-colors ${
                      isComplete
                        ? 'bg-status-ok/20 text-status-ok'
                        : isCurrent
                          ? 'bg-action text-on-action'
                          : 'bg-fill text-ink-2'
                    }`}
                  >
                    {positionLabel}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-subhead font-medium ${
                      isCurrent ? 'text-ink' : 'text-ink-2'
                    }`}
                  >
                    {block.exercise.name}
                  </span>
                  <span className="flex-shrink-0 text-caption text-ink-3">
                    {blockSets.length}/{block.targetSets} · {formatMuscleName(block.exercise.primaryMuscle)}
                  </span>
                  {/* Row overflow menu — same items as the expanded card's ⋮
                      (which is suppressed while collapsed, keeping one
                      row-menu-trigger per block) */}
                  <div className="-my-1.5" onClick={(e) => e.stopPropagation()}>
                    <RowOverflowMenu
                      testId="row-menu-trigger"
                      dataBlockId={block.id}
                      ariaLabel={`Actions for ${block.exercise.name}`}
                      items={buildRowMenuItems(index)}
                    />
                  </div>
                  {/* Expand chevron */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      revealBlock(block.id);
                    }}
                    className="-my-1.5 -ml-1 -mr-2 flex min-h-[44px] min-w-[40px] flex-shrink-0 items-center justify-center text-ink-2 hover:text-ink transition-colors"
                    aria-label="Expand exercise"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                </div>
              )}

              {/* Exercise card content — ALWAYS mounted (CSS-hidden while
                  collapsed) so the card's in-progress set inputs survive
                  collapse/expand and drag mode. */}
              {(() => {
                // Calculate AI recommended weight first so it can be used for warmup
                const exerciseNote = coachMessage?.exerciseNotes.find(
                  n => n.name === block.exercise.name
                );
                // recommendedWeight is in display units (kg or lb), convert to kg for calculations
                const aiRecommendedWeight = exerciseNote?.weightRec?.recommendedWeight || 0;
                const aiRecommendedWeightKg = aiRecommendedWeight > 0
                  ? inputWeightToKg(aiRecommendedWeight, preferences.units)
                  : 0;

                // Cold start (no logged history): hand the card the estimate +
                // its provenance so the banner shows the transfer-aware number
                // and names the rung that produced it (weightEstimationEngine
                // ladder), instead of a stale stored target and generic copy.
                const blockHistory = exerciseHistories[block.exerciseId];
                const gymId = resolveEffectiveLocation(blockLocations[block.id], sessionLocationId);
                const machineAtGym = !!gymId && (
                  blockHistory?.progressionScope ??
                  historyScopeSourceRef.current?.scopeByExercise.get(block.exerciseId) ??
                  midSessionHistoryRef.current.get(block.exerciseId)?.scope ??
                  deriveProgressionScope({
                    name: block.exercise.name,
                    equipmentRequired: block.exercise.equipmentRequired,
                    isBodyweight: block.exercise.isBodyweight,
                  })
                ) === 'local';
                const weightRec = exerciseNote?.weightRec;
                const coldStartSuggestion =
                  !machineAtGym &&
                  (blockHistory?.totalSessions ?? 0) === 0 &&
                  weightRec &&
                  weightRec.confidence !== 'find_working_weight' &&
                  weightRec.recommendedWeight > 0
                    ? {
                        weightKg: inputWeightToKg(weightRec.recommendedWeight, preferences.units),
                        reason: weightRec.transferFrom
                          ? `starting point estimated from your ${weightRec.transferFrom} strength`
                          : 'starting point estimated from your training profile',
                        explanation: weightRec.rationale,
                        transferFrom: weightRec.transferFrom || undefined,
                        estimateSource: weightRec.estimateSource,
                        startsLight: weightRec.startsLight === true,
                      }
                    : undefined;

                const effectiveWorkingWeight = machineAtGym
                  ? blockHistory?.lastWorkoutSets[0]?.weightKg ?? 0
                  : block.targetWeightKg > 0
                  ? block.targetWeightKg
                  : (coldStartSuggestion?.weightKg ?? aiRecommendedWeightKg);
                
                return (
                  // Exercise group container — the card's own title row now
                  // carries the grip/position/menu/chevron chrome, so it sits
                  // flush at the top of the block (no standalone header row or
                  // mt gap above it). `hidden` (not unmount) while collapsed.
                  <div className={`${isRowCollapsed ? 'hidden' : ''} mb-6 transition-all`}>
                    {/* Injury risk warning (formerly in the standalone header row) */}
                    {(() => {
                      const injuryRisk = getExerciseInjuryRisk(block.exercise, temporaryInjuries);
                      return injuryRisk.isRisky && isCurrent ? (
                        <div className={`mb-2 text-caption ${
                          injuryRisk.severity === 3 ? 'text-status-bad' : 'text-status-warn'
                        }`}>
                          {injuryRisk.reasons[0]}
                          <button
                            className="ml-2 underline font-medium"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTemporarySwap(false);
                              setSwapTargetBlockId(block.id);
                              setSwapSearchQuery('');
                              if (availableExercises.length === 0) {
                                fetchExercises();
                              }
                              setShowPageLevelSwapModal(true);
                            }}
                          >
                            Swap exercise?
                          </button>
                        </div>
                      ) : null;
                    })()}
                    <div className="space-y-3">
                    <ExerciseCard
                    exercise={block.exercise}
                    block={machineAtGym ? { ...block, targetWeightKg: effectiveWorkingWeight } : block}
                    enhancedAthleteMode={enhancedAthleteModeActive}
                    isDeloadSession={session?.isDeload ?? false}
                    sets={blockSets}
                    onSetComplete={handleSetComplete}
                    onWarmupComplete={(restSeconds) => {
                      // Warmup motion must not fuse into the next working
                      // set's capture: discard anything captured and re-arm.
                      discardMotionCapture();
                      // The first warmup starts the workout clock.
                      markWarmupClockStart(sessionId);
                      setRestTimerDuration(restSeconds);
                      setRestAdjustmentNote(null); // warmup rest is never effort-modulated
                      setShowRestTimer(true);
                      restTimer.start(restSeconds);
                    }}
                    onSetEdit={handleSetEdit}
                    onSetDelete={handleDeleteSet}
                    onSetFeedbackUpdate={handleSetFeedbackUpdate}
                    onSetJointPain={handleSetJointPain}
                    sorenessPrompt={sorenessPromptForBlock(block)}
                    onSorenessAnswer={handleSorenessAnswer}
                    muscleReadiness={muscleReadinessForBlock(block)}
                    stabilizerWarning={stabilizerWarningsByBlockId.get(block.id) ?? null}
                    onStabilizerWarningDismiss={(muscle) =>
                      handleStabilizerWarningDismiss(block.id, muscle)
                    }
                    painNotice={painNoticeForExercise(block.exerciseId)}
                    onPainNoticeDismiss={() => {
                      setPainNoticeDismissed(block.exerciseId, new Date());
                      setPainNoticeDismissTick((tick) => tick + 1);
                    }}
                    onTargetSetsChange={(newSets) => handleTargetSetsChange(block.id, newSets)}
                    onExerciseSwap={(newEx) => {
                      handleExerciseSwap(block.id, newEx);
                      setShowSwapForInjury(null); // Clear after swap
                    }}
                    onCreateCustomSwap={(initialName) => {
                              setTemporarySwap(false);
                              setCustomSwapBlockId(block.id);
                      setCustomSwapInitialName(initialName ?? '');
                      setShowCustomExercise(true);
                    }}
                    onExerciseDelete={() => handleExerciseDelete(block.id)}
                    onBlockNoteUpdate={(note) => handleBlockNoteUpdate(block.id, note)}
                    availableExercises={blocks.map(b => b.exercise).concat(
                      availableExercises.map(ex => ({
                        id: ex.id,
                        name: ex.name,
                        primaryMuscle: ex.primary_muscle,
                        // Real metadata so the "Similar" tab can actually
                        // differentiate candidates (blank placeholders here made
                        // every result score the same).
                        secondaryMuscles: ex.secondary_muscles || [],
                        mechanic: ex.mechanic,
                        defaultRepRange: ex.default_rep_range || [8, 12] as [number, number],
                        defaultRir: ex.default_rir ?? 2,
                        minWeightIncrementKg: 2.5,
                        formCues: [],
                        commonMistakes: [],
                        setupNote: '',
                        movementPattern: ex.movement_pattern || '',
                        equipmentRequired: ex.equipment_required || [],
                        isBodyweight: ex.is_bodyweight ?? undefined,
                      }))
                    )}
                    unavailableEquipmentIds={locationUnavailableEquipmentIds}
                    isActive={isCurrent}
                    listIndex={index}
                    isCollapsed={isRowCollapsed}
                    onDragHandleStart={handleGripDragStart}
                    onDragHandleEnd={handleGripDragEnd}
                    onDragHandleCancel={handleGripDragCancel}
                    getMenuItems={getRowMenuItems}
                    onToggleCollapse={toggleBlockCollapse}
                    onActiveSuggestionChange={isCurrent ? setActiveSuggestionLabel : undefined}
                    unit={preferences.units}
                    recommendedWeight={machineAtGym ? effectiveWorkingWeight : aiRecommendedWeightKg}
                    coldStartSuggestion={coldStartSuggestion}
                    userBodyweightKg={currentBodyweightKg}
                    onBodyweightLogged={handleBodyweightLogged}
                    exerciseHistory={exerciseHistories[block.exerciseId]}
                    lastWorkoutSleep={sleepByExerciseId[block.exerciseId] ?? null}
                    sleepLoggingActive={sleepLoggingActive}
                    previousSets={exerciseHistories[block.exerciseId]?.lastWorkoutSets ?? []}
                    onExerciseNameClick={() => {
                      setDetailsInitialTab(undefined);
                      setSelectedExerciseForDetails(block.exercise);
                    }}
                    firstSetGuideTourId={
                      isCurrent &&
                      firstSetGuideUserId &&
                      !completedSets.some((s) => s.setType === 'normal')
                        ? `first-set-guide:${firstSetGuideUserId}`
                        : null
                    }
                    onHowToClick={() => {
                      setDetailsInitialTab('about');
                      setSelectedExerciseForDetails(block.exercise);
                    }}
                    adjustedRir={
                      (() => {
                        const adjusted = calibrationEngineRef.current.getAdjustedRIR(block.exercise.name, block.targetRir);
                        return adjusted.hasAdjustment ? adjusted : undefined;
                      })()
                    }
                    readinessModulation={readinessModulation}
                    performanceSnapshots={performanceSnapshots[block.exerciseId]}
                    progressionHealthSessions={progressionHealthSessions[block.exerciseId]}
                    equipmentBoundaries={equipmentBoundaries[block.exerciseId]}
                    locationOverrideName={
                      hasLocationOverride(blockLocations[block.id], sessionLocationId)
                        ? locationNameById(blockLocations[block.id] ?? null)
                        : null
                    }
                    currentLocationId={gymId}
                    machineLocationName={machineAtGym ? locationNameById(gymId) : null}
                    userGoal={userGoal}
                    onRepRangeChange={(range) => handleRepRangeChange(block.id, range)}
                    isAmrapSuggested={
                      // Show AMRAP when either the suggestion is active OR user already accepted it
                      (amrapSuggestion?.blockId === block.id && amrapSuggestion?.setNumber === (completedSets.filter(s => s.exerciseBlockId === block.id && s.setType === 'normal').length + 1)) ||
                      amrapAcceptedBlockId === block.id
                    }
                    amrapPrompt={amrapSuggestion?.blockId === block.id}
                    onAmrapAccept={handleAmrapAccept}
                    onAmrapDismiss={handleAmrapDismiss}
                    warmupDecision={
                      // Per-dimension warmup readiness (services/warmupEngine).
                      // Replaces the old isMuscleWarmedUp gate that silently
                      // returned undefined — the engine ALWAYS returns a
                      // decision (protocol / targeted ramp / explicit "no
                      // warmup needed" with its reason), computed from THIS
                      // session's completed sets only, with time decay.
                      isCurrent
                        ? evaluateWarmupReadiness({
                            exercise: block.exercise,
                            workingWeightKg: effectiveWorkingWeight,
                            targetReps: block.targetRepRange?.[0] ?? 8,
                            targetRir: block.targetRir ?? 2,
                            completedSets,
                            blocks: blocks.map((b) => ({ id: b.id, exercise: b.exercise })),
                            now: new Date(),
                            isFirstExercise: index === 0,
                          })
                        : undefined
                    }
                    workingWeight={effectiveWorkingWeight}
                    showSwapOnMount={showSwapForInjury === block.id}
                    currentInjuries={temporaryInjuries}
                    frequentExerciseIds={frequentExerciseIds}
                    // Dropset props
                    pendingDropset={pendingDropset?.blockId === block.id ? pendingDropset : null}
                    onDropsetCancel={() => setPendingDropset(null)}
                    onDropsetStart={() => {
                      // Stop timer and mark as complete when manual dropset starts
                      restTimer.markComplete();
                      setShowRestTimer(false);
                    }}
                    onPlateCalculatorOpen={(initialWeightKg) => {
                      setPlateCalculatorWeight(initialWeightKg);
                      setPlateCalculatorBlockId(block.id);
                      setShowPlateCalculator(true);
                    }}
                    setSyncStatus={setSync}
                    // Motion capture (experimental): explicit Start/Stop on
                    // the active set, sensor rep prefill, and the evidence
                    // behind the card's one-line recommendation.
                    motionCaptureSlot={
                      motionCaptureEnabled && isCurrent ? (
                        <MotionCaptureControl
                          status={motionCapture.status}
                          liveReps={motionCapture.liveReps}
                          onEnable={() => void motionCapture.enableFromGesture()}
                          onStart={motionCapture.start}
                          onStop={() => {
                            const capture = motionCapture.stop();
                            // Via the ref: the memoized card may hold an
                            // older render's slot element.
                            if (capture) motionStoppedRef.current(capture);
                          }}
                        />
                      ) : undefined
                    }
                    motionCaptureSlotKey={
                      motionCaptureEnabled && isCurrent
                        ? `${motionCapture.status}:${motionCapture.liveReps}`
                        : undefined
                    }
                    motionRepPrefill={
                      motionRepPrefill?.blockId === block.id ? motionRepPrefill : null
                    }
                    motionSets={motionCaptureEnabled ? motionCardProps.sets[block.id] : undefined}
                    motionLatest={motionCaptureEnabled ? motionCardProps.latest[block.id] ?? null : null}
                    renderMotionSheet={motionCaptureEnabled ? renderMotionSheet : undefined}
                    completedSetExtra={renderSetHeartRate}
                  />

                  {/* Rest timer renders as a fixed bottom bar at page level (P0-5) */}

                  {/* The AMRAP ask is a quiet one-line note under the active
                      set's logger now (ExerciseCard amrapPrompt), not a card. */}

                  {/* AMRAP calibration result — quiet note, not a modal.
                      Beginner mode skips it: it reads in effort-rating jargon
                      and changes nothing they do next (the result is still
                      recorded and in the session summary). */}
                  {calibrationResult && calibrationBlockId === block.id && !beginnerMode && (
                    <CalibrationResultNote
                      result={calibrationResult}
                      enhancedAthleteMode={enhancedAthleteModeActive}
                      onDismiss={() => setCalibrationResult(null)}
                    />
                  )}

                    {/* Exercise complete actions - only show for current exercise */}
                    {isCurrent && isComplete && (
                      <div className="flex justify-center gap-3 py-4">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={block.targetSets >= 10}
                          onClick={() => handleTargetSetsChange(block.id, block.targetSets + 1)}
                        >
                          + Add Extra Set
                        </Button>
                        {/* Same wrap-around search as handleNextExercise: after a
                            backtrack the pending blocks sit BEFORE this one, so an
                            index-forward check would hide the button with work left. */}
                        {findNextExerciseIndex() !== -1 && (
                          <Button variant="secondary" onClick={handleNextExercise}>
                            Next Exercise →
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                );
              })()}

            </div>
          );
        })}

        {/* Up next - compact rows for exercises not started yet */}
        {upNextEntries.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-caption font-medium text-ink-3">
              Up next
            </p>
            {upNextEntries.map(({ block, index }) => {
              const isSkipped = skippedBlockIds.has(block.id);
              const isBeingDragged = draggedBlockId === block.id;
              const translateY = getDragTranslateY(index, isBeingDragged);
              const muscleLabel = formatMuscleName(block.exercise.primaryMuscle);

              if (isSkipped) {
                return (
                  <SwipeableRow key={block.id} onDelete={() => handleExerciseDelete(block.id)}>
                  <div className="flex items-center gap-3 bg-fill/30 rounded-lg px-3 py-2.5 opacity-60">
                    <span className="text-subhead text-ink-2 line-through truncate flex-1">
                      {block.exercise.name}
                    </span>
                    <span className="text-caption text-ink-3 flex-shrink-0">Skipped today</span>
                    <button
                      onClick={() => handleUnskipBlock(block.id)}
                      className="text-caption font-medium text-action transition-colors flex-shrink-0"
                    >
                      Undo
                    </button>
                    <button
                      onClick={() => setDeleteConfirmBlock({ id: block.id, name: block.exercise.name })}
                      className="text-caption font-medium text-ink-3 hover:text-status-bad transition-colors flex-shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                  </SwipeableRow>
                );
              }

              // Swipe left to reveal delete. The reorder transform and
              // data-block-index live on the outer wrapper so drag-to-reorder
              // still measures and moves the whole row.
              return (
                <div
                  key={block.id}
                  data-block-index={index}
                  style={{ transform: translateY ? `translateY(${translateY}px)` : undefined }}
                  className={`transition-transform duration-200 ease-out ${
                    isBeingDragged ? 'opacity-0 pointer-events-none' : ''
                  }`}
                >
                <SwipeableRow onDelete={() => handleExerciseDelete(block.id)}>
                <div
                  className="flex items-center gap-3 bg-fill/50 rounded-lg px-3 py-2.5 cursor-pointer hover:bg-fill"
                  onClick={(e) => {
                    if (isDraggingBlock) return;
                    const target = e.target as HTMLElement;
                    if (target.closest('button, [data-drag-handle]')) return;
                    setCurrentBlockIndex(index);
                    setCurrentSetNumber(getSetsForBlock(block.id).length + 1);
                  }}
                >
                  <span className="text-subhead text-ink truncate flex-1">
                    {block.exercise.name}
                  </span>
                  <span className="text-caption text-ink-3 flex-shrink-0">
                    {block.targetSets} sets · {muscleLabel}
                  </span>
                  <button
                    onClick={() => handleSkipBlock(block.id)}
                    className="text-caption text-ink-3 hover:text-status-warn transition-colors flex-shrink-0"
                    title="Skip this exercise today"
                  >
                    Skip today
                  </button>
                  <button
                    onClick={() => setDeleteConfirmBlock({ id: block.id, name: block.exercise.name })}
                    className="text-ink-3 hover:text-status-bad transition-colors p-1 -m-1 flex-shrink-0"
                    title="Remove from this workout"
                    aria-label={`Remove ${block.exercise.name} from this workout`}
                  >
                    <IconX size={16} stroke={2} />
                  </button>
                  {/* Drag handle - hold to reorder (wired to the existing block drag state) */}
                  <div
                    data-drag-handle
                    role="button"
                    aria-label={`Hold to reorder ${block.exercise.name}`}
                    className="text-ink-3 cursor-grab active:cursor-grabbing p-1.5 -m-1 touch-none flex-shrink-0"
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressStart(index, e.touches[0].clientY);
                    }}
                    onTouchEnd={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressEnd();
                      handleBlockDragEnd();
                    }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressStart(index, e.clientY);
                    }}
                    onMouseUp={(e) => {
                      e.stopPropagation();
                      handleBlockLongPressEnd();
                      handleBlockDragEnd();
                    }}
                    onMouseLeave={handleBlockLongPressEnd}
                  >
                    <IconGripVertical size={16} stroke={2} />
                  </div>
                </div>
                </SwipeableRow>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating drag preview — resolved by block id, not by index, so it
          always shows the exercise under the finger even if the underlying
          list reorders while it's on screen. */}
      {isDraggingBlock && draggedBlock && dragPosition && (
        <div
          className="fixed pointer-events-none z-50 transition-transform duration-75"
          style={{
            left: dragPosition.x,
            top: dragPosition.y,
            width: draggedBlockRect?.width ?? 'auto',
          }}
        >
          <div className="bg-card rounded-card p-3 shadow-2xl shadow-black/50 ring-2 ring-action scale-[1.02]">
            <div className="flex items-center gap-3">
              {/* Drag handle */}
              <div className="flex flex-col gap-0.5 text-ink-2 p-1">
                <div className="w-4 h-0.5 bg-current rounded" />
                <div className="w-4 h-0.5 bg-current rounded" />
                <div className="w-4 h-0.5 bg-current rounded" />
              </div>
              {/* Position badge — same "3/8" format as the list rows */}
              <div className="rounded-md px-1.5 py-1 text-caption font-bold leading-none bg-action text-on-action flex-shrink-0">
                {(() => {
                  const pos = activeBlocks.findIndex((b) => b.id === draggedBlock.id);
                  const fallback = blocks.findIndex((b) => b.id === draggedBlock.id);
                  return pos >= 0
                    ? `${pos + 1}/${activeBlocks.length}`
                    : `${fallback + 1}/${blocks.length}`;
                })()}
              </div>
              {/* Exercise name */}
              <div className="flex-1">
                <p className="font-medium text-ink">
                  {draggedBlock.exercise?.name}
                </p>
                <p className="text-caption text-ink-3">
                  {getSetsForBlock(draggedBlock.id).length}/{draggedBlock.targetSets} sets
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Finish workout button at bottom — not on an empty workout, where the
          empty-state card already leads with Add exercise and Finish lives in
          the header. */}
      {blocks.length > 0 && (
      <Card className="text-center py-6 mt-8">
        <p className={durationEstimate.remainingSets > 0 ? 'text-ink-2' : 'text-ink-2 mb-4'}>
          {blocks.length === 0
            ? 'No exercises yet'
            : overallProgress >= 100
              ? 'All exercises complete'
              : `${Math.round(overallProgress)}% complete`}
        </p>
        {/* The plain-language version of the header pill: what's left, and what
            the whole session comes to. Hidden once there's nothing left to do. */}
        {durationEstimate.remainingSets > 0 && (
          <p className="text-caption text-ink-3 mt-1 mb-4" data-testid="workout-duration-summary">
            About {formatDurationEstimate(durationEstimate.remainingSeconds)} left ·{' '}
            {durationTotalLabel} total for {durationEstimate.totalSets} sets
          </p>
        )}
        <div className="flex justify-center gap-3">
          <Button variant="ghost" onClick={handleOpenAddExercise}>
            + Add Exercise
          </Button>
          <Button onClick={handleWorkoutComplete}>
            Finish workout
          </Button>
        </div>
      </Card>
      )}

      {/* Bottom chrome stack: a single fixed, safe-area-aware column that owns
          the bottom band so its layers stack instead of colliding. The
          transient Performance-Drop toast sits ABOVE the persistent rest timer
          (P0-5) — previously each was its own independent fixed layer at the
          same bottom offset and they overlapped. The in-flow action bar above
          gets matching bottom padding (see restBarVisible / bottomPad)
          so nothing here covers it. pointer-events pass through the empty gaps
          so taps land on the exercise list, not an invisible full-width layer.
          Hidden while the on-screen keyboard is up: iOS detaches fixed-bottom
          layers from the screen edge then, leaving the timer floating mid-page
          (see useKeyboardOpen). */}
      {/* Always mounted (hidden, not unmounted, under the keyboard): the
          active set's pinned "Log set" bar portals into the slot at its
          bottom, and a portal target must outlive what renders into it. */}
      <div
          ref={bottomChromeRef}
          className={`fixed inset-x-3 bottom-3 z-40 max-w-2xl mx-auto flex flex-col items-stretch gap-2 pointer-events-none [&>*]:pointer-events-auto pb-[env(safe-area-inset-bottom)] ${
            keyboardOpen ? 'hidden' : ''
          }`}
        >
          {/* The workout's one toast rides this stack too (above the rest
              timer and the pinned Log set) instead of floating over them. */}
          {!keyboardOpen && (
            <ToastContainer toasts={toasts} onDismiss={dismissToast} anchor="inline" />
          )}
          {sanityToastVisible && sanityCheckResult && (
            <SanityCheckToast
              layout="inline"
              check={sanityCheckResult}
              onDismiss={() => setSanityCheckResult(null)}
            />
          )}
          {restBarVisible && (
            <RestTimer
              seconds={restTimer.seconds}
              initialSeconds={restTimer.initialSeconds}
              isRunning={restTimer.isRunning}
              isFinished={restTimer.isFinished}
              onAddTime={restTimer.addTime}
              onSkip={() => {
                restTimer.skip();
                setShowRestTimer(false);
                // Release the custom duration + note with the timer they
                // described (same reason as the onComplete release).
                setRestTimerDuration(null);
                setRestAdjustmentNote(null);
              }}
              nextLabel={
                activeSuggestionLabel
                  ? `next · ${activeSuggestionLabel}`
                  : // A block with no pending sets (e.g. the final set was just
                    // removed) has no "next" — don't advertise a set that no
                    // longer exists.
                    currentBlock && !isBlockComplete(currentBlock)
                    ? `next · ${formatWeight(currentBlock.targetWeightKg, preferences.units)} × ${currentBlock.targetRepRange[0]}–${currentBlock.targetRepRange[1]}`
                    : undefined
              }
              adjustmentNote={restAdjustmentNote}
              showIntro={restIntro === 'showing'}
              heartRate={<LiveHeartRate sessionId={sessionId} />}
              onBarTap={() => {
                document
                  .getElementById(`exercise-${currentBlockIndex}`)
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
            />
          )}
          {/* Pinned "Log set" (SetLoggerRow) — empty, and so collapsed, while
              the card's own button is on screen. */}
          <div id={STICKY_LOG_SLOT_ID} className="empty:hidden" />
        </div>

      {/* Add Exercise Modal */}
      {showAddExercise && (
        <AddExercisePicker
          variant="workout"
          availableExercises={availableExercises}
          exerciseSearch={exerciseSearch}
          onExerciseSearchChange={setExerciseSearch}
          selectedMuscleFilter={selectedMuscleFilter}
          onSelectedMuscleFilterChange={setSelectedMuscleFilter}
          selectedEquipmentGroups={selectedEquipmentGroups}
          onToggleEquipmentGroup={toggleEquipmentGroup}
          showMuscleDropdown={showMuscleDropdown}
          onShowMuscleDropdownChange={setShowMuscleDropdown}
          showSortDropdown={showSortDropdown}
          onShowSortDropdownChange={setShowSortDropdown}
          showLocationDropdown={showLocationDropdown}
          onShowLocationDropdownChange={setShowLocationDropdown}
          exerciseSortOption={exerciseSortOption}
          onExerciseSortOptionChange={setExerciseSortOption}
          showAllExercises={showAllExercises}
          onToggleShowAllExercises={() => setShowAllExercises((v) => !v)}
          gymLocations={gymLocations}
          selectedLocationFilter={selectedLocationFilter}
          onSelectedLocationFilterChange={setSelectedLocationFilter}
          unavailableEquipmentIds={locationUnavailableEquipmentIds}
          unavailableExerciseIds={unavailableExerciseIds}
          stapleExerciseIds={stapleExerciseIds}
          frequentExerciseIds={frequentExerciseIds}
          lastDoneExercises={lastDoneExercises}
          favoriteExerciseIds={favoriteExerciseIds}
          onToggleFavorite={toggleFavorite}
          planMuscles={blocks.map((b) => b.exercise.primaryMuscle)}
          selectedExercisesToAdd={selectedExercisesToAdd}
          onToggleExerciseSelection={toggleExerciseSelection}
          isAddingExercise={isAddingExercise}
          sessionDuration={pickerSessionDuration}
          onClose={handleCloseAddExerciseModal}
          onAddSelected={handleAddSelectedExercises}
          onCreateCustom={() => { setCustomSwapBlockId(null); setShowCustomExercise(true); }}
          error={error}
        />
      )}

      {/* Custom Exercise Creation Modal with AI */}
      {showCustomExercise && session && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
          {/* Backdrop */}
          <div 
            className="absolute inset-0 bg-black/60"
            onClick={() => { setShowCustomExercise(false); setCustomSwapBlockId(null); }}
          />
          
          {/* Modal */}
          <div className="relative w-full max-w-lg max-h-[90vh] bg-card rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col shadow-card">
            {/* Header */}
            <div className="p-4 border-b border-sep flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { setShowCustomExercise(false); setCustomSwapBlockId(null); }}
                  className="p-1 text-ink-2 hover:text-ink"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
                <h2 className="text-headline font-semibold text-ink">Create custom exercise</h2>
              </div>
            </div>

            {/* AI-Powered Exercise Creation Component */}
            <div className="flex-1 overflow-y-auto p-4">
              <CreateCustomExercise
                userId={session.userId}
                onSuccess={handleCustomExerciseSuccess}
                onCancel={() => { setShowCustomExercise(false); setCustomSwapBlockId(null); }}
                initialName={customSwapBlockId ? customSwapInitialName : exerciseSearch}
              />
            </div>
          </div>
        </div>
      )}

      {/* Optional readiness logger (no longer gates the workout). The panel
          scrolls internally (sticky header/footer) so the scrim stays exposed
          and tappable; scrim tap / X / Escape all cancel without submitting.
          Portaled to <body> (like components/ui/Modal) so the scrim covers
          the dashboard header instead of painting beneath it. */}
      {showReadinessModal && typeof window !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setShowReadinessModal(false)}
        >
          <div className="max-w-lg w-full max-h-full min-h-0 flex flex-col" onClick={(e) => e.stopPropagation()}>
            <ReadinessCheckIn
              onSubmit={async (data, sorenessRatings) => {
                await handleCheckInComplete(data, { startSession: false });
                if (sorenessRatings) {
                  await saveSorenessFeedback(sorenessRatings);
                  // A muscle answered at check-in is never re-asked by the
                  // inline exercise-card chips this session.
                  for (const [muscle, rating] of Object.entries(sorenessRatings)) {
                    if (rating !== undefined) {
                      recordSorenessAsked(muscle, rating as SorenessRating);
                    }
                  }
                }
                setShowReadinessModal(false);
              }}
              onSkip={() => setShowReadinessModal(false)}
              onClose={() => setShowReadinessModal(false)}
              unit={preferences.units}
              todayNutrition={todayNutrition || undefined}
              userGoal={userGoal}
              sorenessMuscles={Object.keys(recentMuscleSessions) as StandardMuscleGroup[]}
              defaultInjuries={temporaryInjuries.length === 0 ? standingCheckInInjuries : undefined}
              initialValues={todayCheckInData || undefined}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Muscle Readiness sheet (volume + recovery). Lazy-mounted on first open;
          READ-ONLY over the live session — passed the page's own block/set state,
          never the store, so it can't mutate the session. */}
      {showMuscleReadinessSheet && (
        <MuscleReadinessSheet
          isOpen={showMuscleReadinessSheet}
          onClose={() => setShowMuscleReadinessSheet(false)}
          liveBlocks={activeBlocks}
          liveSets={completedSets}
          sorenessOverrides={stillSoreMuscles}
        />
      )}

      {/* Injury Report Modal */}
      {showInjuryModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div 
            className="absolute inset-0 bg-black/60"
            onClick={() => setShowInjuryModal(false)}
          />
          
          <div className="relative w-full max-w-md max-h-[85vh] bg-card rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col shadow-card">
            <div className="p-4 border-b border-sep flex items-center justify-between">
              <div className="flex items-center gap-2">
                <IconBandage className="h-5 w-5 text-ink-2" stroke={1.75} aria-hidden="true" />
                <h2 className="text-headline font-semibold text-ink">Report pain or injury</h2>
              </div>
              <button
                onClick={() => setShowInjuryModal(false)}
                className="p-2 text-ink-2 hover:text-ink"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <p className="text-subhead text-ink-2">
                Tell us about any pain or discomfort. We&apos;ll suggest exercise swaps to avoid aggravating it.
              </p>

              {/* Current injuries */}
              {temporaryInjuries.length > 0 && (
                <div className="space-y-2">
                  <p className="text-caption font-medium text-ink-2">Currently reported:</p>
                  <div className="flex flex-wrap gap-2">
                    {temporaryInjuries.map(injury => {
                      const areaLabels: Record<string, string> = {
                        lower_back: 'Lower back', upper_back: 'Upper back', neck: 'Neck',
                        shoulder_left: 'Left shoulder', shoulder_right: 'Right shoulder',
                        elbow_left: 'Left elbow', elbow_right: 'Right elbow',
                        wrist_left: 'Left wrist', wrist_right: 'Right wrist',
                        hip_left: 'Left hip', hip_right: 'Right hip',
                        knee_left: 'Left knee', knee_right: 'Right knee',
                        ankle_left: 'Left ankle', ankle_right: 'Right ankle',
                        chest: 'Chest', other: 'Other'
                      };
                      const severityLabels = ['Mild', 'Moderate', 'Significant'];
                      return (
                        <div 
                          key={injury.area}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-subhead ${
                            injury.severity === 3 
                              ? 'bg-status-bad/20 text-status-bad' 
                              : injury.severity === 2 
                                ? 'bg-status-warn/20 text-status-warn'
                                : 'bg-sep text-ink-2'
                          }`}
                        >
                          <span>{areaLabels[injury.area] || injury.area}</span>
                          <span className="text-caption opacity-70">({severityLabels[injury.severity - 1]})</span>
                          <button
                            onClick={() => setTemporaryInjuries(temporaryInjuries.filter(i => i.area !== injury.area))}
                            className="ml-1 p-0.5 hover:bg-sep rounded-full"
                          >
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Add new injury */}
              <div className="space-y-3 p-4 bg-fill/50 rounded-lg">
                <p className="text-caption font-medium text-ink-2">Add an issue:</p>
                
                <div>
                  <label className="block text-caption text-ink-2 mb-1">Area affected</label>
                  <select
                    value={selectedInjuryArea}
                    onChange={(e) => setSelectedInjuryArea(e.target.value)}
                    className="w-full px-3 py-2 bg-sep border border-sep rounded-lg text-ink text-subhead"
                  >
                    <option value="">Select area...</option>
                    <optgroup label="Back and core">
                      <option value="lower_back">Lower back</option>
                      <option value="upper_back">Upper back</option>
                      <option value="neck">Neck</option>
                      <option value="chest">Chest</option>
                    </optgroup>
                    <optgroup label="Upper Body">
                      <option value="shoulder_left">Left shoulder</option>
                      <option value="shoulder_right">Right shoulder</option>
                      <option value="elbow_left">Left elbow</option>
                      <option value="elbow_right">Right elbow</option>
                      <option value="wrist_left">Left wrist</option>
                      <option value="wrist_right">Right wrist</option>
                    </optgroup>
                    <optgroup label="Lower Body">
                      <option value="hip_left">Left hip</option>
                      <option value="hip_right">Right hip</option>
                      <option value="knee_left">Left knee</option>
                      <option value="knee_right">Right knee</option>
                      <option value="ankle_left">Left ankle</option>
                      <option value="ankle_right">Right ankle</option>
                    </optgroup>
                    <option value="other">Other</option>
                  </select>
                </div>

                <div>
                  <label className="block text-caption text-ink-2 mb-1">Severity</label>
                  <div className="flex gap-2">
                    {[1, 2, 3].map(level => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setSelectedInjurySeverity(level as 1 | 2 | 3)}
                        className={`flex-1 py-2 px-3 rounded-lg text-caption font-medium transition-colors ${
                          selectedInjurySeverity === level
                            ? level === 3 
                              ? 'bg-status-bad text-white'
                              : level === 2
                                ? 'bg-status-warn text-black'
                                : 'bg-action text-on-action'
                            : 'bg-sep text-ink-2 hover:bg-sep'
                        }`}
                      >
                        {level === 1 ? 'Mild' : level === 2 ? 'Moderate' : 'Significant'}
                      </button>
                    ))}
                  </div>
                </div>

                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={() => {
                    if (selectedInjuryArea && !temporaryInjuries.some(i => i.area === selectedInjuryArea)) {
                      setTemporaryInjuries([...temporaryInjuries, { area: selectedInjuryArea, severity: selectedInjurySeverity }]);
                      setSelectedInjuryArea('');
                      setSelectedInjurySeverity(1);
                    }
                  }}
                  disabled={!selectedInjuryArea || temporaryInjuries.some(i => i.area === selectedInjuryArea)}
                  className="w-full"
                >
                  + Add to List
                </Button>
              </div>

              {/* What will happen info */}
              {temporaryInjuries.length > 0 && (
                <div className="p-3 bg-action/10 border border-action/20 rounded-lg">
                  <p className="text-caption text-action font-medium mb-1">What happens now?</p>
                  <p className="text-caption text-ink-2">
                    We&apos;ll flag exercises that could aggravate these areas. You can easily swap them for safer alternatives.
                  </p>
                </div>
              )}
            </div>

            <div className="p-4 border-t border-sep space-y-2">
              {/* Show risky exercises count */}
              {temporaryInjuries.length > 0 && (
                <div className="text-center text-subhead text-ink-2 mb-2">
                  {blocks.filter(b => getExerciseInjuryRisk(b.exercise, temporaryInjuries).isRisky).length > 0 ? (
                    <span className="text-status-warn">
                      {blocks.filter(b => getExerciseInjuryRisk(b.exercise, temporaryInjuries).severity >= 2).length} exercise(s) may need swapping
                    </span>
                  ) : (
                    <span className="text-status-ok">✓ All exercises look safe!</span>
                  )}
                </div>
              )}
              <Button onClick={handleApplyInjuries} className="w-full">
                {temporaryInjuries.length > 0 ? 'Apply & continue workout' : 'Close'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Plate Calculator Modal */}
      {(() => {
        const plateBlock =
          (plateCalculatorBlockId && blocks.find((b) => b.id === plateCalculatorBlockId)) || currentBlock;
        return (
          <PlateCalculatorModal
            isOpen={showPlateCalculator}
            onClose={() => {
              setShowPlateCalculator(false);
              setPlateCalculatorWeight(undefined);
              setPlateCalculatorBlockId(null);
            }}
            initialWeightKg={plateCalculatorWeight ?? plateBlock?.targetWeightKg}
            exerciseId={plateBlock?.exercise?.id}
            exercise={plateBlock?.exercise}
          />
        );
      })()}

      {/* Training-location picker — the same sheet for "which gym is this
          workout at" and "which machine is this one exercise on", because
          they resolve to the same calibration key. */}
      {locationPickerTarget && (() => {
        const targetBlock =
          locationPickerTarget.kind === 'exercise'
            ? blocks.find((b) => b.id === locationPickerTarget.blockId) ?? null
            : null;
        if (locationPickerTarget.kind === 'exercise' && !targetBlock) return null;

        const scope: LocationPickerScope = targetBlock
          ? {
              kind: 'exercise',
              exerciseName: targetBlock.exercise.name,
              sessionLocationName,
            }
          : { kind: 'session' };

        // How many logged sets the change will re-stamp. For a session change
        // that's every set NOT pinned to its own machine; for one exercise,
        // just that exercise's.
        const loggedSetCount = targetBlock
          ? completedSets.filter((s) => s.exerciseBlockId === targetBlock.id).length
          : completedSets.filter((s) => !blockLocations[s.exerciseBlockId]).length;

        // "Near you" ranking, session scope only: which GYM you're in is a
        // geography question; which MACHINE within it is not.
        const proximity =
          scope.kind === 'session' && positionFix
            ? rankGymsByDistance(gymLocations, positionFix)
            : null;

        return (
          <LocationPickerSheet
            isOpen
            onClose={() => setLocationPickerTarget(null)}
            scope={scope}
            locations={gymLocations}
            selectedId={
              targetBlock ? blockLocations[targetBlock.id] ?? null : sessionLocationId
            }
            loggedSetCount={loggedSetCount}
            onSelect={(id) => void applyLocationChange(id)}
            onCreate={handleCreateLocation}
            distancesM={proximity?.distancesM}
            suggestedId={proximity?.suggestedGymId}
          />
        );
      })()}

      {/* Page-level Swap Modal for injury-related swaps */}
      {showPageLevelSwapModal && swapTargetBlockId && (() => {
        const targetBlock = blocks.find(b => b.id === swapTargetBlockId);
        if (!targetBlock) return null;
        
        // Get safe alternatives using the intelligent injury swapper
        const safeAlternatives = availableExercises
          .filter(ex => {
            // Must target same muscle
            if (ex.primary_muscle !== targetBlock.exercise.primaryMuscle) return false;
            // Must not be the current exercise
            if (ex.id === targetBlock.exercise.id) return false;
            // Must not already be in workout
            if (blocks.some(b => b.exercise.id === ex.id)) return false;
            // Must be performable with the selected location's equipment
            if (
              exerciseRequiresUnavailableEquipment(
                { name: ex.name, equipment: ex.equipment_required, isBodyweight: ex.is_bodyweight },
                locationUnavailableEquipmentIds
              )
            ) return false;
            // Check search filter
            if (swapSearchQuery && !ex.name.toLowerCase().includes(swapSearchQuery.toLowerCase())) return false;
            // Check if safe for injuries
            const risk = getExerciseInjuryRisk(
              { ...targetBlock.exercise, id: ex.id, name: ex.name, primaryMuscle: ex.primary_muscle },
              temporaryInjuries
            );
            return !risk.isRisky || risk.risk === 'caution';
          })
          .map(ex => {
            const risk = getExerciseInjuryRisk(
              { ...targetBlock.exercise, id: ex.id, name: ex.name, primaryMuscle: ex.primary_muscle },
              temporaryInjuries
            );
            return { exercise: ex, risk };
          })
          .sort((a, b) => {
            // Safe first, then caution
            if (a.risk.risk === 'safe' && b.risk.risk !== 'safe') return -1;
            if (a.risk.risk !== 'safe' && b.risk.risk === 'safe') return 1;
            return a.exercise.name.localeCompare(b.exercise.name);
          });
        
        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
            <div 
              className="absolute inset-0 bg-black/60"
              onClick={() => setShowPageLevelSwapModal(false)}
            />
            
            <div className="relative w-full max-w-lg max-h-[85vh] bg-card rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col shadow-card">
              <div className="p-4 border-b border-sep">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-headline font-semibold text-ink">{temporarySwap ? 'Swap for today' : 'Swap exercise'}</h3>
                    <p className="text-subhead text-ink-2">
                      Replace <span className="text-status-warn font-medium">{targetBlock.exercise.name}</span>
                    </p>
                  </div>
                  <button
                    onClick={() => setShowPageLevelSwapModal(false)}
                    className="p-2 text-ink-2 hover:text-ink"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                
                {/* Search */}
                <div className="mt-3">
                  <Input
                    placeholder="Search exercises..."
                    value={swapSearchQuery}
                    onChange={(e) => setSwapSearchQuery(e.target.value)}
                  />
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto p-3">
                {/* Info banner */}
                <div className={`mb-3 p-3 rounded-lg ${
                  safeAlternatives.length > 0 
                    ? 'bg-status-ok/10 border border-status-ok/20' 
                    : 'bg-status-warn/10 border border-status-warn/20'
                }`}>
                  {safeAlternatives.length > 0 ? (
                    <p className="text-caption text-status-ok">
                      ✓ <span className="font-medium">{safeAlternatives.filter(a => a.risk.risk === 'safe').length} safe alternative(s)</span> found for {targetBlock.exercise.primaryMuscle}
                    </p>
                  ) : (
                    <p className="text-caption text-status-warn">
                      No safe alternatives found. Consider skipping this exercise.
                    </p>
                  )}
                </div>
                
                {/* Exercise list */}
                <div className="space-y-1">
                  {safeAlternatives.map(({ exercise: alt, risk }) => (
                    <button
                      key={alt.id}
                      onClick={async () => {
                        // Perform the swap
                        await handleExerciseSwap(swapTargetBlockId, {
                          id: alt.id,
                          name: alt.name,
                          primaryMuscle: alt.primary_muscle,
                          secondaryMuscles: alt.secondary_muscles || [],
                          mechanic: alt.mechanic,
                          defaultRepRange: [8, 12] as [number, number],
                          defaultRir: 2,
                          minWeightIncrementKg: 2.5,
                          formCues: [],
                          commonMistakes: [],
                          setupNote: '',
                          movementPattern: '',
                          equipmentRequired: [],
                        }, temporarySwap);
                        setShowPageLevelSwapModal(false);
                        setAutoAdjustMessage(`✓ Swapped ${targetBlock.exercise.name} → ${alt.name}`);
                        setTimeout(() => setAutoAdjustMessage(null), 5000);
                      }}
                      className="w-full p-3 text-left rounded-lg hover:bg-fill transition-colors flex items-center gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-ink truncate">{alt.name}</p>
                          {risk.risk === 'safe' && temporaryInjuries.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-caption font-medium bg-status-ok/20 text-status-ok">
                              ✓ Safe
                            </span>
                          )}
                          {risk.risk === 'caution' && (
                            <span className="px-1.5 py-0.5 rounded text-caption font-medium bg-status-warn/20 text-status-warn">
                              Caution
                            </span>
                          )}
                        </div>
                        <p className="text-caption text-ink-3 capitalize">
                          {alt.primary_muscle} • {alt.mechanic}
                        </p>
                      </div>
                      <svg className="w-4 h-4 text-ink-3 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  ))}
                  
                  {safeAlternatives.length === 0 && (
                    <p className="py-8 text-center text-ink-3">
                      No safe alternatives found for {targetBlock.exercise.primaryMuscle}
                    </p>
                  )}
                </div>
              </div>
              
              {/* Skip option */}
              <div className="p-3 border-t border-sep bg-fill/50 space-y-2">
                <button
                  onClick={() => {
                    setCustomSwapBlockId(swapTargetBlockId);
                    setCustomSwapInitialName(swapSearchQuery.trim());
                    setShowPageLevelSwapModal(false);
                    setShowCustomExercise(true);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-sep hover:bg-sep text-action text-subhead font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  Create custom exercise
                </button>
                <button
                  onClick={async () => {
                    await handleExerciseDelete(swapTargetBlockId);
                    setShowPageLevelSwapModal(false);
                    setAutoAdjustMessage(`Removed ${targetBlock.exercise.name} from workout`);
                    setTimeout(() => setAutoAdjustMessage(null), 5000);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-sep hover:bg-sep text-ink-2 text-subhead font-medium transition-colors flex items-center justify-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  Skip this exercise
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Cancel Workout Confirmation Modal */}
      {showCancelModal && (
        <CancelWorkoutModal
          totalCompletedSets={totalCompletedSets}
          isCancelling={isCancelling}
          onKeepGoing={() => setShowCancelModal(false)}
          onConfirm={handleCancelWorkout}
        />
      )}

      {/* Finish Workout popup: confirmation + the once-per-muscle-group
          pump/workload ask (replaces the old per-exercise chip rows). */}
      <MuscleGroupFeedbackModal
        isOpen={showFinishConfirm}
        onClose={() => setShowFinishConfirm(false)}
        onConfirm={confirmFinishWorkout}
        muscles={finishFeedbackMuscles}
        initialRatings={finishLegacyRatings}
        message={
          totalPlannedSets === 0
            ? 'No sets have been logged yet. Finish anyway?'
            : totalCompletedSets < totalPlannedSets
            ? `You've logged ${totalCompletedSets} of ${totalPlannedSets} sets. Remaining sets won't be logged.`
            : `All ${totalPlannedSets} sets logged. Wrap up and rate your session.`
        }
      />
      
      {/* Exercise Details Modal — carries the workout-context metadata the
          card's title row no longer shows (position, set count; grade/caution/
          muscle/last-session render inside the modal itself). */}
      {(() => {
        const detailsBlock = selectedExerciseForDetails
          ? blocks.find((b) => b.exercise.id === selectedExerciseForDetails.id)
          : undefined;
        let detailsPositionLabel: string | undefined;
        let detailsSetCountLabel: string | undefined;
        if (detailsBlock) {
          // Same position math as the exercise list rows (non-skipped index).
          const activePos = activeBlocks.findIndex((b) => b.id === detailsBlock.id);
          const rawPos = blocks.findIndex((b) => b.id === detailsBlock.id);
          detailsPositionLabel =
            activePos >= 0
              ? `${activePos + 1}/${activeBlocks.length}`
              : `${rawPos + 1}/${blocks.length}`;
          const doneSets = completedSets.filter(
            (s) => s.exerciseBlockId === detailsBlock.id && s.setType === 'normal'
          ).length;
          detailsSetCountLabel = `${doneSets}/${detailsBlock.targetSets} sets`;
        }
        return (
          <ExerciseDetailsModal
            exercise={selectedExerciseForDetails}
            isOpen={!!selectedExerciseForDetails}
            initialTab={detailsInitialTab}
            onClose={() => setSelectedExerciseForDetails(null)}
            unit={preferences.units}
            positionLabel={detailsPositionLabel}
            setCountLabel={detailsSetCountLabel}
            currentLocationId={
              detailsBlock
                ? resolveEffectiveLocation(blockLocations[detailsBlock.id], sessionLocationId)
                : sessionLocationId
            }
          />
        );
      })()}

      {/* Sanity Check "Performance drop" toast is rendered inside the bottom
          chrome stack above (so it stacks over the rest timer instead of
          overlapping it), not as its own independent fixed layer here. */}

      {/* AMRAP calibration result: a quiet note under its exercise now
          (CalibrationResultNote), not a full-screen modal. */}

      {/* Save as template (header ⋮): rows are derived only while the sheet is
          open, from the non-skipped blocks in workout order — logged working
          sets win over the prescription, so a half-done session still saves
          what you actually did. */}
      <SaveAsTemplateModal
        isOpen={showSaveTemplateModal}
        onClose={() => setShowSaveTemplateModal(false)}
        defaultName={workoutLabel}
        exercises={
          showSaveTemplateModal ? buildTemplateExercises(activeBlocks, completedSets) : []
        }
        onSaved={({ name }) => showSuccess(`Saved "${name}" to your templates`)}
      />

      {/* Toasts live in the bottom chrome stack above; while the keyboard
          hides that stack they fall back to the usual viewport layer. */}
      {keyboardOpen && <ToastContainer toasts={toasts} onDismiss={dismissToast} />}

      {/* PR celebration overlay — confetti + badge when a set beats the record.
          z-[90]: above modals, below toasts so the Undo toast stays tappable. */}
      <PRCelebration celebration={prCelebration} onDone={() => setPrCelebration(null)} />

      {/* Delete Exercise Confirmation Modal (for header row delete button) */}
      <ConfirmModal
        isOpen={deleteConfirmBlock !== null}
        onClose={() => setDeleteConfirmBlock(null)}
        onConfirm={() => {
          if (deleteConfirmBlock) {
            handleExerciseDelete(deleteConfirmBlock.id);
            setDeleteConfirmBlock(null);
          }
        }}
        title="Remove exercise"
        message={deleteConfirmBlock
          ? completedSets.some(s => s.exerciseBlockId === deleteConfirmBlock.id)
            ? `Remove "${deleteConfirmBlock.name}" from this workout? This will delete any logged sets for this exercise.`
            : `Remove "${deleteConfirmBlock.name}" from this workout?`
          : ''}
        confirmText="Remove"
        cancelText="Keep"
        variant="danger"
      />
    </div>
  );
}
