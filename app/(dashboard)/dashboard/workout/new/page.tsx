'use client';

import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { IconStarFilled } from '@tabler/icons-react';

import React, { useState, useEffect, Suspense, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Card, CardHeader, CardTitle, CardContent, Button, Badge, Input, Select, LoadingAnimation } from '@/components/ui';
import { createUntypedClient } from '@/lib/supabase/client';
import { MUSCLE_GROUPS, type MuscleGroup, legacyToStandardMuscles, toLegacyMuscleGroup, expandMuscleGroupForFilter, muscleMatchesGroup, type StandardMuscleGroup } from '@/types/schema';
import { generateWarmupProtocol } from '@/services/progressionEngine';
import { useMuscleRecovery, type MuscleRecoveryStatus } from '@/hooks/useMuscleRecovery';
import { useWeeklyVolume } from '@/hooks/useWeeklyVolume';
import type { MuscleVolumeData } from '@/services/volumeTracker';
import { getLocalDateString, muscleDisplayName } from '@/lib/utils';
import { ALL_MUSCLE_TAG_OPTIONS, PRECISE_MUSCLE_GROUP_OPTIONS } from '@/lib/exercises/types';
import { insertWorkoutSessions } from '@/lib/training/sessionOrigin';
import { getUserExercisePreferences } from '@/lib/data/exercisePreferencesService';
import { getVarietyPreferences, saveVarietyPreferences } from '@/services/exerciseVarietyService';
import type { ExerciseVarietyLevel } from '@/types/user-exercise-preferences';
import { VARIETY_LEVEL_DEFAULTS } from '@/types/user-exercise-preferences';
import { checkExerciseSafety } from '@/lib/training/exercise-safety';
import {
  DURATION_MODEL,
  estimateWorkoutDuration,
  formatDurationEstimate,
  plannedWarmupSetsFor,
  type DurationBlockInput,
} from '@/services/workoutDurationEstimator';
import {
  filterExercisesByEquipment,
  unavailableIdsFromLegacyAllowlist,
} from '@/services/equipmentFilter';
import type { UserInjury } from '@/lib/training/injury-types';
import { parseStandingInjuryAreas, standingAreasToUserInjuries, checkInInjuryToUserInjury } from '@/lib/training/standingInjuries';
import { now as clockNow } from '@/lib/clock';
import { deriveSafetyMetadata, type Exercise as ExerciseType } from '@/services/exerciseService';
import { useKeyboardInset } from '@/hooks/useKeyboardInset';

interface Exercise {
  id: string;
  name: string;
  primary_muscle: string;
  mechanic: 'compound' | 'isolation';
  hypertrophy_tier?: 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
  equipment_required?: string[];
  is_bodyweight?: boolean | null;
}

interface CustomExerciseForm {
  name: string;
  muscle: string;
  mechanic: 'compound' | 'isolation';
  equipmentRequired: string[];
  movementPattern?: string;
  secondaryMuscles: string[];
  hypertrophyTier?: 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
  defaultRepRangeMin?: number;
  defaultRepRangeMax?: number;
  defaultRir?: number;
  formCues: string[];
  commonMistakes: string[];
  setupNote?: string;
}

type Goal = 'bulk' | 'cut' | 'maintain';

// How many exercises to show per muscle group before collapsing behind "Show more"
const TOP_EXERCISES_SHOWN = 10;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string | null): value is string {
  return value != null && UUID_RE.test(value);
}

/**
 * Get rest period based on exercise type and user's goal
 */
function getRestPeriod(isCompound: boolean, goal: Goal, primaryMuscle?: MuscleGroup): number {
  // Ab exercises need shorter rest periods (recover faster); 'obliques'
  // primaries (Pallof press, Russian twist) count as ab work too.
  if (primaryMuscle && toLegacyMuscleGroup(primaryMuscle) === 'abs') {
    return goal === 'cut' ? 30 : 45;
  }

  if (goal === 'cut') {
    return isCompound ? 120 : 60;  // 2min / 1min
  }
  if (goal === 'bulk') {
    return isCompound ? 180 : 90;  // 3min / 1.5min
  }
  // maintain
  return isCompound ? 150 : 75;    // 2.5min / 1.25min
}

/**
 * Working sets a picked exercise gets, scaled by the session length the user
 * asked for (60 min = full sets, 30 min = ~half). Shared by the live duration
 * estimate and the blocks actually written at start, so the number shown while
 * choosing is the number the workout is built from.
 */
function plannedSetsFor(isCompound: boolean, workoutMinutes: number): number {
  const timeModifier = Math.min(1.0, workoutMinutes / 60);
  const baseSets = isCompound ? 4 : 3;
  return Math.max(2, Math.round(baseSets * timeModifier)); // Minimum 2 sets
}

/**
 * Shape the selected exercises for the shared duration model
 * (services/workoutDurationEstimator) — the same model the live workout and
 * the add-exercise picker use, so an estimate never contradicts itself between
 * screens.
 *
 * Warmups are charged to the first exercise of each muscle group, matching how
 * `handleStartWorkout` generates warmup protocols.
 */
function toDurationInputs(
  picked: { id: string; mechanic: string; primary_muscle?: string }[],
  goal: Goal,
  workoutMinutes: number
): DurationBlockInput[] {
  const warmedMuscles = new Set<string>();
  return picked.map((exercise) => {
    const isCompound = exercise.mechanic === 'compound';
    const muscle = exercise.primary_muscle ?? '';
    const needsWarmup = muscle.length > 0 && !warmedMuscles.has(muscle);
    if (needsWarmup) warmedMuscles.add(muscle);

    const mechanic = isCompound ? ('compound' as const) : ('isolation' as const);
    return {
      id: exercise.id,
      targetSets: plannedSetsFor(isCompound, workoutMinutes),
      restSeconds: getRestPeriod(isCompound, goal, muscle as MuscleGroup),
      mechanic,
      warmupSetsRemaining: needsWarmup ? plannedWarmupSetsFor(mechanic) : 0,
    };
  });
}

/**
 * Calculate how many exercises fit in a given time
 */
function getMaxExercisesForTime(
  durationMinutes: number, 
  goal: Goal
): { compounds: number; isolations: number; total: number } {
  // Average time per exercise type (with warmup for first compound per muscle),
  // read off the shared duration model so this budget and the on-screen
  // estimate can't drift apart. The transition is what the exercise costs the
  // exercise after it.
  const minutesFor = (isCompound: boolean, includeWarmup: boolean) =>
    (estimateWorkoutDuration([
      {
        id: 'probe',
        targetSets: 3,
        restSeconds: getRestPeriod(isCompound, goal),
        mechanic: isCompound ? 'compound' : 'isolation',
        warmupSetsRemaining: includeWarmup
          ? plannedWarmupSetsFor(isCompound ? 'compound' : 'isolation')
          : 0,
      },
    ]).totalSeconds +
      DURATION_MODEL.transitionSeconds) /
    60;

  const compoundWithWarmup = minutesFor(true, true);
  const compoundNoWarmup = minutesFor(true, false);
  const isolation = minutesFor(false, false);

  // Typically 1-2 muscles trained, so 1-2 warmups
  // Estimate: 50% compounds, 50% isolations
  // First compound per muscle gets warmup
  
  // Average exercise time (accounting for mix)
  // Assume 1 warmup per 3 exercises on average
  const avgCompoundTime = (compoundWithWarmup + compoundNoWarmup * 2) / 3;
  const avgIsolationTime = isolation;
  
  // 60/40 compound/isolation split
  const avgExerciseTime = avgCompoundTime * 0.5 + avgIsolationTime * 0.5;
  
  const maxExercises = Math.floor(durationMinutes / avgExerciseTime);
  
  // Split between compounds and isolations
  const compounds = Math.ceil(maxExercises * 0.5);
  const isolations = maxExercises - compounds;
  
  return { 
    compounds: Math.max(1, compounds), 
    isolations: Math.max(0, isolations), 
    total: Math.max(1, maxExercises) 
  };
}

/**
 * Get time estimate range for display
 */
function getExerciseRangeForTime(durationMinutes: number): string {
  // Use 'maintain' as middle ground for estimation
  const estimate = getMaxExercisesForTime(durationMinutes, 'maintain');
  const min = Math.max(1, estimate.total - 1);
  const max = estimate.total + 1;
  return `${min}-${max}`;
}

function NewWorkoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const templateParam = searchParams.get('template');
  // `template` is a DISPLAY NAME here (starter templates deep-link
  // ?template=Push&muscles=…). Saved templates are started from the templates
  // pages, which build the session from the template's own exercises — but old
  // links/bookmarks may still carry a template UUID, which would otherwise
  // render as "<uuid> Workout". Send those to the template instead.
  const staleTemplateId = isUuid(templateParam) ? templateParam : null;
  const templateName = staleTemplateId ? null : templateParam;
  const templateMuscles = searchParams.get('muscles');
  const aiMode = searchParams.get('ai') === 'true';

  useEffect(() => {
    if (staleTemplateId) router.replace(`/dashboard/templates/${staleTemplateId}`);
  }, [staleTemplateId, router]);
  
  const [step, setStep] = useState(templateMuscles ? 2 : 1); // Skip to step 2 if template
  const [selectedMuscles, setSelectedMuscles] = useState<string[]>(
    templateMuscles ? templateMuscles.split(',') : []
  );
  const [selectedExercises, setSelectedExercises] = useState<string[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [frequentExerciseIds, setFrequentExerciseIds] = useState<Map<string, number>>(new Map());
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<{ 
    muscles: string[]; 
    exercises: string[]; 
    reason: string;
    detailedExplanations?: Array<{ exerciseId: string; exerciseName: string; explanation: string }>;
    skippedMuscles?: Array<{ muscle: string; reason: string }>;
  } | null>(null);
  const [showExplanations, setShowExplanations] = useState(false);
  
  // Search filter for exercises
  const [exerciseSearch, setExerciseSearch] = useState('');

  // Muscle groups expanded past the top TOP_EXERCISES_SHOWN exercises
  const [expandedMuscles, setExpandedMuscles] = useState<Set<string>>(new Set());
  
  // Workout duration
  const [workoutDuration, setWorkoutDuration] = useState(45); // Default 45 minutes
  // Training goal, loaded once — it sets the rest periods, and rest is most of
  // a workout's clock, so the live duration estimate needs it to be honest.
  const [userGoal, setUserGoal] = useState<Goal>('maintain');
  // In AI mode, wait for the user to answer "How much time do you have?" before generating
  const [awaitingAiTime, setAwaitingAiTime] = useState(aiMode);
  
  // Gym location selection
  const [gymLocations, setGymLocations] = useState<Array<{ id: string; name: string; is_default: boolean }>>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [isLoadingLocations, setIsLoadingLocations] = useState(true);
  const [isAddingLocation, setIsAddingLocation] = useState(false);
  const [newLocationName, setNewLocationName] = useState('');
  const [isSavingLocation, setIsSavingLocation] = useState(false);
  
  // Custom exercise modal state
  const [showCustomExerciseModal, setShowCustomExerciseModal] = useState(false);
  const { inset: customExerciseKbInset, scrollContainerRef: customExerciseModalRef } =
    useKeyboardInset<HTMLDivElement>(showCustomExerciseModal);
  const [customExerciseForm, setCustomExerciseForm] = useState<CustomExerciseForm>({
    name: '',
    muscle: '',
    mechanic: 'compound',
    equipmentRequired: [],
    secondaryMuscles: [],
    formCues: [],
    commonMistakes: [],
  });
  const [isCreatingCustom, setIsCreatingCustom] = useState(false);
  const [customExerciseError, setCustomExerciseError] = useState<string | null>(null);
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [equipmentTypes, setEquipmentTypes] = useState<Array<{ id: string; name: string }>>([]);

  // Exercise variety state
  const [varietyLevel, setVarietyLevel] = useState<ExerciseVarietyLevel>('medium');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  // Location filter dropdown state
  const [showLocationDropdown, setShowLocationDropdown] = useState(false);

  // Recovery and volume tracking for muscle selection guidance
  const { recoveryStatus, isLoading: isLoadingRecovery } = useMuscleRecovery();
  const { rows: volumeRows, isLoading: isLoadingVolume } = useWeeklyVolume();

  // Aggregate recovery and volume data for UI muscle groups (legacy 13).
  // Recovery is per standard muscle, so it takes the worst case across the
  // group. Volume comes from the SHARED coarse row for the group — never a sum
  // of its per-head counters, which double-counts within-group credit (a
  // pushdown crediting both triceps heads would read 6 sets for 4 performed).
  const muscleIndicators = useMemo(() => {
    const indicators = new Map<MuscleGroup, {
      recoveryPercent: number;
      isReady: boolean;
      statusText: string;
      totalSets: number;
      targetSets: number; // the group's MEV floor
      volumeStatus: 'below_mev' | 'effective' | 'optimal' | 'approaching_mrv' | 'exceeding_mrv';
    }>();

    const rowByMuscle = new Map(volumeRows.map((row) => [row.muscle, row]));

    MUSCLE_GROUPS.forEach((muscle) => {
      const standardMuscles = legacyToStandardMuscles(muscle);

      // Get recovery data - use the worst (lowest) recovery percentage
      let worstRecoveryPercent = 100;
      let isReady = true;
      let statusText = 'Ready';

      standardMuscles.forEach((sm) => {
        const recovery = recoveryStatus.find((r) => r.muscle === sm);
        if (recovery) {
          if (recovery.recoveryPercent < worstRecoveryPercent) {
            worstRecoveryPercent = recovery.recoveryPercent;
            statusText = recovery.statusText;
          }
          if (!recovery.isReady) {
            isReady = false;
          }
        }
      });

      // Volume: the group's own capped row against its own research band —
      // the same number the home tile, Train page and volume page show.
      const row = rowByMuscle.get(muscle);
      const totalSets = row?.sets ?? 0;
      const targetSets = row?.band.mev ?? 0;
      const volumeStatus: MuscleVolumeData['status'] =
        !row || row.zone === 'below_mev'
          ? 'below_mev'
          : row.zone === 'over_mrv'
            ? 'exceeding_mrv'
            : 'optimal';

      indicators.set(muscle, {
        recoveryPercent: worstRecoveryPercent,
        isReady,
        statusText,
        totalSets,
        targetSets,
        volumeStatus,
      });
    });

    return indicators;
  }, [recoveryStatus, volumeRows]);

  // Suggest exercises based on recent history, goals, AND time available
  // COMPREHENSIVE VERSION: Addresses all 8 identified issues
  const suggestExercises = async (durationOverride?: number) => {
    const duration = durationOverride ?? workoutDuration;
    setIsSuggesting(true);
    setError(null); // Clear any previous errors
    try {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setError('You must be logged in to get workout suggestions.');
        setIsSuggesting(false);
        return;
      }
      
      // ============================================
      // STEP 1: FETCH ALL REQUIRED DATA
      // ============================================
      
      // Get user's goal and equipment
      let userGoal: Goal = 'maintain';
      try {
        // goal lives on users; user_profiles has no goal column.
        const { data: userProfile, error: profileError } = await supabase
        .from('users')
        .select('goal')
        .eq('id', user.id)
        .single();
      
        if (!profileError && userProfile?.goal) {
          userGoal = userProfile.goal as Goal;
        }
      } catch (err) {
        console.warn('Could not read goal:', err);
        // Continue with default goal
      }
      
      const { data: userData } = await supabase
        .from('users')
        .select('available_equipment, injury_history, preferences')
        .eq('id', user.id)
        .single();
      
      // Equipment blocklist for the shared fail-closed filter: the selected
      // location's user_equipment rows marked unavailable, falling back to
      // the legacy users.available_equipment allowlist when no location is
      // selected (or its inventory can't be loaded).
      const legacyBlocklist = () => {
        const available = userData?.available_equipment as string[] | null | undefined;
        return available && available.length > 0
          ? unavailableIdsFromLegacyAllowlist(available)
          : [];
      };
      let unavailableEquipmentIds: string[] = [];

      if (selectedLocationId && selectedLocationId !== 'fallback') {
        try {
          const { data: blockedEq, error: equipmentError } = await supabase
            .from('user_equipment')
            .select('equipment_id')
            .eq('user_id', user.id)
            .eq('location_id', selectedLocationId)
            .eq('is_available', false);

          if (equipmentError) {
            console.error(
              '[workout/new] failed to load location equipment blocklist; using legacy equipment preference:',
              equipmentError
            );
            unavailableEquipmentIds = legacyBlocklist();
          } else {
            unavailableEquipmentIds = (blockedEq ?? []).map((eq: any) => eq.equipment_id);
          }
        } catch (err) {
          console.error('[workout/new] failed to load location equipment blocklist:', err);
          unavailableEquipmentIds = legacyBlocklist();
        }
      } else {
        unavailableEquipmentIds = legacyBlocklist();
      }

      // Get active injuries from multiple sources
      const activeInjuries: UserInjury[] = [];
      
      // Try to get injuries from the most recent workout session's pre_workout_check_in
      try {
        const { data: recentSession, error: sessionError } = await supabase
          .from('workout_sessions')
          .select('pre_workout_check_in')
          .eq('user_id', user.id)
          .order('started_at', { ascending: false })
          .limit(1)
          .single();
        
        if (!sessionError && recentSession?.pre_workout_check_in) {
          const checkIn = recentSession.pre_workout_check_in as any;
          if (checkIn.temporaryInjuries && Array.isArray(checkIn.temporaryInjuries)) {
            checkIn.temporaryInjuries.forEach((inj: any) => {
              // Sided body area + 1–3 severity → INJURY_TYPES id + mild/moderate/severe.
              const injury = checkInInjuryToUserInjury(inj, clockNow());
              if (injury) activeInjuries.push(injury);
            });
          }
        }
      } catch (err) {
        console.warn('Error fetching injuries from workout session:', err);
        // Continue without injury data from sessions
      }
      
      // Standing areas to go easy on (onboarding, users.preferences
      // .injuryAreas): mild, so the safety check flags or swaps exercises that
      // load them rather than dropping whole muscle groups.
      const standingAreas = parseStandingInjuryAreas(
        (userData?.preferences as Record<string, unknown> | null | undefined)?.injuryAreas
      );
      for (const injury of standingAreasToUserInjuries(standingAreas, clockNow())) {
        if (!activeInjuries.some(inj => inj.injuryTypeId === injury.injuryTypeId)) {
          activeInjuries.push(injury);
        }
      }

      // Also check user's injury_history if available
      if (userData?.injury_history && Array.isArray(userData.injury_history) && userData.injury_history.length > 0) {
        // Convert injury_history (array of muscle groups) to UserInjury format
        // This is a simplified conversion - you may need to adjust based on your schema
        userData.injury_history.forEach((muscleGroup: string) => {
          // Only add if not already in activeInjuries
          if (!activeInjuries.some(inj => inj.injuryTypeId === muscleGroup)) {
            activeInjuries.push({
              id: `history-${muscleGroup}`,
              injuryTypeId: muscleGroup,
              severity: 'moderate' as any, // Default severity
              isActive: true,
              startDate: new Date(), // Unknown start date from history
            });
          }
        });
      }
      
      // Get exercise preferences (exclude archived and do_not_suggest)
      const exercisePreferences = await getUserExercisePreferences(user.id);
      const excludedExerciseIds = new Set<string>();
      exercisePreferences.forEach((pref, exerciseId) => {
        if (pref.status === 'archived' || pref.status === 'do_not_suggest') {
          excludedExerciseIds.add(exerciseId);
        }
      });
      
      // Get recent exercises (last 4 days) for recency penalty
      const fourDaysAgo = new Date();
      fourDaysAgo.setDate(fourDaysAgo.getDate() - 4);
      
      const { data: recentExerciseBlocks } = await supabase
        .from('exercise_blocks')
        .select(`
          exercise_id,
          workout_sessions!inner(user_id, completed_at)
        `)
        .eq('workout_sessions.user_id', user.id)
        .gte('workout_sessions.completed_at', fourDaysAgo.toISOString())
        .eq('workout_sessions.state', 'completed');
      
      const recentlyDoneIds = new Set<string>();
      recentExerciseBlocks?.forEach((block: any) => {
        if (block.exercise_id) recentlyDoneIds.add(block.exercise_id);
      });
      
      // Get recent workouts (last 7 days) for muscle volume tracking
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      
      const { data: recentWorkouts } = await supabase
        .from('workout_sessions')
        .select(`
          id,
          completed_at,
          exercise_blocks (
            exercise_id,
            exercises (
              primary_muscle,
              secondary_muscles
            )
          )
        `)
        .eq('user_id', user.id)
        .gte('completed_at', weekAgo.toISOString())
        .eq('state', 'completed');
      
      // Count trained muscles (with secondary muscle credit)
      const trainedMuscles: Record<string, number> = {};
      const muscleLastTrained: Record<string, Date | null> = {};
      
      recentWorkouts?.forEach((workout: any) => {
        const workoutDate = new Date(workout.completed_at);
        (workout.exercise_blocks || []).forEach((block: any) => {
          const primaryMuscle = block.exercises?.primary_muscle;
          const secondaryMuscles = block.exercises?.secondary_muscles || [];
          
          // This suggester ranks the coarse legacy groups, so coarse-grain
          // precise tags ('lateral_delts' counts as 'shoulders' trained).
          if (primaryMuscle) {
            const coarsePrimary = toLegacyMuscleGroup(primaryMuscle) ?? primaryMuscle.toLowerCase();
            trainedMuscles[coarsePrimary] = (trainedMuscles[coarsePrimary] || 0) + 1;
            const existing = muscleLastTrained[coarsePrimary];
            if (!existing || workoutDate > existing) {
              muscleLastTrained[coarsePrimary] = workoutDate;
            }
          }

          secondaryMuscles.forEach((secondaryMuscle: string) => {
            const coarseSecondary = toLegacyMuscleGroup(secondaryMuscle) ?? secondaryMuscle.toLowerCase();
            trainedMuscles[coarseSecondary] = (trainedMuscles[coarseSecondary] || 0) + 0.5;
          });
        });
      });
      
      // ============================================
      // STEP 2: RANK MUSCLES BY NEED
      // ============================================
      
      const allMuscles = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'biceps', 'triceps', 'glutes', 'calves', 'abs'];
      const opposingMuscles: Record<string, string> = {
        'biceps': 'triceps',
        'triceps': 'biceps',
        'chest': 'back',
        'back': 'chest',
        'quads': 'hamstrings',
        'hamstrings': 'quads',
      };
      
      const sortedMuscles = allMuscles.sort((a, b) => {
        const aCount = trainedMuscles[a] || 0;
        const bCount = trainedMuscles[b] || 0;
        
        // Priority 1: Completely untrained (0 sets) beats partially trained
        if (aCount === 0 && bCount > 0) return -1;
        if (bCount === 0 && aCount > 0) return 1;
        
        // Priority 2: Opposing muscle balance (FIXED LOGIC)
        // If comparing biceps (a) vs triceps (b), and biceps are at 0 while triceps are trained, prioritize biceps
        const aOpposing = opposingMuscles[a];
        const bOpposing = opposingMuscles[b];
        
        if (aOpposing === b && aCount === 0 && bCount > 0) {
          return -1; // Prioritize untrained 'a' (biceps) over trained 'b' (triceps)
        }
        if (bOpposing === a && bCount === 0 && aCount > 0) {
          return 1; // Prioritize untrained 'b' over trained 'a'
        }
        
        // Priority 3: Least trained overall
        if (aCount !== bCount) return aCount - bCount;
        
        // Priority 4: Recovery time
        const aLastTrained = muscleLastTrained[a];
        const bLastTrained = muscleLastTrained[b];
        if (aLastTrained && bLastTrained) {
          return aLastTrained.getTime() - bLastTrained.getTime();
        }
        if (aLastTrained && !bLastTrained) return 1;
        if (!aLastTrained && bLastTrained) return -1;
        
        return 0;
      });
      
      const muscleCount = duration <= 30 ? 2 : duration <= 45 ? 2 : 3;
      const suggestedMuscles = sortedMuscles.slice(0, muscleCount);
      
      // ============================================
      // STEP 3: FETCH AND FILTER EXERCISES
      // ============================================
      
      const { data: exercisesData } = await supabase
        .from('exercises')
        .select('id, name, primary_muscle, mechanic, hypertrophy_tier, movement_pattern, equipment_required, is_bodyweight, position_stress, spinal_loading, contraindications')
        .in('primary_muscle', suggestedMuscles.flatMap(expandMuscleGroupForFilter))
        .is('deleted_at', null) // hide merge-soft-deleted duplicates
        .order('name');

      if (!exercisesData || exercisesData.length === 0) {
        setError('No exercises found for suggested muscles');
        return;
      }

      // Filter by preferences (exclude archived and do_not_suggest)
      let candidateExercises = exercisesData.filter((e: any) => !excludedExerciseIds.has(e.id));

      // Filter by equipment availability with the shared fail-closed filter:
      // an exercise passes only when its requirements are known and none of
      // them need blocked equipment. Exclusions are debug-logged upstream.
      candidateExercises = filterExercisesByEquipment(
        candidateExercises.map((e: any) => ({
          ...e,
          equipment: e.equipment_required,
          isBodyweight: e.is_bodyweight,
        })),
        unavailableEquipmentIds
      );

      // Filter by injury safety (exclude 'avoid' exercises)
      const safeExercises: any[] = [];
      const cautionExercises: any[] = [];
      
      for (const exercise of candidateExercises) {
        // Convert to ExerciseType format for safety check. Joint stress and
        // spinal loading are derived like the exercise service does: the
        // stored values are mostly empty, which made every lift read safe.
        const safetyMeta = deriveSafetyMetadata({
          pattern: exercise.movement_pattern || 'isolation',
          equipment: (exercise.equipment_required?.[0] || 'barbell') as ExerciseType['equipment'],
          mechanic: exercise.mechanic || 'compound',
          name: exercise.name,
          storedPositionStress: exercise.position_stress ?? null,
          storedSpinalLoading: exercise.spinal_loading ?? null,
        });
        const exerciseForSafety: ExerciseType = {
          id: exercise.id,
          name: exercise.name,
          primaryMuscle: exercise.primary_muscle,
          secondaryMuscles: [],
          pattern: exercise.movement_pattern || 'isolation',
          equipment: exercise.equipment_required?.[0] || 'barbell',
          difficulty: 'intermediate',
          fatigueRating: 2,
          defaultRepRange: [8, 12],
          defaultRir: 2,
          minWeightIncrementKg: 2.5,
          mechanic: exercise.mechanic,
          isCustom: false,
          isBodyweight: exercise.is_bodyweight || false,
          hypertrophyScore: { tier: exercise.hypertrophy_tier || 'C', stretchUnderLoad: 3, resistanceProfile: 3, progressionEase: 3 },
          spinalLoading: safetyMeta.spinalLoading,
          requiresBackArch: false,
          requiresSpinalFlexion: false,
          requiresSpinalExtension: false,
          requiresSpinalRotation: false,
          positionStress: safetyMeta.positionStress,
          contraindications: exercise.contraindications ?? [],
        } as ExerciseType;
        
        const safety = checkExerciseSafety(exerciseForSafety, activeInjuries);
        
        if (safety.level === 'avoid') {
          continue; // Skip unsafe exercises
        } else if (safety.level === 'caution') {
          cautionExercises.push({ ...exercise, safetyReasons: safety.reasons });
        } else {
          safeExercises.push(exercise);
        }
      }
      
      // Prefer safe exercises, but include caution exercises if needed
      const allSafeExercises = [...safeExercises, ...cautionExercises];
      
      // ============================================
      // STEP 4: SCORE AND RANK EXERCISES
      // ============================================
      
      interface ScoredExercise {
        exercise: any;
        score: number;
        reasons: string[];
        isCaution: boolean;
      }
      
      const tierScore: Record<string, number> = { 'S': 50, 'A': 40, 'B': 25, 'C': 10, 'D': 0, 'F': 0 };
      
      const scoredExercises: ScoredExercise[] = allSafeExercises.map((exercise: any) => {
        let score = 0;
        const reasons: string[] = [];
        
        // Hypertrophy tier (0-50 points)
        const tier = exercise.hypertrophy_tier || 'C';
        score += tierScore[tier] || 15;
        if (tier === 'S' || tier === 'A') {
          reasons.push(`${tier}-tier for maximum hypertrophy`);
        } else if (tier === 'B') {
          reasons.push('High-quality B-tier exercise');
        }
        
        // Compound bonus (0-15 points)
        if (exercise.mechanic === 'compound') {
          score += 15;
          reasons.push('Compound movement (efficient)');
        }
        
        // Frequency bonus (0-10 points) - user preference
        const usageCount = frequentExerciseIds.get(exercise.id) || 0;
        if (usageCount >= 3 && !recentlyDoneIds.has(exercise.id)) {
          score += 10;
          reasons.push('One of your frequent choices');
        } else if (usageCount >= 2 && !recentlyDoneIds.has(exercise.id)) {
          score += 5;
        }
        
        // Recency penalty (-20 points)
        if (recentlyDoneIds.has(exercise.id)) {
          score -= 20;
          reasons.push('Done recently (variety penalty)');
        }
        
        // Injury caution penalty (-15 points)
        const isCaution = cautionExercises.some(c => c.id === exercise.id);
        if (isCaution) {
          score -= 15;
          reasons.push('Caution: may stress injured area');
        }
        
        return { exercise, score, reasons, isCaution };
      });
      
      // Sort by score (highest first)
      scoredExercises.sort((a, b) => b.score - a.score);
      
      // ============================================
      // STEP 5: SELECT WITH MOVEMENT PATTERN VARIETY
      // ============================================
      
      const exerciseBudget = getMaxExercisesForTime(duration, userGoal);
      const selectedPatterns = new Set<string>();
      const picked: any[] = [];
      
      // Separate compounds and isolations
      const compounds = scoredExercises.filter(s => s.exercise.mechanic === 'compound');
      const isolations = scoredExercises.filter(s => s.exercise.mechanic === 'isolation');
      
      // Pick compounds with variety
      for (const scored of compounds) {
        if (picked.length >= exerciseBudget.total) break;
        if (picked.filter(p => p.mechanic === 'compound').length >= exerciseBudget.compounds) break;
        
        const pattern = scored.exercise.movement_pattern || 'unknown';
        
        // Prefer new patterns, but allow repeats if we've exhausted variety
        if (selectedPatterns.has(pattern) && 
            compounds.some(c => !selectedPatterns.has(c.exercise.movement_pattern || 'unknown'))) {
          continue; // Skip this one, we have other patterns available
        }
        
        picked.push(scored.exercise);
        selectedPatterns.add(pattern);
      }
      
      // Pick isolations with variety
      for (const scored of isolations) {
        if (picked.length >= exerciseBudget.total) break;
        if (picked.filter(p => p.mechanic === 'isolation').length >= exerciseBudget.isolations) break;
        
        const pattern = scored.exercise.movement_pattern || 'unknown';
        
        if (selectedPatterns.has(pattern) && 
            isolations.some(c => !selectedPatterns.has(c.exercise.movement_pattern || 'unknown'))) {
          continue;
        }
        
        picked.push(scored.exercise);
        selectedPatterns.add(pattern);
      }
      
      // ============================================
      // STEP 6: GENERATE EXPLANATIONS
      // ============================================
      
      const detailedExplanations = picked.map((exercise: any) => {
        const explanations: string[] = [];
        const muscle = exercise.primary_muscle;
        const muscleTrainingCount = trainedMuscles[muscle] || 0;
        const opposingMuscle = opposingMuscles[muscle];
        
        // Muscle need
        if (muscleTrainingCount === 0) {
          explanations.push(`You haven't trained ${muscle} in the last 7 days`);
          if (opposingMuscle && (trainedMuscles[opposingMuscle] || 0) === 0) {
            explanations.push(`Balancing with ${opposingMuscle} (also untrained)`);
          }
        } else if (muscleTrainingCount < 1) {
          explanations.push(`${muscle} was only partially trained recently (via compound exercises)`);
        } else {
          explanations.push(`${muscle} needs more volume (trained ${Math.round(muscleTrainingCount)} time${Math.round(muscleTrainingCount) > 1 ? 's' : ''} in last 7 days)`);
        }
        
        // Recovery
        const lastTrained = muscleLastTrained[muscle];
        if (lastTrained) {
          const daysSince = Math.floor((Date.now() - lastTrained.getTime()) / (1000 * 60 * 60 * 24));
          if (daysSince >= 2) {
            explanations.push(`Adequate recovery time (last trained ${daysSince} days ago)`);
          }
        }
        
        // Exercise-specific reasons (from scoring)
        const scored = scoredExercises.find(s => s.exercise.id === exercise.id);
        if (scored) {
          explanations.push(...scored.reasons);
        }
        
        // Frequency
        const usageCount = frequentExerciseIds.get(exercise.id) || 0;
        if (usageCount >= 3 && !recentlyDoneIds.has(exercise.id)) {
          explanations.push('One of your frequent choices');
        }
        
        // Recency
        if (recentlyDoneIds.has(exercise.id)) {
          explanations.push('Done recently (variety penalty applied)');
        }
        
        return {
          exerciseId: exercise.id,
          exerciseName: exercise.name,
          explanation: explanations.join('. ') + '.'
        };
      });
      
      // Track skipped muscles
      const skippedMuscles: Array<{ muscle: string; reason: string }> = [];
      const checkedMuscles = new Set(suggestedMuscles);
      
      for (let i = 0; i < Math.min(muscleCount + 3, sortedMuscles.length); i++) {
        const muscle = sortedMuscles[i];
        if (checkedMuscles.has(muscle)) continue;
        
        const lastTrained = muscleLastTrained[muscle];
        if (lastTrained) {
          const daysSince = Math.floor((Date.now() - lastTrained.getTime()) / (1000 * 60 * 60 * 24));
          if (daysSince < 2) {
            skippedMuscles.push({ 
              muscle, 
              reason: `Trained ${daysSince === 0 ? 'today' : `${daysSince} day${daysSince > 1 ? 's' : ''} ago`} - allowing recovery time` 
            });
          }
        }
      }
      
      // Calculate estimated time (shared model — see workoutDurationEstimator)
      const estimatedMinutes =
        estimateWorkoutDuration(toDurationInputs(picked, userGoal, duration)).totalSeconds / 60;

      const reason = Object.keys(trainedMuscles).length === 0 
        ? `${picked.length} exercises for your ${duration}-minute workout (~${Math.round(estimatedMinutes)} min estimated).`
        : `${picked.length} exercises targeting ${suggestedMuscles.join(', ')} for your ${duration}-minute session (~${Math.round(estimatedMinutes)} min estimated).`;
      
      setSuggestions({
        muscles: suggestedMuscles,
        exercises: picked.map((e: any) => e.id),
        reason,
        detailedExplanations,
        skippedMuscles,
      });
      
      setSelectedMuscles(suggestedMuscles);
      
      // Don't auto-advance - user must click "Review & choose exercises" button
      
    } catch (err) {
      console.error('Failed to suggest exercises:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to generate workout suggestions. Please try again.';
      setError(errorMessage);
    } finally {
      setIsSuggesting(false);
    }
  };
  
  // Apply exercise suggestions when they're loaded
  useEffect(() => {
    if (suggestions && exercises.length > 0 && selectedExercises.length === 0) {
      // Auto-select suggested exercises
      const validSuggestions = suggestions.exercises.filter(id => 
        exercises.some(e => e.id === id)
      );
      if (validSuggestions.length > 0) {
        setSelectedExercises(validSuggestions);
      }
    }
  }, [suggestions, exercises, selectedExercises.length]);

  // When ai=true in URL, generation waits for the user to pick a duration
  // (awaitingAiTime) instead of auto-triggering with the default time.

  // Live "how long will this take?" for the exercises picked so far, using the
  // same sets/rest the workout will actually be built with.
  const plannedDuration = useMemo(() => {
    const picked = selectedExercises
      .map((id) => exercises.find((e) => e.id === id))
      .filter((e): e is Exercise => Boolean(e));
    if (picked.length === 0) return null;
    const estimate = estimateWorkoutDuration(toDurationInputs(picked, userGoal, workoutDuration));
    return {
      label: formatDurationEstimate(estimate.totalSeconds),
      totalSets: estimate.totalSets,
      minutes: estimate.totalSeconds / 60,
    };
  }, [selectedExercises, exercises, userGoal, workoutDuration]);

  // Load equipment types on mount
  useEffect(() => {
    const loadEquipmentTypes = async () => {
      const supabase = createUntypedClient();
      const { data } = await supabase
        .from('equipment_types')
        .select('id, name')
        .order('name');
      
      if (data) {
        setEquipmentTypes(data);
      }
    };
    loadEquipmentTypes();
  }, []);

  // Load the training goal on mount (drives rest periods in the estimate).
  // A failure is silent: 'maintain' is the neutral default already used
  // elsewhere on this page.
  useEffect(() => {
    const loadGoal = async () => {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from('users')
        .select('goal')
        .eq('id', user.id)
        .single();
      if (data?.goal) setUserGoal(data.goal as Goal);
    };
    loadGoal();
  }, []);

  // Load gym locations on mount
  useEffect(() => {
    const loadGymLocations = async () => {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      try {
        const { data: locations, error } = await supabase
          .from('gym_locations')
          .select('*')
          .eq('user_id', user.id);

        if (!error && locations && locations.length > 0) {
          setGymLocations(locations);
          // Select default location or first location
          const defaultLocation = locations.find((l: { id: string; name: string; is_default: boolean }) => l.is_default) || locations[0];
          setSelectedLocationId(defaultLocation.id);
        } else {
          // Fallback: create virtual location
          setGymLocations([{ id: 'fallback', name: 'Home Gym', is_default: true }]);
          setSelectedLocationId('fallback');
        }
      } catch (err) {
        // Fallback on error
        setGymLocations([{ id: 'fallback', name: 'Home Gym', is_default: true }]);
        setSelectedLocationId('fallback');
      } finally {
        setIsLoadingLocations(false);
      }
    };

    loadGymLocations();
  }, []);

  const handleAddLocation = async () => {
    const name = newLocationName.trim();
    if (!name || isSavingLocation) return;

    setIsSavingLocation(true);
    try {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const realLocations = gymLocations.filter((l) => l.id !== 'fallback');
      const { data: created, error } = await supabase
        .from('gym_locations')
        .insert({
          user_id: user.id,
          name,
          is_default: realLocations.length === 0,
        })
        .select()
        .single();

      if (!error && created) {
        setGymLocations([...realLocations, created]);
        setSelectedLocationId(created.id);
        setNewLocationName('');
        setIsAddingLocation(false);
      }
    } finally {
      setIsSavingLocation(false);
    }
  };

  // Load variety preferences on mount
  useEffect(() => {
    const loadVarietyPrefs = async () => {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      setCurrentUserId(user.id);
      const prefs = await getVarietyPreferences(user.id);
      if (prefs) {
        setVarietyLevel(prefs.varietyLevel);
      }
    };
    loadVarietyPrefs();
  }, []);

  // Fetch frequently used exercises on mount
  useEffect(() => {
    const fetchFrequentExercises = async () => {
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
        // Count occurrences of each exercise
        const counts = new Map<string, number>();
        data.forEach((block: { exercise_id: string }) => {
          const id = block.exercise_id;
          counts.set(id, (counts.get(id) || 0) + 1);
        });
        setFrequentExerciseIds(counts);
      }
    };
    fetchFrequentExercises();
  }, []);

  // Fetch exercises when muscles are selected
  useEffect(() => {
    if (step === 2 && selectedMuscles.length > 0) {
      const fetchExercises = async () => {
        setIsLoading(true);
        const supabase = createUntypedClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          setIsLoading(false);
          return;
        }

        // Equipment blocklist for the shared fail-closed filter (same source
        // as the AI suggester above).
        let unavailableEquipmentIds: string[] = [];

        if (selectedLocationId && selectedLocationId !== 'fallback') {
          try {
            const { data: blockedEq, error: equipmentError } = await supabase
              .from('user_equipment')
              .select('equipment_id')
              .eq('user_id', user.id)
              .eq('location_id', selectedLocationId)
              .eq('is_available', false);

            if (equipmentError) {
              console.error(
                '[workout/new] failed to load location equipment blocklist:',
                equipmentError
              );
            } else {
              unavailableEquipmentIds = (blockedEq ?? []).map((eq: any) => eq.equipment_id);
            }
          } catch (err) {
            console.error('[workout/new] failed to load location equipment blocklist:', err);
          }
        } else {
          // Fallback to the legacy users.available_equipment allowlist
          const { data: userData } = await supabase
            .from('users')
            .select('available_equipment')
            .eq('id', user.id)
            .single();

          const available = userData?.available_equipment as string[] | null | undefined;
          if (available && available.length > 0) {
            unavailableEquipmentIds = unavailableIdsFromLegacyAllowlist(available);
          }
        }

        // Fetch exercises
        const { data, error } = await supabase
          .from('exercises')
          .select('id, name, primary_muscle, mechanic, hypertrophy_tier, equipment_required, is_bodyweight')
          .in('primary_muscle', selectedMuscles.flatMap(expandMuscleGroupForFilter))
          .is('deleted_at', null) // hide merge-soft-deleted duplicates
          .order('name');

        if (data && !error) {
          // Filter by equipment availability (shared fail-closed filter)
          const filteredExercises = filterExercisesByEquipment(
            (data as Exercise[]).map((e) => ({
              ...e,
              equipment: e.equipment_required,
              isBodyweight: e.is_bodyweight,
            })),
            unavailableEquipmentIds
          );

          // Sort: frequently used first, then by hypertrophy tier, then alphabetically
          const tierRank: Record<string, number> = { 'S': 0, 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'F': 5 };
          const sorted = [...filteredExercises].sort((a: any, b: any) => {
            const freqA = frequentExerciseIds.get(a.id) || 0;
            const freqB = frequentExerciseIds.get(b.id) || 0;
            
            // Frequently used exercises first (higher count = earlier)
            if (freqA !== freqB) return freqB - freqA;
            
            // Then by tier
            const tierA = tierRank[a.hypertrophy_tier || 'C'] ?? 3;
            const tierB = tierRank[b.hypertrophy_tier || 'C'] ?? 3;
            if (tierA !== tierB) return tierA - tierB;
            
            // Then alphabetically
            return (a.name || '').localeCompare(b.name || '');
          });
          setExercises(sorted);
        }
        setIsLoading(false);
      };
      fetchExercises();
    }
  }, [step, selectedMuscles, frequentExerciseIds, selectedLocationId]);

  const toggleMuscle = (muscle: string) => {
    // Manual muscle selection means the user opted out of the AI flow
    setAwaitingAiTime(false);
    setSelectedMuscles((prev) =>
      prev.includes(muscle)
        ? prev.filter((m) => m !== muscle)
        : [...prev, muscle]
    );
  };

  const toggleExercise = (exerciseId: string) => {
    setSelectedExercises((prev) =>
      prev.includes(exerciseId)
        ? prev.filter((id) => id !== exerciseId)
        : [...prev, exerciseId]
    );
  };

  const toggleMuscleExpanded = (muscle: string) => {
    setExpandedMuscles((prev) => {
      const next = new Set(prev);
      if (next.has(muscle)) {
        next.delete(muscle);
      } else {
        next.add(muscle);
      }
      return next;
    });
  };

  const openCustomExerciseModal = (muscle: string) => {
    setCustomExerciseForm({
      name: exerciseSearch,
      muscle,
      mechanic: 'compound',
      equipmentRequired: [],
      secondaryMuscles: [],
      formCues: [],
      commonMistakes: [],
    });
    setCustomExerciseError(null);
    setShowAdvancedFields(false);
    setShowCustomExerciseModal(true);
  };

  const createCustomExercise = async () => {
    if (!customExerciseForm.name.trim()) {
      setCustomExerciseError('Please enter an exercise name');
      return;
    }

    setIsCreatingCustom(true);
    setCustomExerciseError(null);

    try {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user) {
        setCustomExerciseError('You must be logged in');
        return;
      }

      // Create the custom exercise
      const { data: newExercise, error: createError } = await supabase
        .from('exercises')
        .insert({
          name: customExerciseForm.name.trim(),
          primary_muscle: customExerciseForm.muscle,
          mechanic: customExerciseForm.mechanic,
          movement_pattern: customExerciseForm.mechanic === 'compound' ? 'compound' : 'isolation',
          is_custom: true,
          created_by: user.id,
        })
        .select('id, name, primary_muscle, mechanic')
        .single();

      if (createError) {
        if (createError.code === '23505') {
          setCustomExerciseError('An exercise with this name already exists');
        } else {
          setCustomExerciseError('Failed to create exercise. Please try again.');
        }
        return;
      }

      if (newExercise) {
        // Add to exercises list
        setExercises(prev => [...prev, newExercise as Exercise]);
        // Auto-select the new exercise
        setSelectedExercises(prev => [...prev, newExercise.id]);
        // Close modal
        setShowCustomExerciseModal(false);
        setCustomExerciseForm({ 
          name: '', 
          muscle: '', 
          mechanic: 'compound',
          equipmentRequired: [],
          secondaryMuscles: [],
          formCues: [],
          commonMistakes: [],
        });
        setShowAdvancedFields(false);
      }
    } catch (err) {
      setCustomExerciseError('An error occurred. Please try again.');
    } finally {
      setIsCreatingCustom(false);
    }
  };

  const handleStartWorkout = async () => {
    setIsCreating(true);
    setError(null);

    try {
      const supabase = createUntypedClient();
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user) throw new Error('You must be logged in');

      // Fetch user's goal from profile
      // goal lives on users; user_profiles has no goal column.
      const { data: userProfile } = await supabase
        .from('users')
        .select('goal')
        .eq('id', user.id)
        .single();
      
      const userGoal: Goal = (userProfile?.goal as Goal) || 'maintain';

      // Create workout session (a manually-built session is user-authored,
      // same origin bucket as a blank workout)
      const { data: createdSessions, error: sessionError } = await insertWorkoutSessions(
        supabase,
        [
          {
            user_id: user.id,
            state: 'planned',
            planned_date: getLocalDateString(),
            completion_percent: 0,
            origin: 'empty' as const,
          },
        ]
      );

      const session = createdSessions?.[0];
      if (sessionError || !session) {
        throw (sessionError as Error | null) || new Error('Failed to create session');
      }

      // Track which muscle groups have had warmups
      const warmedUpMuscles = new Set<string>();

      // Create exercise blocks with warmup protocols (only for first exercise per muscle group)
      const exerciseBlocks = selectedExercises.map((exerciseId, index) => {
        const exercise = exercises.find(e => e.id === exerciseId);
        const isCompound = exercise?.mechanic === 'compound';
        const muscleGroup = exercise?.primary_muscle || '';
        
        // Generate warmup for first exercise of each muscle group (compound or isolation)
        const isFirstForMuscle = !warmedUpMuscles.has(muscleGroup);
        const shouldWarmup = isFirstForMuscle;

        if (shouldWarmup && muscleGroup) {
          warmedUpMuscles.add(muscleGroup);
        }

        // Generate warmup for first exercise of each muscle group
        const warmupSets = shouldWarmup ? generateWarmupProtocol({
          workingWeight: 60, // Default starting weight, user can adjust
          exercise: {
            id: exerciseId,
            name: exercise?.name || '',
            primaryMuscle: muscleGroup,
            secondaryMuscles: [],
            mechanic: exercise?.mechanic || 'compound',
            defaultRepRange: [8, 12],
            defaultRir: 2,
            minWeightIncrementKg: 2.5,
            formCues: [],
            commonMistakes: [],
            setupNote: '',
            movementPattern: '',
            equipmentRequired: exercise?.equipment_required || [],
          },
          isFirstExercise: index === 0, // First exercise overall gets general warmup
        }) : [];

        // Scale sets based on workout duration (60 min = full sets, 30 min =
        // ~50%) — the same helper the on-screen duration estimate uses.
        const scaledSets = plannedSetsFor(isCompound, workoutDuration);

        return {
          workout_session_id: session.id,
          exercise_id: exerciseId,
          order: index + 1,
          target_sets: scaledSets,
          target_rep_range: isCompound ? [6, 10] : [10, 15], // Lower reps for compounds
          target_rir: 2,
          target_weight_kg: 0, // Will be set during workout
          target_rest_seconds: getRestPeriod(isCompound, userGoal, muscleGroup as MuscleGroup),
          suggestion_reason: 'Selected by user',
          warmup_protocol: { sets: warmupSets },
        };
      });

      const { error: blocksError } = await supabase
        .from('exercise_blocks')
        .insert(exerciseBlocks);

      if (blocksError) throw blocksError;

      // Navigate to the workout - skip loading screen on destination (already saw one)
      router.replace(`/dashboard/workout/${session.id}?fromCreate=true`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workout');
      setIsCreating(false);
    }
  };

  // Group exercises by muscle, filtered by search term
  const exercisesByMuscle = selectedMuscles.reduce((acc, muscle) => {
    const muscleExercises = exercises.filter((e) => muscleMatchesGroup(e.primary_muscle, muscle));
    // Apply search filter if search term exists
    if (exerciseSearch.trim()) {
      const searchLower = exerciseSearch.toLowerCase().trim();
      acc[muscle] = muscleExercises.filter((e) => 
        e.name.toLowerCase().includes(searchLower)
      );
    } else {
      acc[muscle] = muscleExercises;
    }
    return acc;
  }, {} as Record<string, Exercise[]>);
  
  // Count total filtered exercises
  const totalFilteredExercises = Object.values(exercisesByMuscle).reduce(
    (sum, exs) => sum + exs.length, 0
  );

  // Redirecting an old ?template=<uuid> link to its template — don't flash the
  // muscle picker (titled with a raw uuid) on the way there.
  if (staleTemplateId) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <LoadingAnimation />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-title font-bold text-ink">
          {templateName ? `${templateName} Workout` : 'New workout'}
        </h1>
        <p className="text-ink-2 mt-1">
          {step === 1 
            ? 'Select muscle groups to train' 
            : templateName 
              ? `Choose exercises for your ${templateName.toLowerCase()} workout`
              : 'Choose your exercises'
          }
        </p>
      </div>

      {/* Progress indicator - hide if starting from template */}
      {!templateName && (
        <div className="flex gap-2">
          <div className={`flex-1 h-1 rounded-full ${step >= 1 ? 'bg-action' : 'bg-sep'}`} />
          <div className={`flex-1 h-1 rounded-full ${step >= 2 ? 'bg-action' : 'bg-sep'}`} />
        </div>
      )}

      {error && (
        <div className="p-4 bg-status-bad/10 border border-status-bad/20 rounded-lg text-status-bad text-subhead">
          {error}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          {/* Time and Location Selection */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2">
                <svg className="w-5 h-5 text-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Workout setup
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Time Selection */}
              <div>
                <label className="block text-subhead font-medium text-ink mb-3">
                  How much time do you have?
                </label>
                {awaitingAiTime && (
                  <p className="text-subhead text-action bg-action/10 border border-action/20 rounded-lg px-3 py-2 mb-3">
                    Pick a time and we&apos;ll generate your workout
                  </p>
                )}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[20, 30, 45, 60, 75, 90].map((mins) => (
                  <button
                    key={mins}
                    onClick={() => {
                      setWorkoutDuration(mins);
                      if (awaitingAiTime && !isSuggesting) {
                        setAwaitingAiTime(false);
                        suggestExercises(mins);
                      }
                    }}
                    className={`p-3 rounded-lg text-center transition-all ${
                      workoutDuration === mins
                        ? 'bg-action/20 border-2 border-action text-action'
                        : awaitingAiTime
                        ? 'bg-fill border-2 border-action/40 text-ink-2 hover:bg-sep hover:border-action'
                        : 'bg-fill border-2 border-transparent text-ink-2 hover:bg-sep'
                    }`}
                  >
                    <div className="font-semibold">{mins}</div>
                    <div className="text-caption text-ink-3">min</div>
                  </button>
                ))}
              </div>
              <p className="text-caption text-ink-3 mt-2 text-center">
                {workoutDuration <= 25 
                  ? 'Quick mode: Only S & A-tier exercises'
                  : workoutDuration <= 45 
                  ? 'Time-efficient: Focused on key compounds'
                  : 'Full workout: Complete volume for optimal growth'}
              </p>
              </div>

              {/* Location Selection */}
              {!isLoadingLocations && (
                <div>
                  <label className="block text-subhead font-medium text-ink mb-3">
                    Gym location
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {gymLocations.map((location) => (
                      <button
                        key={location.id}
                        onClick={() => setSelectedLocationId(location.id)}
                        className={`px-4 py-2 rounded-lg text-subhead font-medium transition-colors ${
                          selectedLocationId === location.id
                            ? 'bg-action text-on-action'
                            : 'bg-fill text-ink-2 hover:bg-sep'
                        }`}
                      >
                        {location.name}
                        {location.is_default && selectedLocationId !== location.id && (
                          <span className="ml-1 text-caption opacity-75">(Default)</span>
                        )}
                      </button>
                    ))}
                    {!isAddingLocation && (
                      <button
                        onClick={() => setIsAddingLocation(true)}
                        className="px-4 py-2 rounded-lg text-subhead font-medium border border-dashed border-sep text-ink-2 hover:border-ink-3 hover:text-ink transition-colors"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                  {isAddingLocation && (
                    <div className="flex gap-2 mt-2">
                      <input
                        type="text"
                        value={newLocationName}
                        onChange={(e) => setNewLocationName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddLocation();
                          if (e.key === 'Escape') {
                            setIsAddingLocation(false);
                            setNewLocationName('');
                          }
                        }}
                        placeholder="Location name (e.g. Hotel Gym)"
                        autoFocus
                        className="flex-1 px-3 py-2 rounded-lg bg-fill border border-sep text-subhead text-ink placeholder-ink-3 focus:outline-none focus:border-action"
                      />
                      <button
                        onClick={handleAddLocation}
                        disabled={!newLocationName.trim() || isSavingLocation}
                        className="px-4 py-2 rounded-lg text-subhead font-medium bg-action text-on-action hover:bg-action disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isSavingLocation ? 'Saving...' : 'Save'}
                      </button>
                      <button
                        onClick={() => {
                          setIsAddingLocation(false);
                          setNewLocationName('');
                        }}
                        className="px-4 py-2 rounded-lg text-subhead font-medium bg-fill text-ink-2 hover:bg-sep transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  <p className="text-caption text-ink-3 mt-2">
                    Exercises will be filtered based on equipment available at this location.
                    Set up equipment for each location in{' '}
                    <Link href="/dashboard/settings" className="text-action hover:underline">
                      Settings
                    </Link>
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* AI Suggestion Card */}
          <Card className="border-2 border-dashed border-action/30 bg-action/5 ">
            <CardContent className="p-5">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-action/20 flex items-center justify-center flex-shrink-0">
                  <svg className="w-6 h-6 text-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                  </svg>
                </div>
                <div className="flex-1 text-center sm:text-left">
                  <h3 className="font-semibold text-ink">Not sure what to train?</h3>
                  <p className="text-subhead text-ink-2 mt-0.5">
                    We&apos;ll suggest muscles and exercises based on your recent history, goals, and {selectedLocationId && gymLocations.find((l: { id: string; name: string; is_default: boolean }) => l.id === selectedLocationId) ? `equipment at ${gymLocations.find((l: { id: string; name: string; is_default: boolean }) => l.id === selectedLocationId)?.name}` : 'available equipment'}
                  </p>
                </div>
                <Button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setAwaitingAiTime(false);
                    suggestExercises();
                  }}
                  isLoading={isSuggesting}
                  disabled={isSuggesting}
                  className="whitespace-nowrap"
                >
                  <svg className="w-4 h-4 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  Suggest workout
                </Button>
              </div>
              
              {/* Show suggestions if available */}
              {suggestions && (
                <div className="mt-4 pt-4 border-t border-action/20">
                  <p className="text-subhead text-action font-medium mb-2">Suggested:</p>
                  <p className="text-subhead text-ink-2">{suggestions.reason}</p>
                  {suggestions.muscles.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="text-caption text-ink-3">Muscles:</span>
                      {suggestions.muscles.map((muscle) => (
                        <span key={muscle} className="px-2 py-1 bg-action/20 text-action rounded text-caption">
                          {muscleDisplayName(muscle)}
                        </span>
                      ))}
                    </div>
                  )}
                  <Button
                    onClick={() => setStep(2)}
                    className="mt-3 w-full"
                    variant="outline"
                  >
                    Review & Choose Exercises →
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
          
          <Card>
            <CardHeader>
              <CardTitle>What are you training today?</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {MUSCLE_GROUPS.map((muscle) => {
                  const indicator = muscleIndicators.get(muscle);
                  const isSelected = selectedMuscles.includes(muscle);

                  // Determine recovery color
                  const getRecoveryColor = () => {
                    if (!indicator) return 'bg-sep';
                    if (indicator.recoveryPercent >= 100) return 'bg-status-ok';
                    if (indicator.recoveryPercent >= 70) return 'bg-status-warn';
                    return 'bg-status-bad';
                  };

                  // Determine volume indicator style
                  const getVolumeStyle = () => {
                    if (!indicator) return 'text-ink-3';
                    switch (indicator.volumeStatus) {
                      case 'below_mev': return 'text-action'; // Needs more volume
                      case 'effective': return 'text-ink-2';
                      case 'optimal': return 'text-status-ok';
                      case 'approaching_mrv': return 'text-status-warn';
                      case 'exceeding_mrv': return 'text-status-bad';
                      default: return 'text-ink-3';
                    }
                  };

                  return (
                    <button
                      key={muscle}
                      onClick={() => toggleMuscle(muscle)}
                      className={`p-4 rounded-lg text-left transition-all capitalize relative ${
                        isSelected
                          ? 'bg-action/20 border-2 border-action text-action'
                          : 'bg-fill border-2 border-transparent text-ink-2 hover:bg-sep'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span>{muscle}</span>
                        {indicator && !isLoadingRecovery && (
                          <div
                            className={`w-2 h-2 rounded-full ${getRecoveryColor()}`}
                            title={`Recovery: ${indicator.statusText}`}
                          />
                        )}
                      </div>
                      {indicator && !isLoadingVolume && (
                        <div className={`text-caption mt-1 ${getVolumeStyle()}`}>
                          {indicator.totalSets}/{indicator.targetSets} sets
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Subtle legend */}
              <div className="flex items-center gap-4 mt-4 text-caption text-ink-3">
                <div className="flex items-center gap-1">
                  <div className="w-2 h-2 rounded-full bg-status-ok" />
                  <span>Recovered</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-2 h-2 rounded-full bg-status-warn" />
                  <span>Recovering</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-2 h-2 rounded-full bg-status-bad" />
                  <span>Fatigued</span>
                </div>
              </div>

              <div className="flex justify-between mt-6 pt-4 border-t border-sep">
                <Button variant="ghost" onClick={() => router.back()}>
                  Cancel
                </Button>
                <Button
                  onClick={() => setStep(2)}
                  disabled={selectedMuscles.length === 0}
                >
                  Next: Choose Exercises
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {/* Time-based recommendation */}
          <div className="p-3 bg-fill/50 border border-sep rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span className="text-subhead text-ink-2">
                <strong>{workoutDuration} min</strong> workout
              </span>
            </div>
            {/* Once anything is picked, the target gives way to the actual
                estimate for what's selected — that's the number the user is
                deciding against. */}
            {plannedDuration ? (
              <span className="text-subhead text-ink-2" data-testid="planned-duration-estimate">
                Estimated{' '}
                <strong
                  className={
                    plannedDuration.minutes > workoutDuration * 1.2
                      ? 'text-status-warn'
                      : 'text-ink'
                  }
                >
                  {plannedDuration.label}
                </strong>
                <span className="text-ink-3"> · {plannedDuration.totalSets} sets</span>
              </span>
            ) : (
              <span className="text-subhead text-ink-3">
                Recommended: <strong>{getExerciseRangeForTime(workoutDuration)}</strong> exercises
              </span>
            )}
          </div>
          
          {/* Over-budget warning, now driven by the time estimate itself
              rather than a raw exercise count — six isolations and six heavy
              compounds are not the same workout. */}
          {plannedDuration && plannedDuration.minutes > workoutDuration * 1.2 && (() => {
            const budget = getMaxExercisesForTime(workoutDuration, userGoal);
            const overBy = Math.max(1, selectedExercises.length - budget.total);
            return (
              <div className="p-3 bg-status-warn/10 border border-status-warn/20 rounded-lg flex items-center gap-2">
                <svg className="w-5 h-5 text-status-warn flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span className="text-subhead text-status-warn">
                  These {selectedExercises.length} exercises run about {plannedDuration.label}, past
                  your {workoutDuration} min target. Consider removing {overBy} exercise
                  {overBy > 1 ? 's' : ''} or shortening rest.
                </span>
              </div>
            );
          })()}

          {/* Show AI suggestion reason */}
          {suggestions && (
            <div className="p-4 bg-action/10 border border-action/20 rounded-lg">
              <div className="flex items-start gap-3">
                <svg className="w-5 h-5 text-action mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                <div className="flex-1">
                  <p className="font-medium text-action">AI suggestion</p>
                  <p className="text-subhead text-ink-2 mt-0.5">{suggestions.reason}</p>
                  
                  {/* Expandable detailed explanations */}
                  {suggestions.detailedExplanations && suggestions.detailedExplanations.length > 0 && (
                    <button
                      onClick={() => setShowExplanations(!showExplanations)}
                      className="mt-3 flex items-center gap-2 text-subhead text-action transition-colors"
                    >
                      <svg 
                        className={`w-4 h-4 transition-transform ${showExplanations ? 'rotate-180' : ''}`} 
                        fill="none" 
                        viewBox="0 0 24 24" 
                        stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                      {showExplanations ? 'Hide' : 'Show'} why these exercises were chosen
                    </button>
                  )}
                  
                  {showExplanations && (
                    <div className="mt-4 space-y-3 pt-3 border-t border-action/20">
                      {/* Exercise explanations */}
                      {suggestions.detailedExplanations && suggestions.detailedExplanations.map((item) => {
                        const exercise = exercises.find(e => e.id === item.exerciseId);
                        if (!exercise) return null;
                        
                        return (
                          <div key={item.exerciseId} className="bg-fill/50 rounded-lg p-3">
                            <p className="font-medium text-ink mb-1">{exercise.name}</p>
                            <p className="text-subhead text-ink-2">{item.explanation}</p>
                </div>
                        );
                      })}
                      
                      {/* Skipped muscles (recovery considerations) */}
                      {suggestions.skippedMuscles && suggestions.skippedMuscles.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-sep">
                          <p className="text-caption font-medium text-ink-3 mb-2">Muscles skipped (recovery)</p>
                          {suggestions.skippedMuscles.map((item, idx) => (
                            <div key={idx} className="text-subhead text-ink-2 mb-1">
                              <span className="font-medium text-ink-2">{muscleDisplayName(item.muscle)}</span>: {item.reason}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Exercise Variety Quick Selector */}
          <div className="p-3 bg-fill/50 border border-sep rounded-lg">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <svg className="w-4 h-4 text-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                <span className="text-subhead text-ink-2">Exercise variety</span>
              </div>
              <div className="flex gap-1">
                {(['low', 'medium', 'high'] as ExerciseVarietyLevel[]).map((level) => (
                  <button
                    key={level}
                    onClick={async () => {
                      setVarietyLevel(level);
                      if (currentUserId) {
                        await saveVarietyPreferences(currentUserId, { varietyLevel: level });
                      }
                    }}
                    className={`px-3 py-1 text-caption rounded-md transition-colors ${
                      varietyLevel === level
                        ? 'bg-action text-on-action'
                        : 'bg-sep text-ink-2 hover:bg-sep hover:text-ink'
                    }`}
                  >
                    {level === 'low' ? 'Consistent' : level === 'medium' ? 'Balanced' : 'High'}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-caption text-ink-3 mt-2">
              {VARIETY_LEVEL_DEFAULTS[varietyLevel].description}
            </p>
          </div>

          {/* Location Filter */}
          {gymLocations.length > 0 && (
            <div className="relative">
              <button
                onClick={() => setShowLocationDropdown(!showLocationDropdown)}
                className="w-full flex items-center justify-between px-4 py-3 bg-fill border border-sep rounded-lg text-ink hover:bg-sep transition-colors"
              >
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-ink-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  <span>
                    {selectedLocationId && selectedLocationId !== 'fallback'
                      ? gymLocations.find(l => l.id === selectedLocationId)?.name || 'Any location'
                      : 'Any location'}
                  </span>
                </div>
                <svg className={`w-4 h-4 text-ink-2 transition-transform ${showLocationDropdown ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {/* Location Dropdown Menu */}
              {showLocationDropdown && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-fill border border-sep rounded-lg shadow-xl z-10 max-h-64 overflow-y-auto">
                  <button
                    onClick={() => { setSelectedLocationId(null); setShowLocationDropdown(false); }}
                    className={`w-full text-left px-4 py-3 hover:bg-sep transition-colors flex items-center justify-between ${
                      !selectedLocationId || selectedLocationId === 'fallback' ? 'text-action' : 'text-ink'
                    }`}
                  >
                    <span>Any location</span>
                    {(!selectedLocationId || selectedLocationId === 'fallback') && (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>
                  {gymLocations.filter(l => l.id !== 'fallback').map(location => (
                    <button
                      key={location.id}
                      onClick={() => { setSelectedLocationId(location.id); setShowLocationDropdown(false); }}
                      className={`w-full text-left px-4 py-3 hover:bg-sep transition-colors flex items-center justify-between ${
                        selectedLocationId === location.id ? 'text-action' : 'text-ink'
                      }`}
                    >
                      <span>{location.name}</span>
                      {selectedLocationId === location.id && (
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Search bar */}
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <svg className="w-5 h-5 text-ink-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input
              type="text"
              placeholder="Search exercises..."
              value={exerciseSearch}
              onChange={(e) => setExerciseSearch(e.target.value)}
              className="w-full pl-10 pr-10 py-3 bg-fill border border-sep rounded-lg text-ink placeholder-ink-3 focus:outline-none focus:ring-2 focus:ring-action focus:border-transparent"
            />
            {exerciseSearch && (
              <button
                onClick={() => setExerciseSearch('')}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-ink-3 hover:text-ink-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
          </div>
          
          {/* Search results count */}
          {exerciseSearch && (
            <p className="text-subhead text-ink-2">
              {totalFilteredExercises} exercise{totalFilteredExercises !== 1 ? 's' : ''} found
              {totalFilteredExercises === 0 && (
                <span className="ml-1">— try a different search or <button onClick={() => setExerciseSearch('')} className="text-action hover:underline">clear filter</button></span>
              )}
            </p>
          )}
          
          {isLoading ? (
            <Card>
              <CardContent className="py-8 flex flex-col items-center justify-center">
                <LoadingAnimation type="random" size="md" />
                <p className="text-ink-2 mt-3">Loading exercises...</p>
              </CardContent>
            </Card>
          ) : (
            selectedMuscles.map((muscle) => {
              const muscleExercises = exercisesByMuscle[muscle] ?? [];
              // Searching shows all matches; otherwise cap at the top 10,
              // but keep selected exercises visible even past the cap
              const isExpanded = expandedMuscles.has(muscle) || Boolean(exerciseSearch.trim());
              const visibleExercises = isExpanded
                ? muscleExercises
                : muscleExercises.filter((e, i) => i < TOP_EXERCISES_SHOWN || selectedExercises.includes(e.id));
              const hiddenCount = muscleExercises.length - visibleExercises.length;
              const canCollapse = !exerciseSearch.trim() && expandedMuscles.has(muscle) && muscleExercises.length > TOP_EXERCISES_SHOWN;

              return (
              <Card key={muscle}>
                <CardHeader>
                  <CardTitle>{muscleDisplayName(muscle)}</CardTitle>
                </CardHeader>
                <CardContent>
                  {muscleExercises.length > 0 ? (
                    <div className="space-y-2">
                      {visibleExercises.map((exercise) => {
                        const usageCount = frequentExerciseIds.get(exercise.id) || 0;
                        const isFrequent = usageCount >= 2; // Show badge if used 2+ times
                        
                        return (
                          <button
                            key={exercise.id}
                            onClick={() => toggleExercise(exercise.id)}
                            className={`w-full flex items-center justify-between p-3 rounded-lg transition-all ${
                              selectedExercises.includes(exercise.id)
                                ? 'bg-action/20 border border-action/50'
                                : 'bg-fill border border-transparent hover:bg-sep'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div
                                className={`w-5 h-5 rounded border-2 flex items-center justify-center ${
                                  selectedExercises.includes(exercise.id)
                                    ? 'bg-action border-action'
                                    : 'border-sep'
                                }`}
                              >
                                {selectedExercises.includes(exercise.id) && (
                                  <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                  </svg>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-ink">{exercise.name}</span>
                                {isFrequent && (
                                  <span className="text-caption text-status-warn" title={`Used ${usageCount} times recently`}>
                                    <IconStarFilled size={14} aria-hidden="true" />
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex gap-1.5">
                              {exercise.hypertrophy_tier && ['S', 'A'].includes(exercise.hypertrophy_tier) && (
                                <Badge 
                                  variant="success" 
                                  size="sm"
                                  className="font-semibold"
                                >
                                  {exercise.hypertrophy_tier}-tier
                                </Badge>
                              )}
                              <Badge variant={exercise.mechanic === 'compound' ? 'info' : 'default'} size="sm">
                                {exercise.mechanic}
                              </Badge>
                            </div>
                          </button>
                        );
                      })}

                      {hiddenCount > 0 && (
                        <button
                          onClick={() => toggleMuscleExpanded(muscle)}
                          className="w-full p-2.5 rounded-lg text-subhead text-action hover:bg-fill transition-all flex items-center justify-center gap-1.5"
                        >
                          Show {hiddenCount} more exercise{hiddenCount !== 1 ? 's' : ''}
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                      )}
                      {canCollapse && (
                        <button
                          onClick={() => toggleMuscleExpanded(muscle)}
                          className="w-full p-2.5 rounded-lg text-subhead text-ink-2 hover:bg-fill transition-all flex items-center justify-center gap-1.5"
                        >
                          Show less
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                          </svg>
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="text-ink-3 text-center py-4">
                      No exercises found for this muscle group
                    </p>
                  )}
                  
                  {/* Add Custom Exercise Button */}
                  <button
                    onClick={() => openCustomExerciseModal(muscle)}
                    className="w-full mt-3 p-3 rounded-lg border-2 border-dashed border-sep text-ink-2 hover:border-action hover:text-action transition-all flex items-center justify-center gap-2"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Add custom exercise
                  </button>
                </CardContent>
              </Card>
              );
            })
          )}

        </div>
      )}

      {/* Floating Start Workout Button */}
      {step === 2 && selectedExercises.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-1.5">
          {/* Keeps the running estimate in view while scrolling the exercise
              list — the recommendation bar at the top is long gone by then. */}
          {plannedDuration && (
            <span
              className="px-2.5 py-1 rounded-full bg-card/90 border border-sep text-caption text-ink-2 shadow-lg"
              data-testid="planned-duration-pill"
            >
              ~{plannedDuration.label} · {plannedDuration.totalSets} sets
            </span>
          )}
          <Button
            onClick={handleStartWorkout}
            disabled={isCreating}
            isLoading={isCreating}
            className="shadow-lg shadow-action/25 px-6 py-3 text-body"
          >
            <svg className="w-5 h-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Start Workout ({selectedExercises.length})
          </Button>
        </div>
      )}

      {/* Custom Exercise Modal */}
      {showCustomExerciseModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
          style={{
            // Re-center above the on-screen keyboard; safe-area stays additive.
            paddingBottom: `calc(env(safe-area-inset-bottom, 0px) + ${customExerciseKbInset}px)`,
          }}
        >
          <div
            ref={customExerciseModalRef}
            className="bg-card rounded-card p-6 max-w-md w-full mx-4 shadow-xl overflow-y-auto"
            style={{ maxHeight: `calc(100vh - 2rem - ${customExerciseKbInset}px)` }}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-headline font-bold text-ink">Add custom exercise</h3>
              <button
                onClick={() => setShowCustomExerciseModal(false)}
                className="text-ink-2 hover:text-ink"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-subhead font-medium text-ink-2 mb-1">
                  Exercise name
                </label>
                <Input
                  value={customExerciseForm.name}
                  onChange={(e) => setCustomExerciseForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g., Cable Lateral Raise"
                  autoFocus
                />
              </div>

              <div>
                {/* Groups plus their fine heads. The splitting coarse groups
                    (chest/back/shoulders) are absent by design — the insert
                    action rejects them as a primary (validateExercisePrimary),
                    so offering one here would only fail at save. */}
                <Select
                  label="Muscle group"
                  value={customExerciseForm.muscle}
                  onChange={(e) => setCustomExerciseForm(prev => ({ ...prev, muscle: e.target.value }))}
                  options={PRECISE_MUSCLE_GROUP_OPTIONS}
                />
              </div>

              <div>
                <label className="block text-subhead font-medium text-ink-2 mb-1">
                  Exercise type
                </label>
                <div className="flex gap-3">
                  <button
                    onClick={() => setCustomExerciseForm(prev => ({ ...prev, mechanic: 'compound' }))}
                    className={`flex-1 p-3 rounded-lg border-2 transition-all ${
                      customExerciseForm.mechanic === 'compound'
                        ? 'border-action bg-action/20 text-action'
                        : 'border-sep text-ink-2 hover:border-ink-3'
                    }`}
                  >
                    <div className="font-medium">Compound</div>
                    <div className="text-caption opacity-70">Multi-joint movement</div>
                  </button>
                  <button
                    onClick={() => setCustomExerciseForm(prev => ({ ...prev, mechanic: 'isolation' }))}
                    className={`flex-1 p-3 rounded-lg border-2 transition-all ${
                      customExerciseForm.mechanic === 'isolation'
                        ? 'border-action bg-action/20 text-action'
                        : 'border-sep text-ink-2 hover:border-ink-3'
                    }`}
                  >
                    <div className="font-medium">Isolation</div>
                    <div className="text-caption opacity-70">Single-joint movement</div>
                  </button>
                </div>
              </div>

              {/* Advanced Fields Toggle */}
              <div className="pt-2 border-t border-sep">
                <button
                  type="button"
                  onClick={() => setShowAdvancedFields(!showAdvancedFields)}
                  className="flex items-center justify-between w-full text-subhead text-ink-2 hover:text-ink transition-colors"
                >
                  <span>Advanced fields</span>
                  <svg 
                    className={`w-4 h-4 transition-transform ${showAdvancedFields ? 'rotate-180' : ''}`}
                    fill="none" 
                    viewBox="0 0 24 24" 
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              </div>

              {/* Advanced Fields */}
              {showAdvancedFields && (
                <div className="space-y-4 pt-2 border-t border-sep">
                  {/* Equipment Required (Multi-select) */}
                  <div>
                    <label className="block text-subhead font-medium text-ink-2 mb-2">
                      Equipment Required (select all that apply)
                    </label>
                    <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2 bg-fill/50 rounded-lg">
                      {equipmentTypes.map((eq) => (
                        <label
                          key={eq.id}
                          className="flex items-center gap-2 p-2 rounded hover:bg-sep/50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={customExerciseForm.equipmentRequired.includes(eq.name.toLowerCase())}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setCustomExerciseForm(prev => ({
                                  ...prev,
                                  equipmentRequired: [...prev.equipmentRequired, eq.name.toLowerCase()]
                                }));
                              } else {
                                setCustomExerciseForm(prev => ({
                                  ...prev,
                                  equipmentRequired: prev.equipmentRequired.filter(e => e !== eq.name.toLowerCase())
                                }));
                              }
                            }}
                            className="w-4 h-4 text-action bg-sep border-sep rounded focus:ring-action"
                          />
                          <span className="text-subhead text-ink-2">{eq.name}</span>
                        </label>
                      ))}
                    </div>
                    {customExerciseForm.equipmentRequired.length > 0 && (
                      <p className="text-caption text-ink-3 mt-1">
                        Selected: {customExerciseForm.equipmentRequired.join(', ')}
                      </p>
                    )}
                  </div>

                  {/* Secondary Muscles */}
                  <div>
                    <label className="block text-subhead font-medium text-ink-2 mb-2">
                      Secondary muscles
                    </label>
                    <div className="grid grid-cols-3 gap-2 max-h-32 overflow-y-auto p-2 bg-fill/50 rounded-lg">
                      {ALL_MUSCLE_TAG_OPTIONS.filter(o => o.value !== customExerciseForm.muscle).map((option) => (
                        <label
                          key={option.value}
                          className="flex items-center gap-2 p-1.5 rounded hover:bg-sep/50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={customExerciseForm.secondaryMuscles.includes(option.value)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setCustomExerciseForm(prev => ({
                                  ...prev,
                                  secondaryMuscles: [...prev.secondaryMuscles, option.value]
                                }));
                              } else {
                                setCustomExerciseForm(prev => ({
                                  ...prev,
                                  secondaryMuscles: prev.secondaryMuscles.filter(m => m !== option.value)
                                }));
                              }
                            }}
                            className="w-4 h-4 text-action bg-sep border-sep rounded focus:ring-action"
                          />
                          <span className="text-caption text-ink-2">{option.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Movement Pattern */}
                  <div>
                    <Select
                      label="Movement pattern"
                      value={customExerciseForm.movementPattern || ''}
                      onChange={(e) => setCustomExerciseForm(prev => ({ ...prev, movementPattern: e.target.value }))}
                      options={[
                        { value: 'horizontal_push', label: 'Horizontal Push' },
                        { value: 'horizontal_pull', label: 'Horizontal Pull' },
                        { value: 'vertical_push', label: 'Vertical Push' },
                        { value: 'vertical_pull', label: 'Vertical Pull' },
                        { value: 'squat', label: 'Squat' },
                        { value: 'hip_hinge', label: 'Hip Hinge' },
                        { value: 'lunge', label: 'Lunge' },
                        { value: 'isolation', label: 'Isolation' },
                      ]}
                      placeholder="Select movement pattern (optional)"
                    />
                  </div>

                  {/* Hypertrophy Tier */}
                  <div>
                    <Select
                      label="Hypertrophy tier"
                      value={customExerciseForm.hypertrophyTier || ''}
                      onChange={(e) => setCustomExerciseForm(prev => ({ ...prev, hypertrophyTier: e.target.value as any }))}
                      options={[
                        { value: 'S', label: 'S (Best)' },
                        { value: 'A', label: 'A' },
                        { value: 'B', label: 'B' },
                        { value: 'C', label: 'C' },
                        { value: 'D', label: 'D' },
                        { value: 'F', label: 'F (Worst)' },
                      ]}
                      placeholder="Select tier (optional)"
                    />
                  </div>

                  {/* Rep Range */}
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      label="Default Rep Range (Min)"
                      type="number"
                      value={customExerciseForm.defaultRepRangeMin?.toString() || ''}
                      onChange={(e) => setCustomExerciseForm(prev => ({ 
                        ...prev, 
                        defaultRepRangeMin: e.target.value ? parseInt(e.target.value) : undefined 
                      }))}
                      placeholder="8"
                    />
                    <Input
                      label="Default Rep Range (Max)"
                      type="number"
                      value={customExerciseForm.defaultRepRangeMax?.toString() || ''}
                      onChange={(e) => setCustomExerciseForm(prev => ({ 
                        ...prev, 
                        defaultRepRangeMax: e.target.value ? parseInt(e.target.value) : undefined 
                      }))}
                      placeholder="12"
                    />
                  </div>

                  {/* Default RIR */}
                  <Input
                    label="Default RIR (Reps In Reserve)"
                    type="number"
                    value={customExerciseForm.defaultRir?.toString() || ''}
                    onChange={(e) => setCustomExerciseForm(prev => ({ 
                      ...prev, 
                      defaultRir: e.target.value ? parseInt(e.target.value) : undefined 
                    }))}
                    placeholder="2"
                  />

                  {/* Setup Note */}
                  <div>
                    <label className="block text-subhead font-medium text-ink-2 mb-1">
                      Setup note
                    </label>
                    <textarea
                      value={customExerciseForm.setupNote || ''}
                      onChange={(e) => setCustomExerciseForm(prev => ({ ...prev, setupNote: e.target.value }))}
                      placeholder="Instructions for setting up the exercise..."
                      className="w-full px-3 py-2 bg-fill border border-sep rounded-lg text-ink placeholder-ink-3 focus:outline-none focus:ring-2 focus:ring-action focus:border-transparent resize-none"
                      rows={2}
                    />
                  </div>
                </div>
              )}

              {customExerciseError && (
                <div className="p-3 bg-status-bad/10 border border-status-bad/20 rounded-lg text-status-bad text-subhead">
                  {customExerciseError}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <Button
                  variant="ghost"
                  onClick={() => setShowCustomExerciseModal(false)}
                  className="flex-1"
                >
                  Cancel
                </Button>
                <Button
                  onClick={createCustomExercise}
                  isLoading={isCreatingCustom}
                  disabled={!customExerciseForm.name.trim()}
                  className="flex-1"
                >
                  Add exercise
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function NewWorkoutPage() {
  useDocumentTitle('New Workout');
  return (
    <Suspense fallback={
      <div className="flex flex-col items-center justify-center min-h-[400px]">
        <LoadingAnimation type="random" size="lg" />
        <p className="mt-4 text-ink-2">Setting up your workout...</p>
      </div>
    }>
      <NewWorkoutContent />
    </Suspense>
  );
}
