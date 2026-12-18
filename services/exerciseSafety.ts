/**
 * Exercise Failure Safety Tiers
 *
 * Classifies exercises by how safe it is to push to failure.
 * This is separate from injury-based safety (lib/training/exercise-safety.ts).
 *
 * Pure functions - no database calls.
 */

// ============================================
// TYPES
// ============================================

/**
 * Safety tier for pushing to failure
 * - push_freely: Safe to fail (machines, cables, isolation)
 * - push_cautiously: Moderate risk (dumbbells, lunges, supported rows)
 * - protect: High injury risk at failure (heavy barbell compounds)
 */
export type FailureSafetyTier = 'push_freely' | 'push_cautiously' | 'protect';

/**
 * What the tier functions classify: a bare exercise name (legacy callers) or
 * the exercise itself. Pass the exercise wherever you have it — the name alone
 * cannot tell a "Dual Axis Overhead Press" machine from a barbell press.
 *
 * Only exercise properties belong here, never the user profile (see the
 * Enhanced Athlete Mode invariant below).
 */
export type ExerciseSafetyInput =
  | string
  | {
      name: string;
      /** exercises.equipment — the single implement the exercise is recorded on. */
      equipment?: string | null;
      /** exercises.equipment_class (normalized; see services/equipmentClass.ts). */
      equipmentClass?: string | null;
      /** snake_case alias so raw DB rows pass straight in. */
      equipment_class?: string | null;
      /** exercises.mechanic — decides dumbbell isolation vs compound. */
      mechanic?: string | null;
    };

/**
 * Display information for a safety tier
 */
export interface TierDisplayInfo {
  label: string;
  color: 'green' | 'yellow' | 'red';
  shortLabel: string;
  description: string;
  emoji: string;
}

// ============================================
// PATTERN MATCHING
// ============================================

/** Exercises where failure is dangerous - heavy barbells with no escape */
const PROTECT_PATTERNS = [
  'barbell bench', 'bb bench', 'bench press', 'flat bench',
  'barbell squat', 'bb squat', 'back squat', 'front squat',
  'deadlift', 'conventional deadlift', 'sumo deadlift',
  'barbell row', 'bb row', 'bent over row', 'pendlay row',
  'overhead press', 'ohp', 'military press', 'barbell press',
  'standing press', 'strict press',
  'good morning', // Loaded spinal flexion
];

/**
 * Hinge / unilateral variants that carry a protect word ("deadlift") but are
 * trained at submaximal loads. Checked BEFORE the protect list so
 * "Romanian Deadlift" is cautious, not a max-effort pull.
 */
const CAUTIOUS_VARIANT_PATTERNS = [
  'romanian', 'rdl', 'stiff leg', 'stiff-leg',
  'single leg', 'single-leg',
];

/** Free weights that can be dropped — never "no escape" protect lifts. */
const DROPPABLE_PATTERNS = ['dumbbell', 'db ', 'kettlebell', 'kb '];

/**
 * Isolation words. A droppable-implement isolation lift ("Dumbbell Curl")
 * is safe to fail, like "Hammer Curl" already was. Only consulted when the
 * exercise does not carry a mechanic of its own.
 */
const ISOLATION_PATTERNS = [
  'curl', 'fly', 'flye', 'kickback', 'raise', 'shrug', 'side bend',
  'tricep extension', 'triceps extension', 'wrist',
];

/** Exercises with moderate risk - free weights that can be dropped or controlled */
const CAUTIOUS_PATTERNS = [
  'dumbbell', 'db ',
  'lunge', 'split squat', 'step up', 'step-up',
  'romanian', 'rdl', 'stiff leg',
  'hip thrust', // Heavy but supported
  'bulgarian',
  'goblet',
  'kettlebell', 'kb ',
  'single leg', 'single-leg',
];

/** Patterns that indicate machine/cable work - always safe */
const SAFE_PATTERNS = [
  'machine', 'cable', 'smith', 'hack squat',
  'leg press', 'leg extension', 'leg curl',
  'chest fly', 'pec deck', 'pec fly',
  'lat pulldown', 'pulldown', 'row machine',
  'seated row', 'chest press machine',
  'shoulder press machine',
  'assisted', // Assisted pull-ups, dips, etc.
];

/**
 * Recorded equipment values where the machine (or rack) takes the load at
 * failure. Matches both exercises.equipment and exercises.equipment_class.
 */
const SAFE_EQUIPMENT = new Set([
  'machine', 'cable', 'smith',
  'machine_plate_loaded', 'machine_pin_loaded',
]);

function exerciseNameOf(input: ExerciseSafetyInput): string {
  return typeof input === 'string' ? input : input.name;
}

const DROPPABLE_EQUIPMENT = new Set(['dumbbell', 'kettlebell']);

function recordedEquipment(input: ExerciseSafetyInput): string[] {
  if (typeof input === 'string') return [];
  return [input.equipment, input.equipmentClass, input.equipment_class]
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim().toLowerCase());
}

/** True when the exercise's recorded equipment says a machine/cable/Smith. */
function hasSafeEquipment(input: ExerciseSafetyInput): boolean {
  return recordedEquipment(input).some((v) => SAFE_EQUIPMENT.has(v));
}

/** Isolation by the exercise's own mechanic, else by name. */
function isIsolation(input: ExerciseSafetyInput, lowerName: string): boolean {
  const mechanic = typeof input === 'string' ? null : input.mechanic?.toLowerCase();
  if (mechanic === 'isolation') return true;
  if (mechanic === 'compound') return false;
  return ISOLATION_PATTERNS.some((p) => lowerName.includes(p));
}

// ============================================
// CORE FUNCTIONS
// ============================================
//
// SAFETY INVARIANT — Enhanced Athlete Mode:
// Nothing in this module reads (or may ever read) enhancedAthleteMode.
// PEDs accelerate MUSCULAR recovery; tendon and ligament adaptation runs on
// its own, much slower timeline regardless of enhancement. The safety tiers,
// RIR floors, and AMRAP frequency limits below exist to protect connective
// tissue and therefore stay at natural-athlete values even when the user's
// volume landmarks and fatigue constants are scaled up. Signatures here take
// only the exercise, never the user profile — keep it that way so the
// invariant is structural, not a convention. Guarded by a unit test
// (exerciseSafety.test.ts: cap output identical with mode on/off).

/**
 * Determine the failure safety tier for an exercise
 * Used to decide RIR floors and AMRAP eligibility
 */
export function getFailureSafetyTier(exercise: ExerciseSafetyInput): FailureSafetyTier {
  // Recorded equipment beats the name: a machine whose name reads like a
  // barbell lift ("Dual Axis Overhead Press") is still a machine.
  if (hasSafeEquipment(exercise)) {
    return 'push_freely';
  }

  const lowerName = exerciseNameOf(exercise).toLowerCase();

  // Check safe patterns first (machine overrides other patterns)
  if (SAFE_PATTERNS.some(p => lowerName.includes(p))) {
    return 'push_freely';
  }

  // Droppable implements (dumbbell / kettlebell, by recorded equipment or
  // name) are never "no escape" lifts: isolation is safe to fail, compounds
  // are cautious — even when the name also reads "bench press".
  const droppable =
    recordedEquipment(exercise).some((v) => DROPPABLE_EQUIPMENT.has(v)) ||
    DROPPABLE_PATTERNS.some(p => lowerName.includes(p));
  if (droppable) {
    return isIsolation(exercise, lowerName) ? 'push_freely' : 'push_cautiously';
  }

  // Submaximal hinge / unilateral variants before the protect list.
  if (CAUTIOUS_VARIANT_PATTERNS.some(p => lowerName.includes(p))) {
    return 'push_cautiously';
  }

  // Check protect patterns (dangerous barbell compounds)
  if (PROTECT_PATTERNS.some(p => lowerName.includes(p))) {
    return 'protect';
  }

  // Check cautious patterns (free weights, lunges, etc.)
  if (CAUTIOUS_PATTERNS.some(p => lowerName.includes(p))) {
    return 'push_cautiously';
  }

  // Default to push_freely for anything else (isolation, bodyweight, etc.)
  return 'push_freely';
}

/**
 * Get the minimum RIR (Reps In Reserve) floor for an exercise
 * This is the lowest RIR that should be prescribed for safety
 */
export function getRIRFloor(exercise: ExerciseSafetyInput): number {
  const tier = getFailureSafetyTier(exercise);
  switch (tier) {
    case 'protect':
      return 2; // Never go below RIR 2 on heavy barbell compounds
    case 'push_cautiously':
      return 1; // Keep at least 1 rep in reserve
    case 'push_freely':
      return 0; // Can go to true failure
  }
}

/**
 * Get display information for a safety tier
 */
export function getTierDisplayInfo(tier: FailureSafetyTier): TierDisplayInfo {
  switch (tier) {
    case 'push_freely':
      return {
        label: 'Safe to Fail',
        shortLabel: 'Safe',
        color: 'green',
        emoji: '🟢',
        description: 'Machine and isolation exercises. Safe to push to true failure - this is how we learn your limits.',
      };
    case 'push_cautiously':
      return {
        label: 'Moderate Risk',
        shortLabel: 'Caution',
        color: 'yellow',
        emoji: '🟡',
        description: 'Free weight compounds. Push hard but keep 1 rep in reserve. We\'ll test limits at the end of the training block.',
      };
    case 'protect':
      return {
        label: 'Protect',
        shortLabel: 'Protect',
        color: 'red',
        emoji: '🔴',
        description: 'Heavy barbell compounds. Stay at 2+ RIR minimum. The injury risk of failure far outweighs the benefit of that last rep.',
      };
  }
}

/**
 * Check if an exercise is eligible for AMRAP sets
 * Protected exercises should never be AMRAP unless at mesocycle end
 */
export function isAMRAPEligible(
  exercise: ExerciseSafetyInput,
  context: {
    isMesocycleEnd?: boolean;
    isReturnFromDeload?: boolean;
    hasRecentAMRAP?: boolean;
  } = {}
): boolean {
  const tier = getFailureSafetyTier(exercise);
  const { isMesocycleEnd = false, isReturnFromDeload = false, hasRecentAMRAP = false } = context;

  switch (tier) {
    case 'push_freely':
      // Safe exercises can AMRAP if no recent AMRAP
      return !hasRecentAMRAP;
    case 'push_cautiously':
      // Moderate risk - only at mesocycle end or return from deload
      return isMesocycleEnd || isReturnFromDeload;
    case 'protect':
      // Never AMRAP on protected exercises
      return false;
  }
}

/**
 * Get a warning message if the user is pushing too hard on a protected exercise
 */
export function getProtectWarning(
  exercise: ExerciseSafetyInput,
  reportedRIR: number
): string | null {
  const tier = getFailureSafetyTier(exercise);
  const exerciseName = exerciseNameOf(exercise);

  if (tier !== 'protect') return null;

  if (reportedRIR === 0) {
    return `Going to failure on ${exerciseName} significantly increases injury risk. A torn pec, blown disc, or dropped bar isn't worth that last rep. Stay at 2+ RIR on heavy barbell compounds.`;
  }

  if (reportedRIR === 1) {
    return `That was close to failure on ${exerciseName}. We recommend staying at 2+ RIR on heavy compounds to reduce injury risk.`;
  }

  return null;
}

/**
 * Get equipment-specific safety notes
 */
export function getEquipmentSafetyNote(equipment: string): string | null {
  const lowerEquipment = equipment.toLowerCase();

  if (lowerEquipment === 'barbell') {
    return 'Use safety pins/catches when training alone. Never bench or squat heavy without spotters or safeties.';
  }

  if (lowerEquipment === 'dumbbell') {
    return 'Can be dropped safely if you reach failure. Use controlled negatives.';
  }

  if (lowerEquipment === 'machine' || lowerEquipment === 'cable') {
    return 'Safe to push to failure. The machine catches the weight.';
  }

  return null;
}

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Check if an exercise name matches any patterns in a list
 */
export function matchesAnyPattern(
  exerciseName: string,
  patterns: string[]
): boolean {
  const lowerName = exerciseName.toLowerCase();
  return patterns.some(p => lowerName.includes(p));
}

/**
 * Get all exercises in a tier from a list
 */
export function filterByTier<T extends Exclude<ExerciseSafetyInput, string>>(
  exercises: T[],
  tier: FailureSafetyTier
): T[] {
  return exercises.filter(e => getFailureSafetyTier(e) === tier);
}
