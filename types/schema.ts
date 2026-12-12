// ============ ENUMS ============

/**
 * User's primary training goal
 * - bulk: gaining muscle/weight (caloric surplus)
 * - cut: losing fat (caloric deficit)
 * - maintenance: maintaining current composition (caloric maintenance)
 * - recomp: recomposition - gaining muscle while losing fat (at/near maintenance)
 */
export type Goal = 'bulk' | 'cut' | 'maintenance' | 'recomp';

/** User's training experience level */
export type Experience = 'novice' | 'intermediate' | 'advanced';

/** Exercise mechanic type - affects recovery and volume recommendations */
export type Mechanic = 'compound' | 'isolation';

/** Current state of a workout session */
export type SessionState = 'planned' | 'in_progress' | 'completed' | 'skipped' | 'auto_discarded';

/** Quality classification for a logged set based on RPE/RIR analysis */
export type SetQuality = 'junk' | 'effective' | 'stimulative' | 'excessive';

/** Form quality rating for a set */
export type FormRating = 'clean' | 'some_breakdown' | 'ugly';

/**
 * Reps in tank (RIR) values for user feedback
 * - 0: Maxed out / failure (RPE 10)
 * - 1: Hard, one more rep possible (RPE 9)
 * - 2: Moderate difficulty (RPE 8)
 * - 3: Some effort, a few reps left (RPE 7)
 * - 4: Easy, 4+ reps in reserve (RPE 6 or below)
 */
export type RepsInTank = 0 | 1 | 2 | 3 | 4;

/** Body parts for discomfort logging */
export type DiscomfortBodyPart =
  | 'lower_back'
  | 'upper_back'
  | 'neck'
  | 'left_shoulder'
  | 'right_shoulder'
  | 'shoulders'
  | 'left_elbow'
  | 'right_elbow'
  | 'elbows'
  | 'left_wrist'
  | 'right_wrist'
  | 'wrists'
  | 'left_knee'
  | 'right_knee'
  | 'knees'
  | 'left_hip'
  | 'right_hip'
  | 'hips'
  | 'other';

/**
 * Discomfort severity levels.
 * 'stop' = pain forced the user to stop the set/exercise — the strongest
 * signal; it also immediately softens that exercise's next-set suggestion.
 */
export type DiscomfortSeverity = 'twinge' | 'discomfort' | 'pain' | 'stop';

/**
 * Discomfort logged during a set
 */
export interface SetDiscomfort {
  /** Body part affected */
  bodyPart: DiscomfortBodyPart;
  /** Which side if applicable */
  side?: 'left' | 'right' | 'both';
  /** Severity of the discomfort */
  severity: DiscomfortSeverity;
  /** Optional notes about the discomfort */
  notes?: string;
}

/**
 * Structured feedback for a set - replaces passive RPE input
 */
export interface SetFeedback {
  /** Reps left in reserve (4 = "4+ Easy", 2 = "2-3 Good", 1 = "Hard", 0 = "Maxed Out") */
  repsInTank: RepsInTank;
  /** Form quality during the set */
  form: FormRating;
  /** Optional discomfort logged during the set */
  discomfort?: SetDiscomfort;
  /**
   * 'sensor' when repsInTank is the motion-capture prefill, logged without
   * the lifter touching a chip. Such a set is never a label for the
   * velocity → RIR fit (it would learn from its own output), and the
   * motion coach doesn't cross-check it against velocity. Absent = the
   * lifter's own pick or a legacy log. 'target' marks an untouched
   * prescription. Dropped whenever the RIR is edited.
   */
  rirSource?: 'sensor' | 'target';
  /**
   * What the app expected for this set when it was logged: reps at the
   * suggested load (components/workout/setPrediction). Display only — the
   * "You did 9 ✓" line and the accuracy tally; never read by the engine.
   * Absent when the set had no forecast (first time on a lift, timed,
   * ramp, rep-total) or predates the feature.
   */
  prediction?: { repCount: number; weightKg: number };
}

/** Type of progression applied to an exercise */
export type ProgressionType = 'load' | 'reps' | 'sets' | 'technique';

/** Volume status relative to user's landmarks */
export type VolumeStatus = 'below_mev' | 'effective' | 'optimal' | 'approaching_mrv' | 'exceeding_mrv';

/** Weight unit preference */
export type WeightUnit = 'kg' | 'lb';

/**
 * Length unit preference (height, tape measurements). Chosen separately from
 * WeightUnit; when unset it follows the weight unit (kg→cm, lb→in). See
 * lib/units/lengthUnits.
 */
export type LengthUnit = 'cm' | 'in';

/** Rating scale for subjective measures (1-5) */
export type Rating = 1 | 2 | 3 | 4 | 5;

/** Bodyweight entry source */
export type BodyweightSource = 'manual' | 'pre_workout';

/** Mesocycle state */
export type MesocycleState = 'planned' | 'active' | 'completed';

/** Equipment types available for training */
export type Equipment = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight' | 'kettlebell';

/**
 * Normalized per-exercise equipment class (exercises.equipment_class). Distinct
 * from `Equipment` (the coarse user-inventory enum) and from
 * `equipment_required` (free-text requirement tags): this is the single
 * implement an exercise IS, and the axis the exercise-picker equipment filter
 * runs on. Plate-loaded and pin/selectorized machines are kept SEPARATE on
 * purpose (load between them is not interchangeable). Derivation + matching
 * live in services/equipmentClass.ts.
 */
export type EquipmentClass =
  | 'barbell'
  | 'dumbbell'
  | 'kettlebell'
  | 'cable'
  | 'machine_plate_loaded'
  | 'machine_pin_loaded'
  | 'smith'
  | 'bodyweight'
  | 'band'
  | 'other';

/** Training split types */
export type Split = 'Full Body' | 'Upper/Lower' | 'PPL' | 'Arnold' | 'Bro Split';

/** Periodization models for mesocycle planning */
export type PeriodizationModel = 'linear' | 'daily_undulating' | 'weekly_undulating' | 'block';

/** Deload strategy types */
export type DeloadStrategy = 'proactive' | 'reactive' | 'none';

/** Exercise difficulty levels */
export type ExerciseDifficulty = 'beginner' | 'intermediate' | 'advanced';

/** Exercise type - determines if reps or duration is tracked */
export type ExerciseType = 'rep_based' | 'duration_based';

/** Fatigue rating (1 = low CNS demand, 3 = high) */
export type FatigueRating = 1 | 2 | 3;

/** Hypertrophy tier rating (S = best, F = worst) */
export type HypertrophyTier = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

/** Rating scale for hypertrophy metrics (1-5) */
export type HypertrophyRating = 1 | 2 | 3 | 4 | 5;

// ============ HYPERTROPHY SCORING ============

/**
 * Hypertrophy score for an exercise based on Jeff Nippard's methodology
 * Higher scores indicate better hypertrophy potential
 */
export interface HypertrophyScore {
  /** Overall tier ranking (S = best for hypertrophy, F = worst) */
  tier: HypertrophyTier;
  
  /** 
   * Stretch under load rating (1-5)
   * How well the exercise provides tension at the lengthened/stretched position
   * Higher = better for muscle growth (lengthened partials principle)
   */
  stretchUnderLoad: HypertrophyRating;
  
  /**
   * Resistance profile rating (1-5)
   * How smooth/consistent the resistance is throughout the range of motion
   * Higher = more even muscle tension (cables/machines score higher)
   */
  resistanceProfile: HypertrophyRating;
  
  /**
   * Progression ease rating (1-5)
   * How easy it is to progressively overload the exercise
   * Higher = easier to add weight/reps consistently
   */
  progressionEase: HypertrophyRating;
}

// ============ USER ============

/**
 * User profile with training preferences and customizable volume landmarks
 */
export interface User {
  id: string;
  email: string;
  createdAt: string;
  
  /** Primary training goal affects progression strategies */
  goal: Goal;
  
  /** Experience level affects default volume landmarks and progression rates */
  experience: Experience;

  /**
   * Enhanced Athlete Mode — a physiological profile fact (like bodyweight),
   * not a UI preference. PEDs raise muscular recovery capacity, so volume
   * landmarks scale up (see volumeBands.applyRecoveryProfileToLandmarks) and fatigue decays faster.
   * Joint-stress/injury safety limits deliberately do NOT read this flag:
   * tendons and ligaments adapt slower than muscle regardless of enhancement.
   * Persisted in users.enhanced_athlete_mode. Defaults to false.
   */
  enhancedAthleteMode?: boolean;

  preferences: UserPreferences;
  
  /** 
   * Customizable volume landmarks per muscle group
   * Keys are muscle group names (lowercase, e.g., 'chest', 'back', 'quads')
   */
  volumeLandmarks: Record<string, VolumeLandmarks>;
}

export interface UserPreferences {
  /** Weight unit preference */
  units: WeightUnit;

  /**
   * Length unit for height and body measurements. Unset = follows `units`
   * (kg→cm, lb→in); read it through resolveLengthUnit (lib/units/lengthUnits).
   */
  lengthUnits?: LengthUnit;

  /**
   * Plan (mesocycles) or freestyle (lib/training/trainingStyle). Unset =
   * inferred from how recent workouts were started.
   */
  trainingStyle?: 'plan' | 'freestyle';

  /**
   * What the lifter said in onboarding's optional "How do you train now?"
   * step (lib/onboarding/trainingSetup): sessions a week (2–7) and their
   * current split. Unset = not answered. Stated, not measured: the
   * mesocycle builder's history-based defaults stay the source of truth
   * once there is history.
   */
  trainingDaysPerWeek?: number;
  currentSplit?: 'full_body' | 'upper_lower' | 'ppl' | 'body_part' | 'other';
  
  /** Default rest timer duration in seconds */
  restTimerDefault: number;
  
  /** Show form cues during workout */
  showFormCues: boolean;
  
  /** Show warmup set suggestions */
  showWarmupSuggestions: boolean;
  
  /** 
   * Prioritize hypertrophy-optimal exercises in program generation
   * When true, S-tier exercises are preferred over lower tiers
   * Default: true
   */
  prioritizeHypertrophy?: boolean;
  
  /**
   * Skip the pre-workout readiness check-in
   * When true, workouts start immediately without the check-in screen
   * Default: false
   */
  skipPreWorkoutCheckIn?: boolean;

  /**
   * Body hub: staleness-nudge interval for tape measurements, in weeks.
   * 0 turns the nudge off. Unset = the default (4). The nudge never shows
   * for users who have no tape entries at all.
   */
  measurementNudgeWeeks?: number;

  /**
   * Body hub: "DEXA due" reminder interval in weeks. Unset/null = off
   * (the default). The hub suggests 12 weeks once the user has >= 2 scans.
   */
  dexaReminderWeeks?: number | null;

  /** Body hub: the user said "no thanks" to the DEXA reminder suggestion. */
  dexaReminderDeclined?: boolean;

  /**
   * Blood pressure: opt-in daily "log blood pressure" reminder. Unset/false =
   * off (the default — reminders are never forced on). When true, a local
   * notification is scheduled for `bloodPressureReminderTime` each day.
   */
  bloodPressureReminderEnabled?: boolean;

  /**
   * Blood pressure: reminder time as "HH:mm" (24h, local). Unset defaults to
   * '08:00' (morning) — the suggested time for a clean baseline reading.
   */
  bloodPressureReminderTime?: string;

  /**
   * Color theme preference. 'system' follows the OS. Unset = 'dark'.
   * Managed by hooks/useTheme.ts (localStorage cache + server sync).
   */
  theme?: 'dark' | 'light' | 'system';

  /**
   * Text size step (lib/textSize). Unset = 'default'. Managed by
   * hooks/useTextSize.ts (localStorage cache + server sync).
   */
  textSize?: 'default' | 'large' | 'larger';

  /**
   * Beginner mode: plainer workout screen (no weekly-volume strip, effort in
   * words, fewer advanced pills). Display only; never changes a number the
   * engine computes. Unset = on for novices, off otherwise. Read it ONLY
   * through hooks/useBeginnerMode (lib/beginnerMode resolves the default).
   */
  beginnerMode?: boolean;

  /**
   * Home's one-time "Text too small?" card was closed without picking a
   * size (components/dashboard/home/TextSizePromptCard). Picking a size
   * also retires it (textSize is then set).
   */
  textSizePromptDismissed?: boolean;

  /**
   * "I also lift weights" (Settings → Preferences). Only matters for someone
   * who signed up for food tracking: true turns the lifting UI back on. Read
   * it ONLY through hooks/useTrackingFocus (lib/onboarding/trackingFocus
   * resolves it with the sign-up answer and workout history).
   */
  alsoLifts?: boolean;

  /**
   * When "I also lift weights" was last switched off (ISO). A workout
   * completed after this turns lifting back on automatically.
   */
  liftingOffAt?: string | null;
}

/**
 * Volume landmarks for a muscle group (sets per week)
 * MEV = Minimum Effective Volume
 * MAV = Maximum Adaptive Volume (optimal range)
 * MRV = Maximum Recoverable Volume
 */
export interface VolumeLandmarks {
  /** Minimum Effective Volume - minimum sets to maintain muscle */
  mev: number;
  
  /** Maximum Adaptive Volume - optimal training zone */
  mav: number;
  
  /** Maximum Recoverable Volume - upper limit before excessive fatigue */
  mrv: number;
}

// ============ ENHANCED ATHLETE VOLUME SCALING ============
//
// RETIRED: the flat ENHANCED_SCALING table (mev x1.10 / mav x1.25 /
// mrv x1.375) and scaleLandmarksForEnhanced were a parallel landmark-scaling
// source that inflated MEV under enhanced mode — violating the
// enhanced-MEV-never-rises invariant — and gave every muscle the same MRV
// bump regardless of axial load. Profile scaling now lives in ONE place:
// services/volumeBands.applyRecoveryProfileToLandmarks (per-muscle-tiered
// MRV, MEV x1.0, MAV capped at +10%), arithmetically tied to
// getEffectiveBand by landmarkSourceParity.test.ts.

// ============ PER-MUSCLE SESSION FEEDBACK (auto-regulation) ============

/** 0 none · 1 mild · 2 sore, healed just in time · 3 still sore at next session */
export type SorenessRating = 0 | 1 | 2 | 3;
/** 0 none · 1 mild · 2 good · 3 extreme */
export type PumpRating0to3 = 0 | 1 | 2 | 3;
/** 0 too easy · 1 just right · 2 pushed it · 3 too much */
export type WorkloadRating = 0 | 1 | 2 | 3;

/**
 * Per-muscle feedback attached to a workout session (session_muscle_feedback).
 * pump/workload are logged at session end; sorenessBefore is written at the
 * START of the next session hitting the same muscle — it describes recovery
 * from THIS session, so it lives on this row.
 */
export interface MuscleFeedback {
  id: string;
  userId: string;
  sessionId: string;
  muscleGroup: StandardMuscleGroup;
  sorenessBefore: SorenessRating | null;
  pump: PumpRating0to3 | null;
  workload: WorkloadRating | null;
  createdAt: Date;
}

// ============ JOINT PAIN EVENTS ============

/** Joints offered by the two-tap in-workout pain picker. */
export const JOINT_PAIN_JOINTS = [
  'elbow',
  'shoulder',
  'knee',
  'hip',
  'wrist',
  'lower_back',
  'other',
] as const;

export type JointPainJoint = (typeof JOINT_PAIN_JOINTS)[number];

/**
 * A user-initiated joint pain event (joint_pain_events table).
 * Set-level events carry exerciseId + setLogId; the once-per-session
 * finish-summary report carries neither.
 */
export interface JointPainEvent {
  id: string;
  userId: string;
  sessionId: string;
  exerciseId: string | null;
  setLogId: string | null;
  joint: JointPainJoint;
  severity: DiscomfortSeverity;
  createdAt: Date;
}

// ============ BODYWEIGHT ============

/**
 * Bodyweight entry for tracking weight over time
 */
export interface BodyweightEntry {
  id: string;
  userId: string;
  
  /** Date of the entry (YYYY-MM-DD format) */
  date: string;
  
  /** Weight in kilograms (converted for display based on user preference) */
  weightKg: number;
  
  /** Source of the entry */
  source: BodyweightSource;
}

// ============ EXERCISE LIBRARY ============

/**
 * Exercise definition with metadata for intelligent suggestions
 */
export interface Exercise {
  id: string;
  name: string;
  
  /** Primary muscle targeted (e.g., 'chest', 'quads', 'lats') */
  primaryMuscle: string;
  
  /** Secondary muscles worked */
  secondaryMuscles: string[];

  /**
   * Muscles loaded isometrically for STABILITY, not as movers
   * (exercises.stabilizers). Feeds ONLY the stabilizer-recovery channel in
   * services/muscleRecovery — never volume credit, never the prescription
   * engine. Empty/absent on rows the seed has not classified; the canonical
   * stock values live in services/shared/stabilizerTags and are seeded by
   * migration.
   */
  stabilizers?: string[];

  /** Compound exercises have higher systemic fatigue */
  mechanic: Mechanic;
  
  /** Default rep range [min, max] */
  defaultRepRange: [number, number];
  
  /** Default Reps In Reserve target */
  defaultRir: number;
  
  /** Smallest weight increment possible (e.g., 2.5kg for barbell, 2kg for dumbbells) */
  minWeightIncrementKg: number;

  /**
   * Phase D — the AVAILABLE increment set (kg) for this exercise's loading
   * reality, e.g. [4.54, 1.13] for a 10 lb stack machine with 2.5 lb
   * hand-loaded add-ons. The achievable-load grid is multiples of the
   * smallest entry (services/suggestionEngine/loadGrid). Absent/null → the
   * engine falls back to `minWeightIncrementKg`.
   */
  availableIncrementsKg?: number[] | null;

  /**
   * Progression model (ADD 2): 'rep_total' = fixed session load, progress on
   * session rep total, no e1RM anywhere; 'e1rm' = anchor-driven loads.
   * Absent/null = auto-classify from recent history (majority-inestimable
   * sets → rep_total). See services/suggestionEngine/repTotalPolicy.
   */
  progressionModel?: 'e1rm' | 'rep_total' | null;

  /** Rep-boundary quality: 'drifting' reps (calves/abs) aren't crisp units. */
  repBoundary?: 'crisp' | 'drifting';
  
  /** Key form cues for proper execution */
  formCues: string[];
  
  /** Common mistakes to avoid */
  commonMistakes: string[];
  
  /** Setup instructions or notes */
  setupNote: string;
  
  /** Movement pattern for finding similar exercises (e.g., 'horizontal_push', 'hip_hinge') */
  movementPattern: string;

  /**
   * Where a between-rep pause sits (exercises.pause_point): the start of the
   * concentric. Null/absent = ambiguous; the motion coach falls back to
   * movementPattern, then "between reps".
   */
  pausePoint?: 'top' | 'bottom' | null;

  /**
   * ROM / joint-position demand tags (exercises.rom_demands) for the warmup
   * engine — loaded end-ranges and rotational demands generic muscle warmth
   * does not prepare. Absent/empty on rows classified before the column
   * existed; services/warmupEngine derives them on read in that case.
   */
  romDemands?: string[];

  /** Equipment needed for this exercise */
  equipmentRequired: string[];

  /**
   * Normalized equipment class (exercises.equipment_class). Optional: absent on
   * older rows / freshly-created customs, where services/equipmentClass.ts
   * derives it on read from equipmentRequired + isBodyweight + name.
   */
  equipmentClass?: EquipmentClass;

  /** True when the exercise is loaded by bodyweight (exercises.is_bodyweight) */
  isBodyweight?: boolean;

  /** Hypertrophy effectiveness score based on Nippard methodology (optional) */
  hypertrophyScore?: HypertrophyScore;

  // === Video Demonstration Fields ===

  /** Legacy demo GIF/video URL. No longer rendered: the third-party demos were removed (no license). */
  demoGifUrl?: string;

  /** URL to thumbnail image for the demo (optional) */
  demoThumbnailUrl?: string;

  /**
   * Curated YouTube video ID for form tutorials (e.g., "dQw4w9WgXcQ").
   * When set, the exercise detail sheet shows a YouTube facade; when
   * null/undefined, no demo is shown.
   */
  youtubeVideoId?: string | null;

  /**
   * Exercise type: rep_based (default) or duration_based (for holds/planks)
   * Duration-based exercises store seconds in the reps field
   */
  exerciseType?: ExerciseType;
}

// ============ MESOCYCLE ============

/** Day of the week for workout scheduling */
export type WorkoutDay = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';

/** All days of the week */
export const DAYS_OF_WEEK: WorkoutDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Weekdays only */
export const WEEKDAYS: WorkoutDay[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/** Weekend days */
export const WEEKEND_DAYS: WorkoutDay[] = ['Saturday', 'Sunday'];

/**
 * Training mesocycle (typically 4-8 weeks) with progressive overload structure
 */
export interface Mesocycle {
  id: string;
  userId: string;
  name: string;
  state: MesocycleState;

  /** Total planned weeks in the mesocycle */
  totalWeeks: number;

  /** Current week (1-indexed) */
  currentWeek: number;

  /** Week number designated as deload (usually last week) */
  deloadWeek: number;

  /** Training days per week */
  daysPerWeek: number;

  /** Split type (e.g., 'PPL', 'Upper/Lower', 'Full Body', 'Bro Split') */
  splitType: string;

  /** Accumulated fatigue score (0-100), triggers deload recommendations */
  fatigueScore: number;

  /**
   * How the calendar is derived. 'fixed_days' repeats the same weekdays every
   * week; 'interval' trains every `trainingIntervalDays` days from the start
   * date (an "every other day" cadence, which no set of weekdays can express).
   * Null/absent on pre-feature rows and treated as 'fixed_days'.
   */
  scheduleMode: 'fixed_days' | 'interval' | null;

  /**
   * User's preferred workout days (e.g., ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] for weekdays only)
   * If null, uses default schedule patterns based on daysPerWeek.
   * Ignored while scheduleMode is 'interval'.
   */
  preferredWorkoutDays: WorkoutDay[] | null;

  /**
   * Interval schedules only: train every N days, anchored to the start date.
   * 2 = every other day. Null for fixed-day schedules.
   */
  trainingIntervalDays: number | null;

  /**
   * Sessions on each training day. 2 = two-a-day (each training date carries
   * two consecutive split-rotation slots). Null/absent rows mean 1.
   */
  sessionsPerDay?: number | null;

  /** Target workout duration in minutes (15-120), used for exercise planning */
  sessionDurationMinutes: number | null;

  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

// ============ WORKOUT SESSION ============

/**
 * A single workout session within a mesocycle
 */
export interface WorkoutSession {
  id: string;
  userId: string;
  
  /** Null if workout is outside a mesocycle (ad-hoc session) */
  mesocycleId: string | null;
  
  state: SessionState;
  
  /** Scheduled date for the workout (YYYY-MM-DD) */
  plannedDate: string;
  
  startedAt: string | null;
  completedAt: string | null;

  /**
   * Active workout duration in seconds, snapshotted once at finish (excludes
   * paused time). Null for legacy sessions completed before this was tracked —
   * fall back to (completedAt - startedAt) for those.
   */
  durationSeconds: number | null;

  /** Pre-workout readiness check-in */
  preWorkoutCheckIn: PreWorkoutCheckIn | null;
  
  /** Overall session RPE (Rate of Perceived Exertion) 1-10 */
  sessionRpe: number | null;
  
  /** Subjective pump rating (1-5) */
  pumpRating: number | null;
  
  /** Free-form session notes */
  sessionNotes: string | null;
  
  /** Percentage of planned sets completed (0-100) */
  completionPercent: number;

  /**
   * True when this was a deload (light) session. Set automatically when the
   * session is generated during a programmed deload week, manually via the
   * finish/summary toggle, or retroactively from history. Deload sessions are
   * still real training (they count toward volume, recovery, history, streaks
   * and shares) but are excluded from progression suggestions, e1RM/PR trends,
   * stagnation baselines and adaptive volume learning, and count as deloads for
   * the deload-detector clock. Defaults to false for legacy sessions.
   */
  isDeload: boolean;
}

/**
 * Temporary injury reported before or during workout
 */
export interface TemporaryInjury {
  /** Body area affected */
  area: 'lower_back' | 'upper_back' | 'neck' | 'shoulder_left' | 'shoulder_right' | 'elbow_left' | 'elbow_right' | 'wrist_left' | 'wrist_right' | 'hip_left' | 'hip_right' | 'knee_left' | 'knee_right' | 'ankle_left' | 'ankle_right' | 'chest' | 'other';
  
  /** Severity: 1=mild discomfort, 2=moderate pain, 3=significant pain */
  severity: 1 | 2 | 3;
  
  /** Brief description (optional) */
  description?: string;
}

/**
 * Pre-workout check-in for auto-regulation adjustments
 */
export interface PreWorkoutCheckIn {
  /** Hours of sleep last night */
  sleepHours: number | null;
  
  /** Subjective sleep quality (1-5) */
  sleepQuality: Rating | null;
  
  /** Current stress level (1=low, 5=high) */
  stressLevel: Rating | null;
  
  /** Nutrition quality rating (1-5) */
  nutritionRating: Rating | null;
  
  /** Current bodyweight in kg */
  bodyweightKg: number | null;
  
  /** Mental focus/clarity rating (1-5) - important for detecting need for refeed during cut */
  focusRating?: Rating | null;
  
  /** Libido rating (1-5) - important indicator of hormonal health during cut */
  libidoRating?: Rating | null;
  
  /** Calculated readiness score (0-100) based on check-in factors */
  readinessScore: number;
  
  /** Whether a refeed might be needed (calculated from focus, libido, etc.) */
  refeedRecommended?: boolean;
  
  /** Temporary injuries or pain to avoid during this workout */
  temporaryInjuries?: TemporaryInjury[];
}

/**
 * Daily check-in for tracking wellness indicators
 */
export interface DailyCheckIn {
  id: string;
  userId: string;
  date: string;
  
  /** Hours of sleep */
  sleepHours?: number | null;

  /** Sleep quality (1-5) */
  sleepQuality?: Rating | null;
  
  /** Energy level (1-5) */
  energyLevel?: Rating | null;
  
  /** Mental focus/clarity (1-5) */
  focusRating?: Rating | null;
  
  /** Libido (1-5) - hormonal health indicator */
  libidoRating?: Rating | null;
  
  /** Mood (1-5) */
  moodRating?: Rating | null;
  
  /** Stress level (1-5, 1=high stress, 5=low stress) */
  stressLevel?: Rating | null;
  
  /** Muscle soreness level (1-5, 1=very sore, 5=no soreness) */
  sorenessLevel?: Rating | null;
  
  /** Hunger level (1-5, 1=very hungry, 5=satisfied) */
  hungerLevel?: Rating | null;
  
  /** Free-form notes */
  notes?: string;

  /** Timestamp */
  createdAt: string;
}

// ============ SLEEP LOG ============

/** Three-level sleep quality captured by the check-in / Sleep card. */
export const SLEEP_QUALITIES = ['poor', 'ok', 'good'] as const;
export type SleepQuality = (typeof SLEEP_QUALITIES)[number];

/** Where a sleep entry came from. Phase 2 adds 'healthkit' (Apple Health import). */
export type SleepSource = 'manual' | 'healthkit';

/**
 * One night of sleep — one entry per user per LOCAL day (the morning it was
 * logged against), editable. Maps to the sleep_log table.
 */
export interface SleepLogEntry {
  /** YYYY-MM-DD in the user's local timezone (getLocalDateString). */
  localDay: string;
  /** Hours slept, 0.5 increments in the UI. */
  hours: number;
  quality: SleepQuality;
  source: SleepSource;
}

/**
 * Bridge between the three sleep-quality chips and the 1-5 Rating scale the
 * daily check-in / readiness scorer already use (daily_check_ins.sleep_quality).
 */
export const SLEEP_QUALITY_TO_RATING: Record<SleepQuality, Rating> = {
  poor: 2,
  ok: 3,
  good: 4,
};

/** Inverse bridge for prefills from a stored 1-5 rating. */
export function ratingToSleepQuality(rating: Rating | null | undefined): SleepQuality {
  if (rating == null) return 'ok';
  if (rating <= 2) return 'poor';
  if (rating >= 4) return 'good';
  return 'ok';
}

// ============ BLOOD PRESSURE ============

/**
 * Where/when a blood pressure reading was taken. Optional context that helps
 * the user (and any future trend logic) interpret a reading — a post-workout
 * spike is expected, a morning reading is the cleanest baseline.
 */
export const BLOOD_PRESSURE_CONTEXTS = [
  'morning',
  'evening',
  'pre_workout',
  'post_workout',
  'doctor_office',
  'other',
] as const;
export type BloodPressureContext = (typeof BLOOD_PRESSURE_CONTEXTS)[number];

/** Human-readable labels for each context (UI + history rows). */
export const BLOOD_PRESSURE_CONTEXT_LABELS: Record<BloodPressureContext, string> = {
  morning: 'Morning',
  evening: 'Evening',
  pre_workout: 'Pre-workout',
  post_workout: 'Post-workout',
  doctor_office: "Doctor's office",
  other: 'Other',
};

/** Where a blood pressure entry came from. Room for a future wearable import. */
export type BloodPressureSource = 'manual';

/**
 * One blood pressure reading. Unlike sleep (one row per day) a user may log
 * several readings per local day; a day's displayed value is the average of
 * that day's readings. Maps to the blood_pressure_log table.
 */
export interface BloodPressureEntry {
  id: string;
  /** ISO timestamp of the reading (defaults to now, editable). */
  measuredAt: string;
  /** YYYY-MM-DD in the user's local timezone (getLocalDateString). */
  localDay: string;
  /** Systolic pressure, mmHg. */
  systolic: number;
  /** Diastolic pressure, mmHg. */
  diastolic: number;
  /** Optional resting heart rate, bpm. */
  pulse?: number | null;
  /** Optional measurement context. */
  context?: BloodPressureContext | null;
  /** Optional free-text note. */
  notes?: string | null;
  source: BloodPressureSource;
}

/** Fields a user supplies when logging a reading (id/timestamps are derived). */
export interface BloodPressureInput {
  systolic: number;
  diastolic: number;
  pulse?: number | null;
  context?: BloodPressureContext | null;
  notes?: string | null;
  /** ISO timestamp; defaults to now if omitted. */
  measuredAt?: string;
}

// ============ EXERCISE BLOCK ============

/**
 * An exercise within a workout session with targets and tracking
 */
export interface ExerciseBlock {
  id: string;
  workoutSessionId: string;
  exerciseId: string;
  
  /** Order of exercise in the workout (1-indexed) */
  order: number;
  
  /** For superset grouping - exercises with same groupId are supersetted */
  supersetGroupId: string | null;
  
  /** Order within the superset group */
  supersetOrder: number | null;
  
  // === Targets (from progression engine) ===
  
  /** Target number of working sets */
  targetSets: number;
  
  /** Target rep range [min, max] */
  targetRepRange: [number, number];
  
  /** Target Reps In Reserve */
  targetRir: number;
  
  /** Target working weight in kg */
  targetWeightKg: number;
  
  /** Recommended rest between sets in seconds */
  targetRestSeconds: number;
  
  // === Engine Context ===
  
  /** Type of progression applied for this session */
  progressionType: ProgressionType | null;
  
  /** Human-readable explanation for the suggested targets */
  suggestionReason: string;
  
  /** Generated warmup protocol */
  warmupProtocol: WarmupSet[];

  /** User notes for this exercise block */
  note: string | null;

  /** Number of drops per main set (0 = no dropsets) */
  dropsetsPerSet: number;

  /** Weight reduction percentage for each drop (0.25 = 25% reduction) */
  dropPercentage: number;

  // === Per-exercise subjective feedback (optional one-tap chips) ===

  /** Pump felt on this exercise (1 low · 2 good · 3 great), null = not rated */
  pump?: PumpRating0to3 | null;

  /** Workload felt on this exercise (0 easy · 1 right · 3 too much), null = not rated */
  workload?: WorkloadRating | null;
}

/**
 * A warmup set within the warmup protocol
 */
export interface WarmupSet {
  /** Warmup set number (1-indexed) */
  setNumber: number;

  /** Percentage of working weight (e.g., 50, 70, 85) */
  percentOfWorking: number;

  /** Suggested reps for this warmup set */
  targetReps: number;

  /** Purpose of this warmup set (e.g., 'activation', 'groove practice', 'potentiation') */
  purpose: string;

  /** Rest time in seconds after this warmup set (shorter than working sets) */
  restSeconds: number;

  /** Indicates this is a bar-only warmup for barbell exercises (no plates) */
  isBarOnly?: boolean;

  /**
   * Why this set exists — set on targeted ramp sets from the warmup engine
   * (e.g. "rotation not yet loaded today"), so the card can show the
   * decision, not just weight × reps.
   */
  reason?: string;
}

// ============ BODYWEIGHT EXERCISE TYPES ============

/**
 * Type of bodyweight exercise modification
 * - pure: Always just bodyweight (e.g., plank, dead bug)
 * - weighted_possible: Can add weight (e.g., push-up, glute bridge)
 * - assisted_possible: Can use assistance (e.g., assisted pull-up machine)
 * - both: Can be weighted OR assisted (e.g., pull-ups, dips)
 */
export type BodyweightType = 'pure' | 'weighted_possible' | 'assisted_possible' | 'both';

/**
 * Type of modification applied to a bodyweight exercise
 */
export type BodyweightModification = 'none' | 'weighted' | 'assisted';

/**
 * Type of assistance used for assisted exercises
 */
export type AssistanceType = 'machine' | 'band' | 'partner';

/**
 * Band color/strength for assistance band exercises
 */
export interface BandAssistance {
  color: 'yellow' | 'red' | 'black' | 'purple' | 'green';
  label: string;
  /** Approximate assistance range in lbs [min, max] */
  assistanceLbsRange: [number, number];
}

/**
 * Band assistance presets with approximate resistance values
 */
export const BAND_ASSISTANCE_PRESETS: BandAssistance[] = [
  { color: 'yellow', label: 'Extra Light', assistanceLbsRange: [5, 15] },
  { color: 'red', label: 'Light', assistanceLbsRange: [15, 25] },
  { color: 'black', label: 'Medium', assistanceLbsRange: [25, 40] },
  { color: 'purple', label: 'Heavy', assistanceLbsRange: [40, 60] },
  { color: 'green', label: 'Extra Heavy', assistanceLbsRange: [60, 80] },
];

/**
 * Bodyweight-specific data for a set
 * Tracks user's bodyweight, any modifications, and calculates effective load
 */
export interface BodyweightData {
  /** User's body weight at time of set (in kg) */
  userBodyweightKg: number;

  /** Type of modification applied */
  modification: BodyweightModification;

  /** Weight added via vest, belt, or plate (in kg) - for weighted sets */
  addedWeightKg?: number;

  /** Amount of assistance provided (in kg) - for assisted sets */
  assistanceWeightKg?: number;

  /** Type of assistance used */
  assistanceType?: AssistanceType;

  /** Band color if using band assistance */
  bandColor?: BandAssistance['color'];

  /**
   * Calculated effective load = bodyweight + added - assistance (in kg)
   * This is what the user is actually "lifting"
   */
  effectiveLoadKg: number;

  /**
   * Flag indicating this data needs user review (used during migration)
   */
  _needsReview?: boolean;
}

/**
 * Calculate effective load for bodyweight exercises
 */
export function calculateEffectiveLoad(
  bodyweightKg: number,
  modification: BodyweightModification,
  addedWeightKg?: number,
  assistanceWeightKg?: number
): number {
  switch (modification) {
    case 'none':
      return bodyweightKg;
    case 'weighted':
      return bodyweightKg + (addedWeightKg || 0);
    case 'assisted':
      return Math.max(0, bodyweightKg - (assistanceWeightKg || 0));
  }
}

/**
 * Get approximate band assistance in kg from color
 */
export function getBandAssistanceKg(color: BandAssistance['color']): number {
  const preset = BAND_ASSISTANCE_PRESETS.find(b => b.color === color);
  if (!preset) return 0;
  // Return midpoint of range, converted to kg
  const midpointLbs = (preset.assistanceLbsRange[0] + preset.assistanceLbsRange[1]) / 2;
  return Math.round(midpointLbs * 0.453592 * 10) / 10;
}

// ============ SET LOG ============

/**
 * Type of set for advanced training techniques
 */
export type SetType = 'normal' | 'warmup' | 'dropset' | 'myorep' | 'rest_pause';

/**
 * Logged data for a single set (working or warmup)
 */
export interface SetLog {
  id: string;
  exerciseBlockId: string;

  /** Set number within the exercise block (1-indexed) */
  setNumber: number;

  /** Weight used in kg */
  weightKg: number;

  /** Reps completed */
  reps: number;

  /** Rate of Perceived Exertion (1-10) - derived from feedback.repsInTank */
  rpe: number;

  /** Rest taken after this set in seconds */
  restSeconds: number | null;

  /** Whether this is a warmup set (deprecated: use setType instead) */
  isWarmup: boolean;

  /** Type of set for advanced training techniques */
  setType: SetType;

  /** For dropsets: references the parent set this dropset follows */
  parentSetId: string | null;

  /** Quality classification based on RPE analysis */
  quality: SetQuality;

  /** Explanation for the quality classification */
  qualityReason: string;

  /** Optional note for this specific set */
  note: string | null;

  /** Timestamp when the set was logged */
  loggedAt: string;

  /** Structured feedback for this set (RIR, form quality, discomfort) */
  feedback?: SetFeedback;

  /** Bodyweight-specific data for bodyweight exercises */
  bodyweightData?: BodyweightData;

  /**
   * Suggestion-engine set role: `working` (a stimulative set progression acts
   * on) vs `ramp` (a feeder/back-off set, excluded from working-set progression
   * and junk-volume detection). Inferred from load relative to the session top
   * set; a user tag overrides the inference. See services/suggestionEngine.
   */
  setRole?: SetRole;

  /** Version of the suggestion engine that produced this record (auditability). */
  suggestionEngineVersion?: number;
}

/** Set role for the suggestion engine — see services/suggestionEngine/setRoles.ts */
export type SetRole = 'working' | 'ramp';

// ============ ANALYTICS ============

/**
 * Snapshot of exercise performance for tracking progress over time
 */
export interface ExercisePerformanceSnapshot {
  id: string;
  userId: string;
  exerciseId: string;
  
  /** Date of the session (YYYY-MM-DD) */
  sessionDate: string;
  
  /** Best set weight in kg */
  topSetWeightKg: number;
  
  /** Reps achieved on the top set */
  topSetReps: number;
  
  /** RPE of the top set */
  topSetRpe: number;
  
  /** Total working sets completed */
  totalWorkingSets: number;
  
  /** Calculated Estimated 1 Rep Max */
  estimatedE1RM: number;

  /**
   * Whether this session belonged to the active program (mesocycle). Set
   * only by callers that know the active program; undefined = unknown. The
   * program-boundary gates count only these as sessions "since the switch",
   * so imported or freestyle workouts dated after a block started don't
   * make every lift read "Rebuilding".
   */
  fromProgram?: boolean;
}

/**
 * Weekly volume aggregation per muscle group
 */
export interface WeeklyMuscleVolume {
  userId: string;
  
  /** Start of the week (YYYY-MM-DD, typically Monday) */
  weekStart: string;
  
  /** Muscle group name */
  muscleGroup: string;
  
  /** Total working sets for this muscle group this week */
  totalSets: number;
  
  /** Status relative to user's volume landmarks */
  status: VolumeStatus;
}

/**
 * Alert for exercise plateau detection
 */
export interface PlateauAlert {
  id: string;
  userId: string;
  exerciseId: string;
  
  /** When the plateau was detected */
  detectedAt: string;
  
  /** Number of weeks without meaningful progress */
  weeksSinceProgress: number;
  
  /** Suggested actions to break the plateau */
  suggestedActions: string[];
  
  /** Whether user has dismissed this alert */
  dismissed: boolean;
}

// ============ HELPER TYPES ============

/**
 * Targets calculated by the progression engine
 */
export interface ProgressionTargets {
  weightKg: number;
  repRange: [number, number];
  targetRir: number;
  sets: number;
  restSeconds: number;
  progressionType: ProgressionType;
  reason: string;
}

/**
 * Last session performance data for progression calculations
 */
export interface LastSessionPerformance {
  exerciseId: string;
  weightKg: number;
  reps: number;
  rpe: number;
  sets: number;
  allSetsCompleted: boolean;
  averageRpe: number;
}

/**
 * Readiness factors for fatigue calculations
 */
export interface ReadinessFactors {
  sleepHours: number;
  sleepQuality: Rating;
  stressLevel: Rating;
  nutritionRating: Rating;
  previousSessionRpe?: number;
  daysSinceLastSession?: number;
}

/**
 * Trend data for plateau detection
 */
export interface ExerciseTrend {
  exerciseId: string;
  dataPoints: Array<{
    date: string;
    e1rm: number;
  }>;
  weeklyChange: number;
  isPlateaued: boolean;
  /** Robust-fit confidence (services/shared/trend). Absent = not computed. */
  confidence?: 'high' | 'low' | 'insufficient';
  /** Session dates the robust fit rejected as outliers (UI must SHOW these). */
  excludedDates?: string[];
  /** Session date a persistent level shift (equipment change) was detected. */
  discontinuityDate?: string | null;
  /** Points the reported slope was actually fitted on. */
  pointsUsed?: number;
  /** Days between the first and last point the slope was fitted on. */
  spanDays?: number;
}

/**
 * Exercise swap suggestion
 */
export interface SwapSuggestion {
  exercise: Exercise;
  matchScore: number;
  reason: string;
}

// ============ DEFAULT VALUES ============

/**
 * Default volume landmarks by muscle group for different experience levels.
 * One row per STANDARD_MUSCLE_GROUPS entry (the registry is the count — do not
 * restate it here; stale taxonomy counts are what this comment used to carry).
 *
 * ── THE DIRECT / CREDITED CONVENTION (half of it; the other half is
 *    MEV_TARGETS in services/volumeBands) ──────────────────────────────────
 *
 * SEMANTICS — this is the DIRECT-SET, experience-specific landmark table
 * (`referenceDirectMRV`): every number is a count of programmed sets that
 * TARGET the muscle, and it is scaled across novice/intermediate/advanced.
 * It is NOT interchangeable with the bands in services/volumeBands
 * (`referenceInclusiveMRV`), which are experience-independent and stated in
 * CREDITED sets — the counter awards 1.0 per set for a primary tag and 0.5 for
 * a secondary tag, and those thresholds judge that total.
 *
 * The two tables therefore give different numbers for the same muscle (19 of
 * 26 at the intermediate tier). That gap is DEFINITIONAL, with two independent
 * causes — experience scaling AND the direct-vs-credited unit — so it is not a
 * conversion error and must never be "fixed" by editing either side into
 * agreement. Doing so changes research values to resolve a units mismatch.
 *
 * This is the table the settings editor reads and writes, and the one that
 * feeds weeklyRollover's set allocation and the suggested-workout sheet. The
 * credited thresholds are what colour and warn on the volume row. Both are
 * user-visible at once, which is why the settings column is labelled
 * "Direct MEV" (see DIRECT_MEV_TOOLTIP in services/volumeBands).
 *
 * Notes on values — these are the DIRECT-set rationale from the literature.
 * They explain why a direct landmark is low or zero; none of them is a claim
 * about how much CREDITED volume this app's programming actually delivers to
 * the muscle, which is measured separately and can be zero:
 * - Front delts get significant indirect work from pressing, so direct MEV is low
 * - Lateral/rear delts need more direct work - they don't get hit well by compounds
 * - Glute_med and obliques have MEV of 0 because they're often hit indirectly
 * - Erectors get hit by hip hinges and squats, so direct work MEV is low
 * - Based on Renaissance Periodization guidelines adapted to split muscle groups
 *
 * Fine traps/calves members (same RP-derived source, split out of the coarse
 * traps/calves bands the way chest_upper/chest_lower split coarse chest):
 * - Upper traps carry the direct work (shrugs, upright rows) plus heavy
 *   isometric fill from hinges/carries, so they take the erectors-like low-MEV
 *   pattern and most of the coarse traps band.
 * - Mid/lower traps are fed indirectly by nearly all horizontal pulling and
 *   face-pull/Y-raise work, so like glute_med/obliques they get MEV 0 with a
 *   small direct band.
 * - Gastrocnemius does the straight-knee work (standing/donkey/leg-press
 *   raises) and takes the bulk of the coarse calves band.
 * - Soleus needs bent-knee (seated) work for direct sets but picks up half
 *   credit from every straight-knee raise, so its band sits lower.
 *
 * BOUNDED COMPONENT ROWS (see MUSCLE_VOLUME_AUTHORITY): the rows whose
 * authority is 'boundedComponent' — gastrocnemius/soleus, triceps_long/
 * triceps_lat_med, upper_traps/mid_lower_traps — are bounded compatibility
 * SUBTARGETS used for local stimulus and progression behaviour. They are NOT
 * additive partitions of physiological capacity and must never be summed with
 * the parent group landmark. Their MRV may not exceed the parent's MRV at the
 * same experience level (asserted in muscleTaxonomy.test.ts).
 */
export const DEFAULT_VOLUME_LANDMARKS: Record<Experience, Record<StandardMuscleGroup, VolumeLandmarks>> = {
  novice: {
    chest_upper: { mev: 4, mav: 8, mrv: 12 },
    chest_lower: { mev: 3, mav: 6, mrv: 10 },
    front_delts: { mev: 2, mav: 6, mrv: 10 },
    lateral_delts: { mev: 4, mav: 10, mrv: 16 },
    rear_delts: { mev: 4, mav: 10, mrv: 16 },
    // MEV 0 (glute_med/obliques pattern): the rotator cuff is loaded
    // isometrically by nearly all pressing and heavy pulling, so no direct
    // work is required; the small band covers deliberate external-rotation
    // work. The MRV also serves as the stabilizer-channel dose normalizer in
    // services/muscleRecovery — keep it > 0.
    rotator_cuff: { mev: 0, mav: 3, mrv: 6 },
    lats: { mev: 6, mav: 10, mrv: 16 },
    upper_back: { mev: 4, mav: 8, mrv: 14 },
    traps: { mev: 3, mav: 8, mrv: 14 },
    upper_traps: { mev: 2, mav: 6, mrv: 10 },
    mid_lower_traps: { mev: 0, mav: 4, mrv: 8 },
    biceps: { mev: 4, mav: 10, mrv: 14 },
    triceps: { mev: 4, mav: 10, mrv: 14 },
    triceps_long: { mev: 3, mav: 7, mrv: 12 },
    triceps_lat_med: { mev: 4, mav: 9, mrv: 14 },
    forearms: { mev: 2, mav: 6, mrv: 12 },
    quads: { mev: 6, mav: 12, mrv: 18 },
    hamstrings: { mev: 4, mav: 10, mrv: 14 },
    glutes: { mev: 4, mav: 10, mrv: 16 },
    glute_med: { mev: 0, mav: 4, mrv: 8 },
    adductors: { mev: 2, mav: 6, mrv: 10 },
    calves: { mev: 6, mav: 12, mrv: 18 },
    gastrocnemius: { mev: 4, mav: 8, mrv: 14 },
    soleus: { mev: 2, mav: 6, mrv: 10 },
    abs: { mev: 3, mav: 8, mrv: 14 },
    obliques: { mev: 0, mav: 4, mrv: 8 },
    erectors: { mev: 2, mav: 6, mrv: 10 },
  },
  intermediate: {
    chest_upper: { mev: 6, mav: 10, mrv: 16 },
    chest_lower: { mev: 4, mav: 8, mrv: 12 },
    front_delts: { mev: 3, mav: 8, mrv: 12 },
    lateral_delts: { mev: 6, mav: 14, mrv: 20 },
    rear_delts: { mev: 6, mav: 12, mrv: 18 },
    rotator_cuff: { mev: 0, mav: 4, mrv: 8 },
    lats: { mev: 8, mav: 14, mrv: 20 },
    upper_back: { mev: 6, mav: 10, mrv: 16 },
    traps: { mev: 4, mav: 10, mrv: 16 },
    upper_traps: { mev: 3, mav: 8, mrv: 12 },
    mid_lower_traps: { mev: 0, mav: 6, mrv: 10 },
    biceps: { mev: 6, mav: 12, mrv: 18 },
    triceps: { mev: 6, mav: 12, mrv: 18 },
    triceps_long: { mev: 4, mav: 10, mrv: 18 },
    // MRV 20 -> 18: bounded-component compatibility constraint. A component
    // may not claim more recoverable capacity than its parent ('triceps' 18
    // at this level). This is NOT a claim that physiological MRV partitions
    // by muscle mass — see MUSCLE_VOLUME_AUTHORITY.
    triceps_lat_med: { mev: 6, mav: 12, mrv: 18 },
    forearms: { mev: 3, mav: 8, mrv: 14 },
    quads: { mev: 8, mav: 14, mrv: 22 },
    hamstrings: { mev: 6, mav: 12, mrv: 18 },
    glutes: { mev: 6, mav: 12, mrv: 20 },
    glute_med: { mev: 0, mav: 6, mrv: 10 },
    adductors: { mev: 3, mav: 8, mrv: 12 },
    calves: { mev: 8, mav: 14, mrv: 22 },
    gastrocnemius: { mev: 6, mav: 10, mrv: 16 },
    soleus: { mev: 3, mav: 8, mrv: 12 },
    abs: { mev: 4, mav: 10, mrv: 18 },
    obliques: { mev: 0, mav: 6, mrv: 10 },
    erectors: { mev: 3, mav: 8, mrv: 12 },
  },
  advanced: {
    chest_upper: { mev: 8, mav: 14, mrv: 20 },
    chest_lower: { mev: 5, mav: 10, mrv: 14 },
    front_delts: { mev: 4, mav: 10, mrv: 14 },
    lateral_delts: { mev: 8, mav: 18, mrv: 26 },
    rear_delts: { mev: 8, mav: 16, mrv: 22 },
    rotator_cuff: { mev: 0, mav: 5, mrv: 10 },
    lats: { mev: 10, mav: 18, mrv: 26 },
    upper_back: { mev: 8, mav: 14, mrv: 20 },
    traps: { mev: 6, mav: 12, mrv: 20 },
    upper_traps: { mev: 4, mav: 10, mrv: 14 },
    mid_lower_traps: { mev: 0, mav: 8, mrv: 12 },
    biceps: { mev: 8, mav: 16, mrv: 22 },
    triceps: { mev: 8, mav: 16, mrv: 22 },
    triceps_long: { mev: 6, mav: 13, mrv: 20 },
    // MRV 24 -> 22: bounded-component compatibility constraint (parent
    // 'triceps' MRV is 22 at this level). See the intermediate row.
    triceps_lat_med: { mev: 8, mav: 15, mrv: 22 },
    forearms: { mev: 4, mav: 10, mrv: 16 },
    quads: { mev: 10, mav: 18, mrv: 26 },
    hamstrings: { mev: 8, mav: 14, mrv: 22 },
    glutes: { mev: 8, mav: 16, mrv: 24 },
    glute_med: { mev: 0, mav: 8, mrv: 12 },
    adductors: { mev: 4, mav: 10, mrv: 14 },
    calves: { mev: 10, mav: 18, mrv: 26 },
    gastrocnemius: { mev: 8, mav: 14, mrv: 20 },
    soleus: { mev: 4, mav: 10, mrv: 14 },
    abs: { mev: 6, mav: 14, mrv: 22 },
    obliques: { mev: 0, mav: 8, mrv: 12 },
    erectors: { mev: 4, mav: 10, mrv: 14 },
  },
};

/**
 * Default user preferences
 */
export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  units: 'kg',
  restTimerDefault: 180,
  showFormCues: true,
  showWarmupSuggestions: true,
  prioritizeHypertrophy: true,
  skipPreWorkoutCheckIn: false,
};

// ============ EXTENDED USER PROFILE (for AI mesocycle builder) ============

/**
 * Extended user profile for comprehensive program generation
 * Includes recovery factors, equipment access, and injury history
 */
export interface ExtendedUserProfile {
  /** User's age in years */
  age: number;
  
  /** Training experience level */
  experience: Experience;
  
  /** Primary training goal */
  goal: Goal;
  
  /** Subjective sleep quality (1 = poor, 5 = excellent) */
  sleepQuality: Rating;
  
  /** Current life stress level (1 = low, 5 = high) */
  stressLevel: Rating;
  
  /** Equipment available at user's gym */
  availableEquipment: Equipment[];
  
  /** Muscle groups with injury history to be cautious with */
  injuryHistory: MuscleGroup[];
  
  /** Years of consistent training */
  trainingAge: number;
  
  /** Height in cm (for FFMI calculations) */
  heightCm: number | null;

  /** Latest DEXA scan data */
  latestDexa: DexaScan | null;

  /**
   * Enhanced Athlete Mode (see User.enhancedAthleteMode). Scales volume
   * landmarks and recovery constants during program generation; never
   * scales joint-stress or injury-driven safety limits.
   */
  enhancedAthleteMode?: boolean;
}

/**
 * Recovery factors calculated from user profile
 * Used to adjust volume and frequency recommendations
 */
export interface RecoveryFactors {
  /** Volume multiplier (0.5-1.3) based on recovery capacity */
  volumeMultiplier: number;
  
  /** Frequency multiplier (0.7-1.2) based on recovery capacity */
  frequencyMultiplier: number;
  
  /** Recommended weeks between deloads */
  deloadFrequencyWeeks: number;
  
  /** Warnings about recovery limitations */
  warnings: string[];

  /**
   * What moved `volumeMultiplier` off 100%, one entry per factor, e.g.
   * "sleep 2/5 ×0.85". Empty when nothing did.
   */
  volumeReasons?: string[];
}

/**
 * Weekly progression targets within a periodization plan
 */
export interface WeeklyProgression {
  /** Week number (1-indexed) */
  week: number;
  
  /** Intensity modifier (multiplier: 1.0 = baseline) */
  intensityModifier: number;
  
  /** Volume modifier */
  volumeModifier: number;
  
  /** Target RPE range */
  rpeTarget: { min: number; max: number };
  
  /** Focus/theme for this week */
  focus: string;
}

/**
 * Complete periodization plan for a mesocycle
 */
export interface PeriodizationPlan {
  /** Selected periodization model */
  model: PeriodizationModel;
  
  /** Total weeks including deload */
  mesocycleWeeks: number;
  
  /** Week-by-week progression targets */
  weeklyProgression: WeeklyProgression[];
  
  /** Training weeks before deload */
  deloadFrequency: number;
  
  /** Deload strategy */
  deloadStrategy: DeloadStrategy;
}

/**
 * Session template for split planning
 */
export interface SessionTemplate {
  /** Day name (e.g., "Push A", "Upper") */
  day: string;
  
  /** Focus description */
  focus: string;
  
  /** Target muscle groups for this session */
  targetMuscles: MuscleGroup[];
}

/**
 * Detailed exercise entry in the exercise database
 * Includes both builder fields and progression fields
 */
export interface ExerciseEntry {
  /** Database ID (optional for backward compatibility with legacy data) */
  id?: string;
  name: string;
  primaryMuscle: string; // Can be MuscleGroup or DetailedMuscleGroup
  secondaryMuscles: string[]; // Can be MuscleGroup[] or DetailedMuscleGroup[]
  pattern: MovementPattern | 'isolation' | 'carry';
  equipment: Equipment;
  difficulty: ExerciseDifficulty;
  fatigueRating: FatigueRating;
  notes?: string;

  // Progression-related fields (optional for backwards compatibility)
  /** Default rep range [min, max] - derived from pattern if not set.
   *  A SECONDS range when exerciseType is 'duration_based'. */
  defaultRepRange?: [number, number];
  /** Default RIR target - derived from difficulty if not set */
  defaultRir?: number;
  /** Smallest weight increment in kg */
  minWeightIncrementKg?: number;
  /** Mechanic type for progression engine */
  mechanic?: Mechanic;
  /** Modality: rep_based (default when absent) or duration_based (timed) */
  exerciseType?: ExerciseType;

  // Hypertrophy scoring (Nippard methodology)
  /** Hypertrophy effectiveness score for exercise selection prioritization */
  hypertrophyScore?: HypertrophyScore;
}

/**
 * Detailed workout session with full exercise information
 */
export interface DetailedSession {
  /** Day name */
  day: string;
  
  /** Session focus description */
  focus: string;
  
  /** Exercises with full details */
  exercises: DetailedExercise[];
  
  /** Total sets in session */
  totalSets: number;
  
  /** Estimated session duration in minutes */
  estimatedMinutes: number;
  
  /** Warmup instructions */
  warmup: string[];
}

/**
 * Detailed exercise within a session
 */
export interface DetailedExercise {
  exercise: ExerciseEntry;
  sets: number;
  repRange: string;
  restSeconds: number;
  notes: string;
}

/**
 * Complete program recommendation from the AI builder
 */
export interface FullProgramRecommendation {
  /** Recommended training split */
  split: Split;
  
  /** Weekly schedule (e.g., ["Mon", "Wed", "Fri"]) */
  schedule: string[];
  
  /** Periodization plan */
  periodization: PeriodizationPlan;
  
  /** User's recovery profile */
  recoveryProfile: RecoveryFactors;
  
  /** Fatigue budget configuration */
  fatigueBudget?: FatigueBudgetConfig;
  
  /** Volume per muscle group with frequency */
  volumePerMuscle: Record<MuscleGroup, { sets: number; frequency: number }>;
  
  /** Detailed workout sessions */
  sessions: DetailedSession[];
  
  /** Full mesocycle week-by-week breakdown */
  mesocycleWeeks?: MesocycleWeek[];
  
  /** Warnings about potential issues */
  warnings: string[];
  
  /** Program notes and recommendations */
  programNotes: string[];

  /**
   * Weekly targets the generated sessions cannot hold: `wanted` is the
   * `volumePerMuscle` target, `fits` the credited sets the peak week's
   * sessions actually contain (the effective target). Absent on programs
   * generated before it existed.
   */
  volumeCaps?: Partial<Record<MuscleGroup, { wanted: number; fits: number }>>;

  /**
   * What each muscle priority did to the plan: peak-week credited sets per
   * week of the prioritized group (or head) without the priorities
   * (`before`) and with them (`after`). Absent when no priority is set.
   */
  priorityEffects?: PriorityEffect[];

  /** The per-muscle per-session ceiling the plan was built with (12 default). */
  maxSetsPerMusclePerSession?: number;
}

/** One priority's effect on the plan (FullProgramRecommendation.priorityEffects). */
export interface PriorityEffect {
  muscleGroup: MuscleGroup;
  /** Set when the priority is for one head (side delts…). */
  head?: StandardMuscleGroup;
  /** 'up' = high priority, 'down' = low. */
  direction: 'up' | 'down';
  before: number;
  after: number;
  /** Sessions a week that train the group. */
  sessionsPerWeek: number;
}

// ============ REP RANGE SYSTEM ============

/** Position of exercise within a workout session */
export type ExercisePosition = 'first' | 'early' | 'mid' | 'late';

/** DUP (Daily Undulating Periodization) day types */
export type DUPDayType = 'hypertrophy' | 'strength' | 'power';

/** Muscle fiber type dominance - affects optimal rep ranges */
export type FiberType = 'fast' | 'mixed' | 'slow';

/**
 * Rep range configuration with tempo and RIR guidance
 */
export interface RepRangeConfig {
  /** Minimum reps in range */
  min: number;
  
  /** Maximum reps in range */
  max: number;
  
  /** Target Reps in Reserve (0-4) */
  targetRIR: number;
  
  /** Tempo recommendation (format: Eccentric-Pause-Concentric-Pause, e.g., "3-1-1-0") */
  tempoRecommendation: string;
  
  /** Notes explaining the rep range selection */
  notes: string;
}

/**
 * Factors that influence rep range selection
 */
export interface RepRangeFactors {
  goal: Goal;
  experience: Experience;
  exercisePattern: MovementPattern | 'isolation' | 'carry';
  /**
   * Coarse legacy group OR a standard muscle. Widened so fine keys
   * (gastrocnemius, soleus, triceps_long, …) can reach
   * repRangeEngine.fiberTypeForMuscle — with only the legacy type here, a fine
   * muscle could never be prescribed against its own fiber profile and the
   * per-standard overrides would be unreachable dead data.
   */
  muscleGroup: MuscleGroup | StandardMuscleGroup;
  positionInWorkout: ExercisePosition;
  weekInMesocycle: number;
  totalMesocycleWeeks: number;
  periodizationModel: PeriodizationModel;
}

// ============ FATIGUE BUDGET SYSTEM ============

/**
 * Fatigue profile for a single exercise
 */
export interface ExerciseFatigueProfile {
  /** Systemic/CNS fatigue cost (0-50 typically) */
  systemicCost: number;
  
  /** Local fatigue per muscle hit (string key for flexibility with muscle group types) */
  localCost: Map<string, number>;
  
  /** Stimulus-to-Fatigue Ratio (higher = more efficient, 1.0+ is good) */
  stimulusPerFatigue: number;
  // (recoveryDays removed in #634 — computed for years, read by nothing;
  // between-session recovery belongs to services/muscleRecovery.)
}

/**
 * Configuration for session fatigue limits
 */
export interface FatigueBudgetConfig {
  /** Maximum systemic fatigue per session (typically 80-120) */
  systemicLimit: number;
  
  /** Maximum local fatigue per muscle group */
  localLimit: number;
  
  /** Minimum SFR threshold - exercises below this are "junk volume" */
  minSFRThreshold: number;
  
  /** Percentage of limit at which to warn user */
  warningThreshold: number;
}

/** Exercise efficiency rating based on SFR */
export type ExerciseEfficiency = 'optimal' | 'acceptable' | 'suboptimal' | 'junk';

/**
 * Result of checking if an exercise can be added to a session
 */
export interface ExerciseAddResult {
  allowed: boolean;
  reason?: string;
  efficiency: ExerciseEfficiency;
}

/**
 * Summary of fatigue accumulated during a session
 */
export interface SessionFatigueSummary {
  totalSystemicFatigue: number;
  systemicCapacityUsed: number;
  localFatigueByMuscle: Record<string, number>;
  averageSFR: number;
  exerciseCount: number;
  warnings: string[];
  recommendation: string;
}

// (MuscleRecoveryStatus and WeeklyMuscleVolumeStatus removed in #634 with
// fatigueBudgetEngine.WeeklyFatigueTracker, their only consumer — planning
// recovery now reads services/muscleRecovery via services/plannedRecovery.)

// ============ MESOCYCLE WEEK STRUCTURE ============

/**
 * Complete week within a mesocycle
 */
export interface MesocycleWeek {
  weekNumber: number;
  focus: string;
  intensityModifier: number;
  volumeModifier: number;
  rpeTarget: { min: number; max: number };
  sessions: DetailedSessionWithFatigue[];
  isDeload: boolean;
}

/**
 * Detailed session with fatigue tracking information
 */
export interface DetailedSessionWithFatigue {
  day: string;
  focus: string;
  exercises: DetailedExerciseWithFatigue[];
  totalSets: number;
  estimatedMinutes: number;
  warmup: string[];
  fatigueSummary: {
    systemicFatigueGenerated: number;
    systemicCapacityUsed: number;
    averageSFR: number;
    localFatigueByMuscle: Record<string, number>;
  };
}

/**
 * Detailed exercise with full fatigue and rep range information
 */
export interface DetailedExerciseWithFatigue {
  exercise: ExerciseEntry;
  sets: number;
  reps: RepRangeConfig;
  restSeconds: number;
  loadGuidance: string;
  notes: string;
  fatigueProfile: {
    systemicCost: number;
    localCost: Record<string, number>;
    sfr: number;
    efficiency: ExerciseEfficiency;
  };
}

// ============ REACTIVE DELOAD DETECTION ============

/**
 * Weekly performance data for deload detection
 */
export interface WeeklyPerformanceData {
  weekNumber: number;
  missedReps: number;
  perceivedFatigue: Rating;
  sleepQuality: Rating;
  motivationLevel: Rating;
  jointPain: boolean;
  /**
   * Severity-weighted joint-pain signal for the week (deload signal 5),
   * from joint_pain_events over the trailing window — see
   * `computeJointPainSignal` in services/deloadEngine.ts. 0-10 (capped).
   * When present it replaces the boolean's flat 10-point contribution.
   */
  jointPainScore?: number;
  /**
   * Chronic-short-sleep signal for the week (deload signal 7), from sleep_log
   * over the trailing window — see `computeSleepDebtSignal` in
   * services/deloadEngine.ts. 0-SLEEP_DEBT_MAX_SCORE (capped) fatigue-score
   * contribution; never forces a deload on its own.
   */
  sleepDebtScore?: number;
  /**
   * Human-readable evidence for the sleep signal ("Averaging 5.9h sleep over
   * the last week"), appended to the deload reasons list when present.
   */
  sleepDebtEvidence?: string | null;
  strengthDecline: boolean;
  /**
   * True when this week was a deload (light) week. Deload weeks reset the
   * deload-detector's time-since-last-deload clock, so the "overdue for deload"
   * backup trigger measures from the most recent deload rather than mesocycle
   * start. Optional/undefined = not a deload (legacy callers).
   */
  isDeload?: boolean;
  /**
   * Consecutive days (ending in this week) with HRV meaningfully below /
   * resting HR meaningfully above the user's wearable baselines — see
   * `computeWearableRecoveryState` in services/wearableRecovery.ts. A
   * sustained streak (5+ days) adds a small capped fatigue-score contribution
   * and supporting deload evidence. Absent/0 = no wearable data or no
   * deviation (normal).
   */
  wearableDeviationDays?: number;
}

/**
 * Result of checking deload triggers
 */
export interface DeloadTriggers {
  shouldDeload: boolean;
  reasons: string[];
  suggestedDeloadType: 'volume' | 'intensity' | 'full';
}

// ============ TWO-TIER MUSCLE GROUP SYSTEM ============

/**
 * Standard Muscle Groups - UI Display & Volume Tracking
 * These are what users see in the interface and what volume landmarks are
 * defined against. This array IS the count — read STANDARD_MUSCLE_GROUPS.length
 * rather than restating a number that goes stale the next time a head is split.
 *
 * Six of these are FINE members of a coarse group that is ITSELF a standard
 * muscle ('traps', 'calves', 'triceps'): upper_traps / mid_lower_traps,
 * gastrocnemius / soleus, and triceps_long / triceps_lat_med (long head vs
 * lateral+medial — the heads are programmed by shoulder position, and lateral
 * vs medial never separately, so two members, not three). Like glute_med
 * under 'glutes', a coarse 'traps', 'calves' or 'triceps' tag stays valid
 * and NEVER leaks credit into the fine members — only
 * an exercise tagged at fine grain feeds them (see FINE_MUSCLE_PARENTS in
 * app/(dashboard)/dashboard/_lib/weeklyVolume.ts).
 */
export const STANDARD_MUSCLE_GROUPS = [
  'chest_upper',
  'chest_lower',
  'front_delts',
  'lateral_delts',
  'rear_delts',
  'rotator_cuff',
  'lats',
  'upper_back',
  'traps',
  'upper_traps',
  'mid_lower_traps',
  'biceps',
  'triceps',
  'triceps_long',
  'triceps_lat_med',
  'forearms',
  'quads',
  'hamstrings',
  'glutes',
  'glute_med',
  'adductors',
  'calves',
  'gastrocnemius',
  'soleus',
  'abs',
  'obliques',
  'erectors',
] as const;

export type StandardMuscleGroup = (typeof STANDARD_MUSCLE_GROUPS)[number];

// ============ MUSCLE VOLUME AUTHORITY REGISTRY ============

/**
 * How a standard muscle relates ANATOMICALLY to its parent row.
 *
 *  - completePartition: the listed components collectively represent the
 *    parent for volume-authority purposes (calves = gastrocnemius + soleus;
 *    triceps = long head + lateral/medial).
 *  - partialRollup: the component overlaps the parent, but the listed
 *    children are NOT a complete partition. Traps: the detailed taxonomy has
 *    upper_traps and lower_traps but no mid-trap key, and rhomboid work maps
 *    to 'upper_back' (the BACK group), so trapezius stimulus provably leaks
 *    outside the traps group (e.g. seed 'Face Pull' carries upper_back and
 *    mid_lower_traps as siblings).
 *  - independent: separate anatomical / programming targets that merely share
 *    a coarse display parent. 'glutes' IS gluteus maximus (glute_max ->
 *    glutes, glute_med -> glute_med) and 'abs' IS rectus abdominis
 *    (abs_rectus -> abs, abs_obliques -> obliques).
 */
export type AnatomicalRelationship =
  | 'completePartition'
  | 'partialRollup'
  | 'independent';

/**
 * How this row's CREDITED SETS behave at runtime — deliberately separate from
 * the anatomical relationship, because they disagree.
 *
 *  - disjoint: the row receives credit that no sibling row also receives.
 *    resolveMuscleToStandard is standard-first, so a set tagged 'calves'
 *    credits ONLY the 'calves' row and never leaks into gastrocnemius/soleus.
 *  - overlapping: the row can receive credit that a sibling also receives.
 *  - independent: the row is not part of a parent/component pair at all.
 *
 * WARNING TO FUTURE ENGINEERS: `completePartition` describes ANATOMY ONLY.
 * It does NOT license summing credited rows. calves / triceps are complete
 * anatomical partitions whose standard rows are DISJOINT credited buckets:
 * the coarse row already counts capped per-exercise group credit, so adding a
 * component's credited sets on top would double-count. Read
 * `creditAggregation`, never `anatomicalRelationship`, before aggregating.
 */
export type CreditAggregation = 'disjoint' | 'overlapping' | 'independent';

/**
 * Who owns this row's volume capacity.
 *
 *  - independent: the row owns its own MEV/MAV/MRV outright.
 *  - groupCapacity: the row is the capacity owner for a parent/component
 *    family (its MRV bounds its components').
 *  - boundedComponent: a bounded compatibility SUBTARGET. It keeps its own
 *    landmark values — they still drive local stimulus floors, local status
 *    and per-muscle progression — but they are non-additive: they may never
 *    be summed with the parent as extra group capacity, and the row's MRV may
 *    never exceed the parent's MRV at the same experience level.
 *
 * Component landmarks are bounded compatibility subtargets used for local
 * stimulus and progression behavior. They are not additive partitions of
 * physiological capacity and must not be summed with the parent group
 * landmark.
 *
 * FUTURE REPLACEMENT: shared-capacity enforcement genuinely belongs at the
 * coarse group row (services/volumeBands.getEffectiveBand plus the
 * weeklyRollover group budget). The exercise-to-muscle stimulus matrix
 * tracked separately is what should eventually replace this bounded-subtarget
 * compatibility layer entirely.
 */
export type VolumeAuthority = 'independent' | 'groupCapacity' | 'boundedComponent';

export interface MuscleVolumeAuthority {
  anatomicalRelationship: AnatomicalRelationship;
  creditAggregation: CreditAggregation;
  volumeAuthority: VolumeAuthority;
  /** Set only on boundedComponent rows: the groupCapacity row that bounds it. */
  parent?: StandardMuscleGroup;
}

/**
 * TOTAL registry: one entry per StandardMuscleGroup. Completeness, parent
 * validity and the component-MRV <= parent-MRV bound are all asserted in
 * types/__tests__/muscleTaxonomy.test.ts.
 */
export const MUSCLE_VOLUME_AUTHORITY: Record<StandardMuscleGroup, MuscleVolumeAuthority> = {
  // ── Rows with no parent/component family ────────────────────────────────
  chest_upper: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  chest_lower: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  front_delts: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  lateral_delts: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  rear_delts: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  // Rotator cuff (supraspinatus/infraspinatus/teres minor/subscapularis) is a
  // first-class standard muscle, NOT a proxy on rear_delts: it is the app's
  // primary stabilizer-fatigue target (services/muscleRecovery stabilizer
  // channel) and its recovery state must never be conflated with rear-delt
  // prime-mover work. Like glute_med under 'glutes', it shares the coarse
  // 'shoulders' display parent while keeping full independent authority.
  rotator_cuff: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  lats: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  upper_back: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  biceps: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  forearms: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  quads: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  hamstrings: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  adductors: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  erectors: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },

  // 'glutes' IS gluteus maximus and 'abs' IS rectus abdominis — glute_med and
  // obliques are separate targets that merely share a coarse display parent,
  // NOT components. They keep full independent authority.
  glutes: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  glute_med: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  abs: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },
  obliques: { anatomicalRelationship: 'independent', creditAggregation: 'independent', volumeAuthority: 'independent' },

  // ── calves family: complete anatomical partition, DISJOINT credit ───────
  calves: { anatomicalRelationship: 'completePartition', creditAggregation: 'disjoint', volumeAuthority: 'groupCapacity' },
  gastrocnemius: { anatomicalRelationship: 'completePartition', creditAggregation: 'disjoint', volumeAuthority: 'boundedComponent', parent: 'calves' },
  soleus: { anatomicalRelationship: 'completePartition', creditAggregation: 'disjoint', volumeAuthority: 'boundedComponent', parent: 'calves' },

  // ── triceps family: complete anatomical partition, DISJOINT credit ──────
  // triceps_lat_med combines the lateral AND medial heads (DETAILED_TO_
  // STANDARD_MAP sends triceps_lateral and triceps_medial to the same row).
  triceps: { anatomicalRelationship: 'completePartition', creditAggregation: 'disjoint', volumeAuthority: 'groupCapacity' },
  triceps_long: { anatomicalRelationship: 'completePartition', creditAggregation: 'disjoint', volumeAuthority: 'boundedComponent', parent: 'triceps' },
  triceps_lat_med: { anatomicalRelationship: 'completePartition', creditAggregation: 'disjoint', volumeAuthority: 'boundedComponent', parent: 'triceps' },

  // ── traps family: PARTIAL rollup (no mid-trap key; rhomboid work maps to
  //    upper_back, i.e. the BACK group), DISJOINT credit ────────────────────
  traps: { anatomicalRelationship: 'partialRollup', creditAggregation: 'disjoint', volumeAuthority: 'groupCapacity' },
  upper_traps: { anatomicalRelationship: 'partialRollup', creditAggregation: 'disjoint', volumeAuthority: 'boundedComponent', parent: 'traps' },
  mid_lower_traps: { anatomicalRelationship: 'partialRollup', creditAggregation: 'disjoint', volumeAuthority: 'boundedComponent', parent: 'traps' },
};

/** Authority entry for a standard muscle. */
export function getVolumeAuthority(muscle: StandardMuscleGroup): MuscleVolumeAuthority {
  return MUSCLE_VOLUME_AUTHORITY[muscle];
}

/** True when this row is a bounded compatibility subtarget of a parent row. */
export function isBoundedComponent(muscle: StandardMuscleGroup): boolean {
  return MUSCLE_VOLUME_AUTHORITY[muscle].volumeAuthority === 'boundedComponent';
}

/**
 * The row that owns aggregate capacity for `muscle`: the parent for a bounded
 * component, otherwise the muscle itself. Used by the Bug 6 session-capacity
 * normalizer so a deprecated component MRV is never the denominator.
 */
export function capacityOwnerFor(muscle: StandardMuscleGroup): StandardMuscleGroup {
  return MUSCLE_VOLUME_AUTHORITY[muscle].parent ?? muscle;
}

/** The bounded components of a groupCapacity row (empty for every other row). */
export function boundedComponentsOf(muscle: StandardMuscleGroup): StandardMuscleGroup[] {
  return STANDARD_MUSCLE_GROUPS.filter(
    (m) => MUSCLE_VOLUME_AUTHORITY[m].parent === muscle
  );
}

/**
 * Guard for aggregation call sites: throws in dev/test when a set of muscles
 * about to be summed contains BOTH a groupCapacity row and one of its own
 * bounded components. Silent in production (a thrown error must never break a
 * user's dashboard over a reporting bug) — the dev throw plus the taxonomy
 * tests are the enforcement.
 */
export function assertNoMixedCapacityAggregation(
  muscles: readonly StandardMuscleGroup[],
  context: string
): void {
  const present = new Set(muscles);
  const offenders: string[] = [];
  for (const muscle of Array.from(present)) {
    const parent = MUSCLE_VOLUME_AUTHORITY[muscle].parent;
    if (parent && present.has(parent)) offenders.push(`${parent}+${muscle}`);
  }
  if (offenders.length === 0) return;
  const message =
    `[volume] ${context}: refusing to aggregate a group-capacity row with its own ` +
    `bounded component(s) — ${offenders.join(', ')}. Bounded component landmarks are ` +
    `non-additive subtargets, not extra group capacity.`;
  if (process.env.NODE_ENV !== 'production') throw new Error(message);
  console.error(message);
}

/**
 * Detailed Muscle Groups (34) - AI Exercise Metadata & Programming Logic
 * Used internally by the AI when completing exercise metadata, enabling smarter
 * exercise selection and muscle coverage analysis.
 */
export const DETAILED_MUSCLE_GROUPS = [
  // Chest (3)
  'chest_upper',
  'chest_lower',
  'chest_mid',
  // Delts + cuff (4)
  'front_delts',
  'lateral_delts',
  'rear_delts',
  'rotator_cuff',
  // Back (5)
  'lats',
  'upper_back',
  'rhomboids',
  'lower_traps',
  'upper_traps',
  // Spine (1)
  'erectors',
  // Triceps (3)
  'triceps_long',
  'triceps_lateral',
  'triceps_medial',
  // Biceps (4)
  'biceps_long',
  'biceps_short',
  'brachialis',
  'brachioradialis',
  // Forearms (2)
  'forearm_flexors',
  'forearm_extensors',
  // Quads (2)
  'quads_rectus_femoris',
  'quads_vastus',
  // Hamstrings (2)
  'hamstrings_biceps_femoris',
  'hamstrings_semis',
  // Glutes (2)
  'glute_max',
  'glute_med',
  // Hip (2)
  'adductors',
  'abductors',
  // Calves (2)
  'calves_gastrocnemius',
  'calves_soleus',
  // Core (2)
  'abs_rectus',
  'abs_obliques',
] as const;

export type DetailedMuscleGroup = (typeof DETAILED_MUSCLE_GROUPS)[number];

/**
 * Mapping from every DetailedMuscleGroup to its StandardMuscleGroup.
 * Totality is enforced by the Record type — no count needed here.
 */
export const DETAILED_TO_STANDARD_MAP: Record<DetailedMuscleGroup, StandardMuscleGroup> = {
  // Chest
  chest_upper: 'chest_upper',
  chest_lower: 'chest_lower',
  chest_mid: 'chest_lower',
  // Delts
  front_delts: 'front_delts',
  lateral_delts: 'lateral_delts',
  rear_delts: 'rear_delts',
  rotator_cuff: 'rotator_cuff',
  // Back
  lats: 'lats',
  upper_back: 'upper_back',
  rhomboids: 'upper_back',
  lower_traps: 'mid_lower_traps',
  upper_traps: 'upper_traps',
  // Spine
  erectors: 'erectors',
  // Triceps — detailed heads feed the fine members (long vs lateral+medial);
  // only the coarse 'triceps' token stays on the coarse standard muscle.
  triceps_long: 'triceps_long',
  triceps_lateral: 'triceps_lat_med',
  triceps_medial: 'triceps_lat_med',
  // Biceps
  biceps_long: 'biceps',
  biceps_short: 'biceps',
  brachialis: 'biceps',
  brachioradialis: 'forearms',
  // Forearms
  forearm_flexors: 'forearms',
  forearm_extensors: 'forearms',
  // Quads
  quads_rectus_femoris: 'quads',
  quads_vastus: 'quads',
  // Hamstrings
  hamstrings_biceps_femoris: 'hamstrings',
  hamstrings_semis: 'hamstrings',
  // Glutes
  glute_max: 'glutes',
  glute_med: 'glute_med',
  // Hip
  adductors: 'adductors',
  abductors: 'glute_med', // Abductors perform hip abduction, same as glute_med
  // Calves
  calves_gastrocnemius: 'gastrocnemius',
  calves_soleus: 'soleus',
  // Core
  abs_rectus: 'abs',
  abs_obliques: 'obliques',
};

/**
 * Legacy muscle group to Standard mapping (for migrating old data)
 */
export const LEGACY_TO_STANDARD_MAP: Record<string, StandardMuscleGroup[]> = {
  'chest': ['chest_upper', 'chest_lower'],
  // 'back' has never covered erectors here (the standard-first resolver means
  // a legacy 'back' tag credits only lats + upper_back). Since the erector
  // promotion that also matches the DISPLAY taxonomy — 'erectors' is its own
  // coarse group, so this map and services/volumeBands.COARSE_CHILDREN agree.
  'back': ['lats', 'upper_back'],
  'shoulders': ['front_delts', 'lateral_delts', 'rear_delts'],
  'biceps': ['biceps'],
  // Matching/filter expansion: a coarse 'triceps' target must keep matching
  // head-tagged exercises (triceps_long / triceps_lat_med) — programs,
  // pickers and injury exclusions rely on this map. Volume credit is NOT
  // affected: the standard-first resolver returns ['triceps'] for the coarse
  // token, so coarse credit never smears across the heads (traps precedent).
  'triceps': ['triceps', 'triceps_long', 'triceps_lat_med'],
  'quads': ['quads'],
  'hamstrings': ['hamstrings'],
  'glutes': ['glutes', 'glute_med'],
  'calves': ['calves', 'gastrocnemius', 'soleus'],
  'abs': ['abs', 'obliques'],
  'adductors': ['adductors'],
  'forearms': ['forearms'],
  'traps': ['traps', 'upper_traps', 'mid_lower_traps'],
  // Top-level group since the erector promotion. Identity expansion (one
  // standard muscle), which is what gives it a legacy parent at last — filters,
  // pickers and toLegacyMuscleGroup now resolve erector work to 'erectors'
  // instead of to nothing.
  'erectors': ['erectors'],
};

/**
 * Legacy muscle group to detailed mapping (for migrating exercise data)
 */
export const LEGACY_TO_DETAILED_MAP: Record<string, DetailedMuscleGroup> = {
  'chest': 'chest_lower',
  'back': 'lats',
  'shoulders': 'lateral_delts',
  'biceps': 'biceps_short',
  'triceps': 'triceps_long',
  'quads': 'quads_vastus',
  'hamstrings': 'hamstrings_biceps_femoris',
  'glutes': 'glute_max',
  'calves': 'calves_gastrocnemius',
  'abs': 'abs_rectus',
  'adductors': 'adductors',
  'forearms': 'forearm_flexors',
  'traps': 'upper_traps',
  'erectors': 'erectors',
};

// ============ MUSCLE GROUP UTILITY FUNCTIONS ============

/**
 * Convert a detailed muscle group to its standard equivalent
 */
export function toStandardMuscle(detailed: DetailedMuscleGroup): StandardMuscleGroup {
  return DETAILED_TO_STANDARD_MAP[detailed];
}

/**
 * Convert an array of detailed muscle groups to unique standard equivalents
 */
export function toStandardMuscles(detailed: DetailedMuscleGroup[]): StandardMuscleGroup[] {
  const standardSet = new Set<StandardMuscleGroup>();
  for (const d of detailed) {
    standardSet.add(DETAILED_TO_STANDARD_MAP[d]);
  }
  return Array.from(standardSet);
}

/**
 * Get all detailed muscles that map to a given standard muscle
 */
export function getDetailedMusclesFor(standard: StandardMuscleGroup): DetailedMuscleGroup[] {
  return DETAILED_MUSCLE_GROUPS.filter(
    (detailed) => DETAILED_TO_STANDARD_MAP[detailed] === standard
  );
}

/**
 * Type guard to check if a string is a valid DetailedMuscleGroup
 */
export function isDetailedMuscle(value: string): value is DetailedMuscleGroup {
  return (DETAILED_MUSCLE_GROUPS as readonly string[]).includes(value);
}

/**
 * Type guard to check if a string is a valid StandardMuscleGroup
 */
export function isStandardMuscle(value: string): value is StandardMuscleGroup {
  return (STANDARD_MUSCLE_GROUPS as readonly string[]).includes(value);
}

/**
 * Check if a string is a legacy muscle group
 */
export function isLegacyMuscle(value: string): boolean {
  return Object.keys(LEGACY_TO_STANDARD_MAP).includes(value.toLowerCase());
}

/**
 * Convert a legacy muscle to the best-guess detailed equivalent
 */
export function legacyToDetailedMuscle(legacy: string): DetailedMuscleGroup | undefined {
  return LEGACY_TO_DETAILED_MAP[legacy.toLowerCase()];
}

/**
 * Convert a legacy muscle to all matching standard equivalents
 */
export function legacyToStandardMuscles(legacy: string): StandardMuscleGroup[] {
  return LEGACY_TO_STANDARD_MAP[legacy.toLowerCase()] ?? [];
}

/**
 * Normalize a raw muscle token from the DB / user input so it can be matched
 * against the canonical taxonomies: lowercase, trimmed, spaces and hyphens
 * collapsed to underscores (e.g. "Rear Delts" -> "rear_delts").
 */
export function normalizeMuscleToken(value: string): string {
  return value.toLowerCase().trim().replace(/[\s-]+/g, '_');
}

/**
 * Resolve ANY muscle string (detailed, standard, or legacy — in any casing,
 * with spaces or underscores) to the standard muscle group(s) it maps to.
 * Returns an empty array for unrecognized tokens.
 *
 * This is the canonical resolver — volume tracking, recovery tracking, and
 * exercise matching should all agree on this mapping.
 */
export function resolveMuscleToStandard(muscle: string): StandardMuscleGroup[] {
  const token = normalizeMuscleToken(muscle);

  // Standard first: some standard ids ("glutes", "abs") are also legacy-map
  // keys, and expanding those would wrongly credit sibling muscles.
  if (isStandardMuscle(token)) {
    return [token as StandardMuscleGroup];
  }

  if (isDetailedMuscle(token)) {
    return [DETAILED_TO_STANDARD_MAP[token as DetailedMuscleGroup]];
  }

  if (isLegacyMuscle(token)) {
    return LEGACY_TO_STANDARD_MAP[token] ?? [];
  }

  return [];
}

/**
 * Whether an exercise's muscle (any format) belongs to a target muscle group
 * (any format). True when the two resolve to overlapping standard muscles —
 * e.g. muscleMatchesGroup('lateral_delts', 'shoulders') and
 * muscleMatchesGroup('chest', 'chest_upper') are both true.
 *
 * Use this instead of raw string equality when filtering exercises by muscle,
 * so legacy-coarse targets ('shoulders') keep matching precisely-tagged
 * exercises ('lateral_delts') and vice versa.
 */
export function muscleMatchesGroup(exerciseMuscle: string, targetGroup: string): boolean {
  const targetToken = normalizeMuscleToken(targetGroup);
  if (normalizeMuscleToken(exerciseMuscle) === targetToken) return true;
  const a = resolveMuscleToStandard(exerciseMuscle);
  if (a.length === 0) return false;
  // The TARGET side expands legacy-first: a 'glutes' or 'abs' filter is a
  // coarse group request and should also match glute_med / obliques
  // exercises. (The exercise side stays standard-first so a specific
  // 'glutes' exercise never counts as 'glute_med'.)
  const targetStandards = isLegacyMuscle(targetToken)
    ? LEGACY_TO_STANDARD_MAP[targetToken] ?? []
    : resolveMuscleToStandard(targetToken);
  const b = new Set(targetStandards);
  return a.some((m) => b.has(m));
}

/**
 * Expand a muscle-group filter value into every token that could appear in
 * exercises.primary_muscle for that group (legacy + standard + detailed),
 * for use with SQL `IN (...)` filters. E.g. 'shoulders' expands to
 * ['shoulders', 'front_delts', 'lateral_delts', 'rear_delts'].
 */
export function expandMuscleGroupForFilter(group: string): string[] {
  const token = normalizeMuscleToken(group);
  const expanded = new Set<string>([token]);

  const standards = isLegacyMuscle(token)
    ? LEGACY_TO_STANDARD_MAP[token] ?? []
    : resolveMuscleToStandard(token);

  for (const standard of standards) {
    expanded.add(standard);
    // Include detailed tokens (custom/AI-completed exercises may use them)
    for (const detailed of DETAILED_MUSCLE_GROUPS) {
      if (DETAILED_TO_STANDARD_MAP[detailed] === standard) expanded.add(detailed);
    }
  }

  return Array.from(expanded);
}

/**
 * Map any muscle token back to its coarse legacy MuscleGroup (e.g.
 * 'chest_upper' -> 'chest', 'lateral_delts' -> 'shoulders'). Used by legacy
 * code paths (injury heuristics, warmup selection) that reason in the
 * 13-muscle system. Returns null for unrecognized tokens.
 */
export function toLegacyMuscleGroup(muscle: string): MuscleGroup | null {
  const token = normalizeMuscleToken(muscle);
  if ((MUSCLE_GROUPS as readonly string[]).includes(token)) {
    return token as MuscleGroup;
  }
  const standards = resolveMuscleToStandard(token);
  if (standards.length === 0) return null;
  // Find the legacy group whose standard expansion contains the first match
  for (const [legacy, stds] of Object.entries(LEGACY_TO_STANDARD_MAP)) {
    if (stds.includes(standards[0])) return legacy as MuscleGroup;
  }
  // Standard muscles with no legacy parent (e.g. 'obliques'). 'erectors' HAS
  // one since its promotion — it is its own top-level group.
  return null;
}

/**
 * Display names for Standard muscle groups (user-facing)
 */
export const STANDARD_MUSCLE_DISPLAY_NAMES: Record<StandardMuscleGroup, string> = {
  chest_upper: 'Upper Chest',
  chest_lower: 'Lower Chest',
  front_delts: 'Front Delts',
  lateral_delts: 'Side Delts',
  rear_delts: 'Rear Delts',
  rotator_cuff: 'Rotator Cuff',
  lats: 'Lats',
  upper_back: 'Upper Back',
  traps: 'Traps',
  upper_traps: 'Upper Traps',
  mid_lower_traps: 'Mid/Lower Traps',
  biceps: 'Biceps',
  triceps: 'Triceps',
  triceps_long: 'Triceps Long Head',
  triceps_lat_med: 'Triceps Lateral/Medial',
  forearms: 'Forearms',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  glute_med: 'Glute Med',
  adductors: 'Adductors',
  calves: 'Calves',
  gastrocnemius: 'Gastrocnemius',
  soleus: 'Soleus',
  abs: 'Abs',
  obliques: 'Obliques',
  erectors: 'Erectors',
};

/**
 * Display names for Detailed muscle groups (for advanced UI or tooltips)
 */
export const DETAILED_MUSCLE_DISPLAY_NAMES: Record<DetailedMuscleGroup, string> = {
  chest_upper: 'Upper Chest (Clavicular)',
  chest_lower: 'Lower Chest (Sternal)',
  chest_mid: 'Mid Chest (Inner)',
  front_delts: 'Front Deltoids',
  lateral_delts: 'Lateral Deltoids',
  rear_delts: 'Rear Deltoids',
  rotator_cuff: 'Rotator Cuff',
  lats: 'Latissimus Dorsi',
  upper_back: 'Upper Back',
  rhomboids: 'Rhomboids',
  lower_traps: 'Lower Traps',
  upper_traps: 'Upper Traps',
  erectors: 'Spinal Erectors',
  triceps_long: 'Triceps (Long Head)',
  triceps_lateral: 'Triceps (Lateral Head)',
  triceps_medial: 'Triceps (Medial Head)',
  biceps_long: 'Biceps (Long Head)',
  biceps_short: 'Biceps (Short Head)',
  brachialis: 'Brachialis',
  brachioradialis: 'Brachioradialis',
  forearm_flexors: 'Forearm Flexors',
  forearm_extensors: 'Forearm Extensors',
  quads_rectus_femoris: 'Rectus Femoris',
  quads_vastus: 'Vastus Group',
  hamstrings_biceps_femoris: 'Biceps Femoris',
  hamstrings_semis: 'Semis (Semi-T & Semi-M)',
  glute_max: 'Gluteus Maximus',
  glute_med: 'Gluteus Medius',
  adductors: 'Adductors',
  abductors: 'Abductors',
  calves_gastrocnemius: 'Gastrocnemius',
  calves_soleus: 'Soleus',
  abs_rectus: 'Rectus Abdominis',
  abs_obliques: 'Obliques',
};

/**
 * Legacy muscle groups list (backwards compatibility)
 * @deprecated Use STANDARD_MUSCLE_GROUPS or DETAILED_MUSCLE_GROUPS instead
 */
export const MUSCLE_GROUPS = [
  'chest',
  'back',
  'shoulders',
  'biceps',
  'triceps',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
  'abs',
  'adductors',
  'forearms',
  'traps',
  // Promoted out of 'back': erector volume comes from hinges and squats, not
  // pulling. Kept in step with services/volumeBands.COARSE_MUSCLES — the two
  // lists are the same 14 groups (asserted in types/__tests__/muscleTaxonomy).
  'erectors',
] as const;

/**
 * Legacy MuscleGroup type (backwards compatibility)
 * @deprecated Use StandardMuscleGroup or DetailedMuscleGroup instead
 */
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

/**
 * Movement patterns for exercise classification
 */
export const MOVEMENT_PATTERNS = [
  'horizontal_push',
  'horizontal_pull',
  'vertical_push',
  'vertical_pull',
  'hip_hinge',
  'squat',
  'lunge',
  'knee_flexion',
  'elbow_flexion',
  'elbow_extension',
  'shoulder_isolation',
  'calf_raise',
  'core',
] as const;

export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number];

// ============ WARMUP READINESS TAXONOMY ============

/**
 * Canonical movement patterns for warmup readiness (warmup engine).
 *
 * This is the canonical evolution of MOVEMENT_PATTERNS above: presses are
 * split from generic "push", hinge/squat/lunge/carry stay, and isolation
 * work is typed by joint + action so pattern warmth never leaks across
 * antagonists (a triceps pushdown must not pay the pattern debt of a curl).
 * Legacy tokens resolve here via canonicalizeMovementPattern() — one
 * mapping, no parallel taxonomy.
 */
export const CANONICAL_MOVEMENT_PATTERNS = [
  'horizontal_press',
  'vertical_press',
  'horizontal_pull',
  'vertical_pull',
  'squat',
  'hinge',
  'lunge',
  'carry',
  // Isolation patterns, typed by joint + action
  'isolation_elbow_flexion',
  'isolation_elbow_extension',
  'isolation_wrist_flexion',
  'isolation_wrist_extension',
  'isolation_shoulder_abduction',        // lateral/Y raises
  'isolation_shoulder_flexion',          // front raises
  'isolation_shoulder_horizontal_abduction', // rear-delt flys, face pulls
  'isolation_shoulder_horizontal_adduction', // chest flys, pec deck
  'isolation_shoulder_extension',        // pullovers, straight-arm pulldowns
  'isolation_scapular_elevation',        // shrugs
  'isolation_knee_extension',            // leg extensions
  'isolation_knee_flexion',              // leg curls
  'isolation_ankle_plantar',             // calf raises
  'isolation_hip_abduction',
  'isolation_hip_adduction',
  'isolation_hip_flexion',               // hanging/captain's chair raises
  'isolation_spinal_flexion',            // crunches
  'isolation_spinal_extension',          // back extensions, supermans
  'isolation_spinal_rotation',           // woodchops, twists
  'isolation_anti_extension',            // planks, rollouts, dead bugs
  'isolation_anti_rotation',             // pallof press
] as const;

export type CanonicalMovementPattern = (typeof CANONICAL_MOVEMENT_PATTERNS)[number];

/**
 * ROM / joint-position demand tags (exercises.rom_demands).
 *
 * Each tag names a loaded end-range or rotational demand that generic
 * muscle warmth does NOT prepare — the warmup engine treats a demand as
 * unpaid until something in the session has loaded that same position.
 */
export const ROM_DEMAND_TAGS = [
  'overhead',               // arm loaded overhead
  'overhead_lockout',       // elbow lockout under load overhead (jerks, push press)
  'supination_pronation',   // loaded forearm/shoulder rotation (Arnold press, Zottman)
  'deep_stretch',           // loaded lengthened position (flys, preacher, overhead extension)
  'deep_knee_flexion',      // deep squat/leg-press bottom position
  'hip_hinge_deep',         // loaded end-range hip flexion (RDL, good morning)
  'spinal_flexion_loaded',  // loaded spinal flexion (Jefferson curl, cable crunch)
  'shoulder_external_rotation', // loaded external rotation (face pull, cuban press)
  'behind_back',            // behind-the-back positions
] as const;

export type RomDemand = (typeof ROM_DEMAND_TAGS)[number];

// ============ DEXA SCAN & BODY COMPOSITION ============

/**
 * Regional body composition data from a single body region
 */
export interface RegionalBodyComp {
  /** Fat mass in grams */
  fat_g: number;
  /** Lean mass in grams */
  lean_g: number;
}

/**
 * Complete regional body composition data from DEXA scan
 */
export interface DexaRegionalData {
  left_arm: RegionalBodyComp;
  right_arm: RegionalBodyComp;
  left_leg: RegionalBodyComp;
  right_leg: RegionalBodyComp;
  trunk: RegionalBodyComp;
  /** Android region (belly/abdominal) - fat only */
  android: { fat_g: number };
  /** Gynoid region (hips/thighs) - fat only */
  gynoid: { fat_g: number };
  /** Visceral adipose tissue, when the report includes it - fat only */
  vat?: { fat_g: number };
}

/**
 * Analysis of a single body part from regional DEXA data
 */
export interface BodyPartAnalysis {
  name: string;
  leanMassKg: number;
  fatMassKg: number;
  percentOfTotal: number;
  /** Symmetry score (100 = perfect symmetry between left/right) */
  symmetryScore?: number;
  status: 'lagging' | 'balanced' | 'dominant';
  recommendation?: string;
}

/**
 * Complete regional body composition analysis
 */
export interface RegionalAnalysis {
  parts: BodyPartAnalysis[];
  asymmetries: {
    /** % difference between arms (positive = right dominant) */
    arms: number;
    /** % difference between legs (positive = right dominant) */
    legs: number;
  };
  /** Upper/lower body ratio (arms lean mass / legs lean mass). Ideal: 0.35-0.45 */
  upperLowerRatio: number;
  /** Android/Gynoid fat ratio (health marker - lower is better) */
  androidGynoidRatio: number;
  laggingAreas: string[];
  dominantAreas: string[];
}

/**
 * DEXA scan entry for body composition tracking
 */
export interface DexaScan {
  id: string;
  userId: string;

  /** Date of the scan (YYYY-MM-DD) */
  scanDate: string;

  /** Total body weight in kg */
  weightKg: number;

  /** Lean mass (muscle + organs) in kg */
  leanMassKg: number;

  /** Fat mass in kg */
  fatMassKg: number;

  /** Body fat percentage */
  bodyFatPercent: number;

  /** Bone mineral content in kg (optional) */
  boneMassKg: number | null;

  /** Bone mineral density in g/cm2 (optional) */
  boneDensityGCm2?: number | null;

  /** Where the scan was performed (free text, optional) */
  facility?: string | null;

  /** Scanner make/model (free text, optional) */
  machine?: string | null;

  /** Regional body composition data (optional) */
  regionalData: DexaRegionalData | null;

  /** Notes about the scan */
  notes: string | null;

  createdAt: string;
}

/** Training phase kind for date-spanned phase tracking. */
export type PhaseType = 'bulk' | 'cut' | 'recomp' | 'maintenance';

/**
 * A date-spanned training phase (training_phases table). Unlike the
 * append-only phase_history log (current-phase switches only), these are
 * user-editable, retroactive spans with an explicit end and a target rate,
 * and they drive the Body tab's phase-aware assessment.
 *
 * Invariants enforced in application logic (services/phasePlanning.ts):
 * - A user's phases never overlap (gaps ARE allowed — untracked periods).
 * - At most one phase has endDay = null (the active phase).
 * - startDay <= endDay when endDay is present.
 * All days are localDay strings (YYYY-MM-DD); compare via lib/date/localDay.
 */
export interface TrainingPhase {
  id: string;
  userId: string;

  phaseType: PhaseType;

  /** First day of the phase (localDay YYYY-MM-DD). */
  startDay: string;

  /** Last day of the phase (localDay), or null while the phase is active. */
  endDay: string | null;

  /**
   * Signed weekly weight-change target in lb (+0.5 bulk, −1.0 cut).
   * Null for recomp/maintenance, where weight is not the goal.
   */
  targetRateLbsPerWeek: number | null;

  note: string | null;

  createdAt?: string;
  updatedAt?: string;
}

/**
 * Progress photo entry for visual body composition tracking
 */
export interface ProgressPhoto {
  id: string;
  userId: string;

  /** Date of the photo (YYYY-MM-DD) */
  photoDate: string;

  /** Storage path to the photo */
  photoUrl: string;

  /** Optional weight at time of photo in kg */
  weightKg: number | null;

  /** Optional body fat percentage at time of photo */
  bodyFatPercent: number | null;

  /** Notes about the photo */
  notes: string | null;

  /**
   * AI-estimated body fat range (display/trend only — never feeds e1RM,
   * prescription, or volume engines). Distinct from the user-entered
   * bodyFatPercent, which stays authoritative.
   */
  bfEstimateLow: number | null;
  bfEstimateHigh: number | null;
  /** When the AI estimate was generated (ISO timestamp) */
  bfEstimatedAt: string | null;

  createdAt: string;
}

/**
 * FFMI (Fat-Free Mass Index) calculation result
 */
export interface FFMIResult {
  /** Raw FFMI = lean mass (kg) / height (m)² */
  ffmi: number;
  
  /** Normalized FFMI (adjusted for height) = FFMI + 6.1 × (1.8 - height in m) */
  normalizedFfmi: number;
  
  /** Classification based on FFMI */
  classification: FFMIClassification;
  
  /** Estimated natural limit based on experience */
  naturalLimit: number;
  
  /** Percentage of natural limit achieved */
  percentOfLimit: number;
}

/** FFMI classification thresholds */
export type FFMIClassification = 
  | 'below_average'  // < 18
  | 'average'        // 18-20
  | 'above_average'  // 20-22
  | 'excellent'      // 22-23
  | 'superior'       // 23-25
  | 'suspicious';    // > 25 (likely enhanced)

/**
 * Body composition trend analysis
 */
export interface BodyCompTrend {
  /** Monthly rate of lean mass change (kg/month) */
  leanMassChangeRate: number;
  
  /** Monthly rate of fat mass change (kg/month) */
  fatMassChangeRate: number;
  
  /** Monthly rate of body fat % change */
  bodyFatChangeRate: number;
  
  /** Monthly rate of FFMI change */
  ffmiChangeRate: number;
  
  /** Trend direction */
  trend: 'gaining_muscle' | 'losing_muscle' | 'gaining_fat' | 'losing_fat' | 'recomping' | 'stable';
  
  /** Number of data points used */
  dataPoints: number;
}

/**
 * Coaching recommendation based on body composition data
 */
export interface BodyCompRecommendation {
  /** Type of recommendation */
  type: 'warning' | 'suggestion' | 'achievement' | 'info';
  
  /** Short title */
  title: string;
  
  /** Detailed recommendation */
  message: string;

  /** Priority (higher = more important) */
  priority: number;

  /**
   * The measured data that produced this recommendation (deload-advisor
   * pattern): scan count, date span, and the rates the advice rests on.
   * Trend-based recommendations must always carry this.
   */
  evidence?: string;
}

/**
 * Body composition targets
 */
export interface BodyCompTargets {
  /** Target body fat percentage */
  targetBodyFat: number;

  /** Target FFMI */
  targetFfmi: number;

  /** Estimated weeks to reach target */
  estimatedWeeks: number;

  /** Required weekly calorie adjustment */
  calorieAdjustment: number;

  /** Target direction */
  direction: 'bulk' | 'cut' | 'maintain';
}

// ============ SET QUALITY FEEDBACK & PR TRACKING ============

/**
 * PR (Personal Record) determination result
 */
export interface PRResult {
  /** Whether this qualifies as a personal record */
  isPR: boolean;
  /** Type of PR if applicable */
  type?: 'weight' | 'reps' | 'e1rm' | 'volume' | 'form';
  /** Reason code for the result */
  reason: 'new_pr' | 'form_breakdown' | 'form_regression' | 'not_better' | 'first_time';
  /** Human-readable message */
  message: string;
  /** Improvement percentage if applicable */
  improvement?: number;
}

/**
 * Criteria used to evaluate a potential PR
 */
export interface PRCriteria {
  weight: number;
  reps: number;
  repsInTank: RepsInTank;
  form: FormRating;
  e1rm?: number;
}

/**
 * Weight suggestion with form-based context
 */
export interface WeightSuggestion {
  /** Suggested weight in kg */
  weight: number;
  /** Reason for the suggestion */
  reason:
    | 'form_correction'
    | 'form_consolidation'
    | 'progression'
    | 'on_target'
    | 'intensity_reduction'
    | 'first_time';
  /** Human-readable explanation */
  message: string;
  /** Confidence level in the suggestion */
  confidence: 'high' | 'medium' | 'low';
}

/**
 * Form trend warning for exercise history
 */
export interface FormTrendWarning {
  /** Type of form issue detected */
  type: 'declining_form' | 'persistent_breakdown';
  /** Warning message */
  message: string;
  /** Suggested action */
  suggestion: string;
  /** Recommended action type */
  action: 'deload_suggested' | 'deload_required' | 'monitor';
}

/**
 * Session history for form tracking
 */
export interface SessionFormHistory {
  sessionDate: string;
  exerciseId: string;
  sets: Array<{
    weight: number;
    reps: number;
    form: FormRating;
    repsInTank: RepsInTank;
  }>;
}

// ============ UTILITY FUNCTIONS ============

/**
 * Convert Reps In Reserve to RPE
 * RIR 4+ = RPE 6, RIR 3 = RPE 7, RIR 2 = RPE 7.5, RIR 1 = RPE 9, RIR 0 = RPE 10
 */
export function rirToRpe(rir: RepsInTank): number {
  switch (rir) {
    case 4:
      return 6; // 4+ RIR = Easy
    case 2:
      return 7.5; // 2 RIR = Good
    case 1:
      return 9; // 1 RIR = Hard
    case 0:
      return 10; // 0 RIR = Maxed out
    default:
      return 10 - rir; // 3 RIR = RPE 7
  }
}

/**
 * Convert RPE to approximate Reps In Reserve
 *
 * Exact inverse of `rirToRpe` for every RepsInTank value (4→6, 3→7, 2→7.5,
 * 1→9, 0→10), so a logged RIR survives the RIR→RPE→RIR round trip — without
 * the RIR-3 bucket, a stored RPE 7 (logged RIR 3) read back as 2.
 */
export function rpeToRir(rpe: number): RepsInTank {
  if (rpe <= 6) return 4;
  if (rpe <= 7) return 3;
  if (rpe <= 8) return 2;
  if (rpe <= 9) return 1;
  return 0;
}

/**
 * Calculate form score (0-1 scale)
 * clean = 1.0, some_breakdown = 0.5, ugly = 0
 */
export function calculateFormScore(form: FormRating): number {
  switch (form) {
    case 'clean':
      return 1.0;
    case 'some_breakdown':
      return 0.5;
    case 'ugly':
      return 0;
  }
}

/**
 * Calculate average form score from an array of form ratings
 */
export function calculateAvgFormScore(forms: FormRating[]): number {
  // No form data → return conservative neutral value (0.5)
  // This avoids treating missing form feedback as "perfect form" which would
  // allow load progression without any evidence of movement quality
  if (forms.length === 0) return 0.5;
  return forms.reduce((sum, form) => sum + calculateFormScore(form), 0) / forms.length;
}

// ============ BODYWEIGHT PR & PROGRESSION ============

/**
 * PR type for bodyweight exercises
 */
export type BodyweightPRType = 'weighted' | 'assisted' | 'pure_reps';

/**
 * Personal record for bodyweight exercises
 * Tracks different types of PRs (weighted, assisted, pure BW)
 */
export interface BodyweightPR {
  type: BodyweightPRType;

  /** For weighted PRs: highest added weight */
  maxAddedWeightKg?: number;
  /** Reps achieved at max added weight */
  maxAddedWeightReps?: number;

  /** For assisted PRs: lowest assistance weight (lower = better) */
  minAssistanceWeightKg?: number;
  /** Reps achieved at min assistance */
  minAssistanceReps?: number;

  /** For pure bodyweight PRs: max reps */
  maxReps?: number;

  /** Calculated max effective load */
  maxEffectiveLoadKg?: number;
  /** Reps at max effective load */
  maxEffectiveLoadReps?: number;

  /** User's bodyweight at time of PR */
  bodyweightAtPRKg: number;

  /** Date of the PR */
  date: string;
}

/**
 * Metrics for tracking bodyweight exercise progression
 */
export interface BodyweightProgressionMetrics {
  /** Track added weight increases over time (for weighted sets) */
  addedWeightProgression: number[];

  /** Track assistance reduction over time (for assisted sets) - lower is better */
  assistanceReduction: number[];

  /** Track effective load over time */
  effectiveLoadProgression: number[];

  /** Track percentage of bodyweight being moved */
  percentBodyweightProgression: number[];
}

/**
 * Suggestion for bodyweight exercise progression
 */
export interface BodyweightProgressionSuggestion {
  type: 'graduate' | 'reduce_assistance' | 'add_weight' | 'increase_weight' | 'maintain';
  message: string;
  suggestion: string;
  /** Suggested value (new assistance weight, new added weight, etc.) */
  suggestedValue?: number;
}

/**
 * Context for bodyweight changes between sessions
 */
export interface BodyweightChangeContext {
  message: string;
  previousTotalKg: number;
  newTotalKg: number;
  suggestedAdjustment: string;
}

/**
 * Calculate percentage of bodyweight being moved
 */
export function calculatePercentBodyweight(
  effectiveLoadKg: number,
  userBodyweightKg: number
): number {
  if (userBodyweightKg <= 0) return 100;
  return Math.round((effectiveLoadKg / userBodyweightKg) * 100);
}

// ============ MUSCLE PRIORITY & IMBALANCE DETECTION ============

/**
 * Priority level for muscle group training
 * 1 = highest priority (most focus), 5 = lowest priority (maintenance only)
 */
export type MusclePriorityLevel = 1 | 2 | 3 | 4 | 5;

/**
 * Single heads a lifter can prioritize on their own, under the coarse group
 * whose weekly target carries them: the volume model's fine children
 * (services/volumeBands FINE_CHILD_MUSCLES) that have their own exercises.
 * "I couldn't target side delts separately" (UX panel): Shoulders alone was
 * too coarse for a bodybuilder bringing up one head. Every key here must be
 * in the user_muscle_priorities CHECK (asserted against the migration in
 * services/__tests__/musclePriorityVocabulary.test.ts).
 */
export const MUSCLE_PRIORITY_HEADS: Partial<Record<MuscleGroup, readonly StandardMuscleGroup[]>> = {
  chest: ['chest_upper', 'chest_lower'],
  shoulders: ['front_delts', 'lateral_delts', 'rear_delts'],
  back: ['lats', 'upper_back'],
  triceps: ['triceps_long', 'triceps_lat_med'],
  glutes: ['glute_med'],
  calves: ['gastrocnemius', 'soleus'],
  abs: ['obliques'],
  traps: ['upper_traps', 'mid_lower_traps'],
};

/** The coarse group a prioritizable head belongs to (undefined otherwise). */
export function priorityHeadParent(muscle: string): MuscleGroup | undefined {
  for (const [group, heads] of Object.entries(MUSCLE_PRIORITY_HEADS) as [MuscleGroup, readonly StandardMuscleGroup[]][]) {
    if ((heads as readonly string[]).includes(muscle)) return group;
  }
  return undefined;
}

/**
 * User's muscle group training priority preference
 */
export interface MusclePriority {
  /** Unique identifier */
  id: string;
  /** User ID */
  userId: string;
  /** Target muscle group */
  muscleGroup: MuscleGroup;
  /** Priority level: 1 = highest, 5 = lowest */
  priority: MusclePriorityLevel;
  /** Optional reason for this priority */
  reason?: string;
  /** When this priority was set */
  createdAt: string;
  /** When this priority was last updated */
  updatedAt: string;
}

/**
 * Asymmetry severity levels for bilateral measurements
 */
export type AsymmetrySeverity = 'none' | 'minor' | 'moderate' | 'significant';

/**
 * Bilateral asymmetry detection result
 */
export interface BilateralAsymmetry {
  /** Body part being measured (e.g., 'biceps', 'thighs') */
  bodyPart: 'biceps' | 'forearms' | 'thighs' | 'calves';
  /** Left side measurement in cm */
  leftCm: number;
  /** Right side measurement in cm */
  rightCm: number;
  /** Percentage difference (positive = right dominant) */
  asymmetryPercent: number;
  /** Absolute difference in cm */
  differenceCm: number;
  /** Which side is dominant */
  dominantSide: 'left' | 'right' | 'balanced';
  /** Severity classification */
  severity: AsymmetrySeverity;
  /** Training recommendation if asymmetry detected */
  recommendation?: string;
}

/**
 * Proportionality status for a body part
 */
export type ProportionalityStatus = 'underdeveloped' | 'balanced' | 'overdeveloped';

/**
 * Proportionality analysis comparing actual vs ideal measurements
 */
export interface ProportionalityAnalysis {
  /** Body part name */
  bodyPart: string;
  /** Related muscle groups */
  muscleGroups: MuscleGroup[];
  /** Actual measurement in cm */
  actualCm: number;
  /** Ideal measurement based on proportions */
  idealCm: number;
  /** Percentage of ideal achieved */
  percentOfIdeal: number;
  /** Development status */
  status: ProportionalityStatus;
  /** Training recommendation */
  recommendation?: string;
}

/**
 * Consistency status between lift performance and measurements
 */
export type LiftMeasurementStatus = 'consistent' | 'measurement_high' | 'measurement_low';

/**
 * Strength imbalance detected from lift ratios
 */
export interface StrengthImbalance {
  type: 'upper_lower' | 'push_pull' | 'anterior_posterior' | 'horizontal_vertical';
  description: string;
  severity: 'minor' | 'moderate' | 'significant';
  recommendation: string;
  /** Related muscle groups that need attention */
  laggingMuscles: MuscleGroup[];
  /** Related muscle groups that are dominant */
  dominantMuscles: MuscleGroup[];
}

/**
 * Sanity check comparing lift performance to body measurements
 */
export interface LiftMeasurementCheck {
  /** Name of the lift */
  lift: string;
  /** Lift value in kg */
  liftValueKg: number;
  /** Related body measurement */
  relatedMeasurement: string;
  /** Measurement value in cm */
  measurementCm: number;
  /** Expected measurement range based on lift */
  expectedRangeCm: [number, number];
  /** Consistency status */
  status: LiftMeasurementStatus;
  /** Explanation message */
  message: string;
}

/**
 * Complete body measurement imbalance analysis
 */
export interface ImbalanceAnalysis {
  /** Left/right asymmetries detected */
  bilateralAsymmetries: BilateralAsymmetry[];
  /** Proportionality analysis per body part */
  proportionalityAnalysis: ProportionalityAnalysis[];
  /** Lift vs measurement sanity checks */
  liftSanityChecks: LiftMeasurementCheck[];
  /** Strength imbalances from lift ratios (works without measurements) */
  strengthImbalances: StrengthImbalance[];
  /** Muscle groups identified as lagging */
  laggingMuscles: MuscleGroup[];
  /** Muscle groups identified as dominant */
  dominantMuscles: MuscleGroup[];
  /** Prioritized training recommendations */
  recommendations: string[];
  /** Overall balance score (0-100, higher = more balanced) */
  balanceScore: number;
}

/**
 * Reason for volume adjustment
 */
export type VolumeAdjustmentReason = 'lagging' | 'imbalance' | 'user_priority' | 'dominant';

/**
 * Volume adjustment for a muscle group based on analysis
 */
export interface VolumeAdjustment {
  /** Target muscle group */
  muscleGroup: MuscleGroup;
  /** Volume multiplier (1.0 = normal, 1.15 = +15%, 0.85 = -15%) */
  volumeMultiplier: number;
  /** Reason for the adjustment */
  reason: VolumeAdjustmentReason;
}

// ============ BODY COMPOSITION TARGETS ============

/**
 * Measurement targets (all in cm)
 */
export interface MeasurementTargets {
  neck?: number;
  shoulders?: number;
  chest?: number;
  upper_back?: number;
  lower_back?: number;
  left_bicep?: number;
  right_bicep?: number;
  left_forearm?: number;
  right_forearm?: number;
  waist?: number;
  hips?: number;
  left_thigh?: number;
  right_thigh?: number;
  left_calf?: number;
  right_calf?: number;
}

/**
 * Body composition target for goal-oriented training
 * Can be linked to a mesocycle for structured progression
 */
export interface BodyCompositionTarget {
  id: string;
  userId: string;

  /** Basic composition targets */
  targetWeightKg?: number;
  targetBodyFatPercent?: number;
  targetFfmi?: number;

  /** Individual measurement targets (in cm) */
  measurementTargets: MeasurementTargets;

  /** Optional link to mesocycle */
  mesocycleId?: string;

  /** Target completion date */
  targetDate?: string;

  /** Optional name like "Summer Cut" or "Bulk Phase 1" */
  name?: string;

  /** Notes about this target */
  notes?: string;

  /** Whether this is the active target */
  isActive: boolean;

  createdAt: string;
  updatedAt: string;
}

/**
 * Progress towards a body composition target
 */
export interface TargetProgress {
  /** Current weight vs target */
  weight?: {
    current: number;
    target: number;
    progress: number; // percentage (0-100+)
    remaining: number; // kg to go (can be negative if exceeded)
  };

  /** Current body fat vs target */
  bodyFat?: {
    current: number;
    target: number;
    progress: number;
    remaining: number;
  };

  /** Current FFMI vs target */
  ffmi?: {
    current: number;
    target: number;
    progress: number;
    remaining: number;
  };

  /** Individual measurement progress */
  measurements: {
    [key: string]: {
      current: number;
      target: number;
      progress: number;
      remaining: number;
    };
  };

  /** Overall progress score (average of all targets) */
  overallProgress: number;

  /** Days until target date (if set) */
  daysRemaining?: number;
}

/**
 * Target status for display
 */
export type TargetStatus = 'on_track' | 'ahead' | 'behind' | 'achieved' | 'not_started';

