# CLAUDE.md - AI Assistant Guide for HyperTrack

This document provides essential context for AI assistants working on the HyperTrack codebase.

## Project Overview

HyperTrack is a science-based hypertrophy training app with intelligent auto-regulation. It helps users track workouts, manage training volume, and optimize progression using evidence-based methodologies.

### Tech Stack
- **Framework**: Next.js 14 (App Router)
- **Language**: TypeScript (strict mode)
- **Styling**: TailwindCSS with custom design system
- **Database**: Supabase (PostgreSQL + Auth)
- **State Management**: Zustand (with persist middleware)
- **Charts**: Recharts
- **Animations**: Framer Motion
- **AI**: coaching uses xAI Grok (via the `openai` SDK, `lib/actions/coaching.ts`); nutrition, label and progress-photo AI use the Anthropic Claude API (`lib/actions/nutrition-ai.ts`)
- **Payments**: Stripe on the web; Apple in-app purchase (StoreKit 2) in the iOS app, verified server-side (`lib/apple/`, `docs/APPLE_IAP_SETUP.md`). Both write the same `subscriptions` row
- **Mobile**: Capacitor (iOS only — there is no `android/` project in the repo)
- **Testing**: Jest 30 + React Testing Library

## Project Structure

```
/app                    # Next.js App Router pages
  /(auth)              # Auth routes (login, register, forgot/reset password)
  /(dashboard)         # Protected dashboard routes (main app)
    /dashboard
      /analytics       # Analytics and progress charts
      /body-composition # Body comp tracking (DEXA, measurements)
      /discover        # Discover shared workouts (HIDDEN — see Social Features)
      /feed            # Social activity feed (HIDDEN — see Social Features)
      /glossary        # Training terminology
      /history         # Workout history
      /learn           # Educational content (exercise science, RPE, etc.)
      /mesocycle       # Mesocycle planning
      /nutrition       # Nutrition tracking
      /pricing         # Subscription plans
      /settings        # User settings
      /templates       # Workout templates
      /workout         # Active workout sessions
  /(onboarding)        # User onboarding flow
  /api                 # API routes
    /integrations      # Wearable integrations (Fitbit)
    /stripe            # Payment webhooks and checkout

/components            # React components
  /analytics           # Charts (E1RMGraph, VolumeChart, FFMIGauge, WeightGraph)
  /coaching            # AI coaching UI (ImbalanceAlert, PercentileChart, StrengthLevelBadge)
  /dashboard           # Dashboard cards (ActivityCard, CardioTracker, BloodPressureCard)
  /exercises           # Exercise management (CreateCustomExercise, FormCuesEditor)
  /nutrition           # Nutrition (MacroCalculator, BarcodeScanner, TDEEDashboard)
  /providers           # React providers (ServiceWorker, NativeAppBehavior, SplashProvider)
  /settings            # Settings components (ImportExport, GymEquipment, MusclePriority)
  /social              # Social features (HIDDEN in the app — see Social Features)
    /feed              # Activity feed (ReactionBar, CommentSection)
    /follow            # Follow system
    /leaderboards      # Leaderboard tables and rankings
    /profile           # User profiles and avatars
    /sharing           # Workout sharing
  /subscription        # Subscription UI (UpgradePrompt, PricingCard)
  /ui                  # Base UI (Button, Card, Modal, Input, Toggle, Accordion)
  /wearables           # Wearable integration (WearableConnectionsScreen)
  /workout             # Workout components (SetInputRow, RestTimer, ExerciseCard, PlateCalculator)

/hooks                 # Custom React hooks
  useActivityFeed.ts   # Social activity feed
  useAdaptiveVolume.ts # Adaptive volume tracking
  useBestLifts.ts      # Personal records
  useComments.ts       # Social comments
  useEducationPreferences.ts # Learning preferences
  useExerciseHistory.ts # Historical exercise data
  useExercisePreferences.ts # User exercise preferences
  useFollow.ts         # Social follow system
  useLeaderboard.ts    # Leaderboard data
  useMuscleRecovery.ts # Muscle recovery status
  usePWA.ts            # PWA detection and features
  useReactions.ts      # Social reactions
  useRestTimer.ts      # Rest timer functionality
  useSharedWorkouts.ts # Shared workout discovery
  useSubscription.ts   # Subscription status
  useSupabase.ts       # Supabase client hook
  useUserPreferences.ts # User preferences with unit conversion
  useWeeklyVolume.ts   # Volume tracking per muscle group
  useWorkoutTimer.ts   # Workout duration timer

/lib                   # Utilities and integrations
  /actions             # Server actions (coaching, nutrition, tdee, wearable)
  /body-composition    # P-ratio calculations
  /content             # Static content (learnContent)
  /exercises           # Exercise AI completion
  /integrations        # Wearable integrations (Fitbit, HealthKit, Google Fit)
  /migrations          # Data migrations (bodyweight sets, set feedback)
  /nutrition           # TDEE and macro calculations (adaptive, dynamic targets)
  /supabase            # Supabase client (server.ts, client.ts, middleware.ts)
  /training            # Training logic (coachingService, exercise-safety, programEngine)
  /utils               # Utility modules (pwa-detection)
  errors.ts            # Error handling utilities
  social.ts            # Social features utilities (hidden feature)
  socialFeatures.ts    # SOCIAL_FEATURES_ENABLED flag + hidden-route redirects
  stripe.ts            # Stripe integration
  subscription.ts      # Subscription utilities
  utils.ts             # Common utilities (weight conversion, date formatting)
  validation.ts        # Input validation
  weightUtils.ts       # Weight-specific utilities
  workout-sharing.ts   # Workout sharing utilities

/services              # Pure business logic (NO database calls)
  bodyCompEngine.ts    # Body composition analysis (FFMI)
  bodyProportionsAnalytics.ts # Body proportions analysis
  coachingContextService.ts # AI coaching context
  coachingEngine.ts    # AI coaching logic
  deloadEngine.ts      # Deload recommendations
  discomfortTracker.ts # Pain/discomfort tracking
  equipmentFilter.ts   # Equipment-based exercise filtering
  exercisePreferencesService.ts # Exercise preference management
  exerciseSafety.ts    # Exercise safety checks
  exerciseService.ts   # Exercise data service
  exerciseSwapper.ts   # Exercise swap suggestions
  fatigueBudgetEngine.ts # Fatigue budget calculations
  fatigueEngine.ts     # Readiness and fatigue tracking
  fatSecretService.ts  # FatSecret API integration
  goalPresets.ts       # Goal-based presets
  importExport.ts      # Data import/export
  injuryAwareSwapper.ts # Injury-aware exercise swapping
  measurementImbalanceEngine.ts # Muscle imbalance detection
  mesocycleBuilder.ts  # Mesocycle program generation
  openFoodFactsService.ts # OpenFoodFacts API
  performanceTracker.ts # Performance metrics
  plateauDetector.ts   # Plateau detection algorithms
  progressionEngine.ts # Auto-progression calculations
  regionalAnalysis.ts  # Regional body composition
  repRangeEngine.ts    # Rep range recommendations
  rpeCalibration.ts    # RPE calibration
  sanityChecks.ts      # Data sanity checks
  sessionBuilderWithFatigue.ts # Fatigue-aware session building
  setPrescription.ts   # Set prescription logic
  usdaService.ts       # USDA food database
  volumeTracker.ts     # Weekly volume calculations
  weightEstimationEngine.ts # Weight estimation for new exercises

/stores                # Zustand state stores
  exerciseStore.ts     # Exercise library cache
  userStore.ts         # User profile and preferences
  workoutStore.ts      # Active workout session state

/types                 # TypeScript interfaces
  coaching.ts          # AI coaching types
  database.ts          # Supabase database types
  database-queries.ts  # Database query types
  education.ts         # Educational content types
  nutrition.ts         # Nutrition tracking types
  schema.ts            # Core domain types (User, Exercise, SetLog, etc.)
  social.ts            # Social feature types
  templates.ts         # Workout template types
  training.ts          # Training-specific types
  user-exercise-preferences.ts # Exercise preference types
  wearable.ts          # Wearable integration types

/supabase              # Database migrations and seeds
  /migrations          # SQL migration files (chronologically ordered)
  seed.sql             # Exercise library seed data

/docs                  # Documentation
  BEGINNER_ONBOARDING_PLAN.md
  EXERCISE_VIDEOS_SETUP.md
  MACRO_CALCULATOR_V3.3_INTEGRATION.md
  SOCIAL_FEATURES_PLAN.md
  SOCIAL_FEATURES_SETUP.md
  SOCIAL_FEATURES_STATUS.md
```

## Key Concepts

### Volume Landmarks
The app tracks training volume using research-based landmarks:
- **MEV** (Minimum Effective Volume): Minimum sets to maintain muscle
- **MAV** (Maximum Adaptive Volume): Optimal training zone
- **MRV** (Maximum Recoverable Volume): Upper limit before excessive fatigue

### Progression Hierarchy
The conceptual progression hierarchy is:
1. **Load progression**: Increase weight when hitting rep targets
2. **Rep progression**: Add reps before increasing weight
3. **Set progression**: Add sets within mesocycle
4. **Technique progression**: Maintain for consolidation

In the LIVE app, weight/rep **suggestions** come from
`services/setRecommender.ts` (e1RM-anchored, with recency decay via
`services/suggestionEngine/e1rmAnchor.ts`), falling back to
`weightEstimationEngine.quickWeightEstimate` for true cold starts.
Progression / PR detection happens inline in the workout page
(`app/(dashboard)/dashboard/workout/[id]/page.tsx`) and `SessionSummary`,
using `progressionEngine`'s set-quality helpers. The older
`progressionEngine.calculateNextTargets` orchestrator (and its
`recommendNextSet` / `checkForPR` siblings) has been deleted — see
docs/WEIGHT_REP_ENGINE_AUDIT.md §Remediation.

### Set Quality Classification
Based on RPE analysis in `types/schema.ts`:
- **Junk**: RPE <= 5 (too easy, not stimulative)
- **Effective**: RPE 6-7 (contributing to volume)
- **Stimulative**: RPE 7.5-9.5 (optimal for hypertrophy)
- **Excessive**: RPE 10 (may impair recovery)

### Set Feedback System
Users provide structured feedback per set:
- **RIR (Reps In Reserve)**: 4+ = Easy, 3 = Good, 2 = Good, 1 = Hard, 0 = Maxed Out
- **Form Rating**: clean, some_breakdown, ugly
- **Discomfort**: Optional pain/discomfort logging by body part

### Hypertrophy Scoring
Based on Jeff Nippard's methodology, exercises are rated:
- **Tier**: S (best) through F (worst) for hypertrophy
- **Stretch Under Load**: 1-5 rating for lengthened position tension
- **Resistance Profile**: 1-5 rating for consistent resistance
- **Progression Ease**: 1-5 rating for overload potential

### Periodization Phases
- **Hypertrophy**: Higher reps, moderate intensity
- **Strength**: Lower reps, higher intensity
- **Peaking**: Very low reps, highest intensity
- **Deload**: Reduced volume and intensity for recovery

### Training Schedules

A mesocycle's calendar has two shapes, both resolved by
`lib/training/trainingSchedule.ts` (pure — no DB, no I/O):

- **`fixed_days`** — `preferred_workout_days` repeats every week. No weekday is
  privileged: weekend-only and weekend-inclusive schedules are first-class in
  the picker (`WorkoutDaySelector`), which also offers a shift control to
  rotate any preset onto the user's actual week.
- **`interval`** — train every `training_interval_days` days counting from
  `mesocycles.start_date`. "Every other day" is 3.5 sessions/week and lands on
  different weekdays each week, so it *cannot* be written as a set of weekdays;
  this mode exists for exactly that reason. The split rotates continuously
  rather than re-pinning to weekdays.

Either mode can run **two-a-day** (`sessions_per_day = 2`): each training date
carries two consecutive slots of the split rotation, resolved by
`resolveScheduledSlots` / `getWorkoutsForDate` (the singular forms return the
date's FIRST session). `days_per_week` counts SESSIONS per week — a 7-day
two-a-day block stores 14 — so the count-based progression math
(`sessionIndexFromCompleted`, week rollover) needs no special casing.

Rules:
1. **Always go through `buildTrainingSchedule(row)` + `getWorkoutForDate(splitType, date, schedule)`.**
   Never re-derive a schedule from `days_per_week`/`preferred_workout_days`
   directly, and never key scheduling off a bare day-of-week number — that form
   silently cannot represent interval schedules. `getWorkoutForDay` remains only
   as a fixed-day convenience wrapper.
2. Any query whose result feeds a schedule must select `schedule_mode`,
   `training_interval_days`, `sessions_per_day` and `start_date` alongside
   `preferred_workout_days`.
3. `days_per_week` stays a whole number in interval mode
   (`intervalDaysPerWeek()` rounds 7/N) because the program, volume and
   progression math plan in whole sessions per week. The interval drives the
   calendar; `days_per_week` drives the plan.
4. Import from `@/lib/training/trainingSchedule`, not the re-export on
   `startMesocycleSession`, unless you also need the session-start path — the
   re-export drags its dependencies into the bundle.
5. Schedule previews should show **dates**, not a Mon–Sun grid; a rolling
   cadence has no fixed weekday to render.

## Development Commands

```bash
# Development
npm run dev          # Start development server (localhost:3000)

# Testing
npm test             # Run Jest tests
npm run test:watch   # Run tests in watch mode
npm run test:coverage # Run tests with coverage report

# Build & Lint
npm run build        # Build for production
npm run lint         # Run ESLint

# Database (Supabase)
npx supabase start   # Start local Supabase
npx supabase db push # Push migrations
npx supabase db reset # Reset and reseed database

# Mobile (Capacitor)
npm run cap:sync     # Sync web assets to native projects
npm run cap:ios      # Open iOS project in Xcode
npm run cap:android  # Open Android project in Android Studio (no android/ project exists yet — run `npx cap add android` first)
npm run cap:run:ios  # Build and run on iOS device/simulator
npm run cap:run:android # Build and run on Android device/emulator
npm run cap:livereload:ios # Run iOS with live reload
npm run cap:livereload:android # Run Android with live reload
```

## Code Conventions

### TypeScript Patterns

1. **All weights stored in kg**: Convert for display using `lib/utils.ts`:
   ```typescript
   import { formatWeight, inputWeightToKg } from '@/lib/utils';

   // Display: formatWeight(weightKg, userPreference.units)
   // Storage: inputWeightToKg(inputValue, 'lb') -> kg
   ```

2. **Date handling**: Use local timezone, not UTC:
   ```typescript
   import { getLocalDateString } from '@/lib/utils';

   // YYYY-MM-DD in local timezone
   const today = getLocalDateString();
   ```

   **"Now" comes from `lib/clock`, not `new Date()`.** Any read of the current
   time that can influence behaviour — prescription, fatigue/recovery,
   progression, trends, staleness windows — or that is persisted as a record
   timestamp must go through `now()` / `today()` from `@/lib/clock`, or through
   a helper whose default already does (`getLocalDateString`, and everything in
   `lib/date/localDay`). Purely visual reads (animations, the rest-timer
   readout, relative-time labels) may keep using `new Date()`.

   The point is that a simulated user can be moved through months of training
   time (`setClock` + `test-utils/clock.ControllableClock`) and every date
   bucket moves with it. `lib/clock.ts` documents what a "day" means; note that
   advancing a day is a CALENDAR-day move, not +24h — those differ by an hour
   twice a year and an evening session would drift onto the wrong local day.

3. **Services are pure functions**: No database calls in `/services`. Pass data as input:
   ```typescript
   // GOOD: Pure function
   export function calculateSetQuality(input: CalculateSetQualityInput): { quality: SetQuality }

   // BAD: Database call inside service
   export async function calculateSetQuality(userId: string) { /* db call */ }
   ```

   `@/lib/clock` is the one sanctioned exception, and only as a **default**:
   `now: Date = clockNow()` keeps the function pure for any caller that passes
   a time, while a zero-argument call follows simulated time. Prefer a required
   `now` parameter for anything genuinely time-dependent —
   `computeMuscleRecovery(history, muscle, now, config)` and `deloadEngine` are
   the model. Never read the clock in the middle of a calculation when it could
   have been a parameter.

4. **Type imports from schema.ts**: Use the canonical types:
   ```typescript
   import type { SetLog, Exercise, ProgressionTargets } from '@/types/schema';
   ```

### Component Patterns

1. **Path aliases**: Use `@/` prefix for absolute imports:
   ```typescript
   import { Button } from '@/components/ui';
   import { useUserStore } from '@/stores';
   ```

2. **Zustand stores**: Use selectors to minimize re-renders:
   ```typescript
   const units = useUserStore((state) => state.user?.preferences.units ?? 'kg');
   ```

3. **Server Components vs Client Components**:
   - Dashboard pages are mostly Server Components
   - Interactive components use `'use client'` directive
   - Data fetching happens at the page level

### Database Patterns

1. **Supabase client creation**:
   - Server: `import { createClient } from '@/lib/supabase/server'`
   - Client: `import { createClient } from '@/lib/supabase/client'`

2. **Row Level Security (RLS)**: All tables use RLS. User data filtered by `user_id`.

3. **Migration naming**: `YYYYMMDD000XXX_description.sql`
4. **Exercise names**: stock names are unique only via a partial index, so upserts into `exercises` must use `ON CONFLICT (name) WHERE is_custom IS NOT TRUE`. Custom exercises are private to `created_by` (unique per owner, and may not reuse a stock name).

## Testing Guidelines

Tests are located in `__tests__` directories or as `.test.ts(x)` files.

### Coverage Requirements (from jest.config.js)

| File/Module | Lines | Functions | Branches | Statements |
|-------------|-------|-----------|----------|------------|
| `lib/utils.ts` | 55% | 40% | 75% | 55% |
| `services/progressionEngine.ts` | 70% | 60% | 50% | 70% |
| `services/volumeTracker.ts` | 70% | 60% | 50% | 70% |
| `services/fatigueEngine.ts` | 70% | 60% | 50% | 70% |
| `services/plateauDetector.ts` | 70% | 60% | 50% | 70% |
| `services/deloadEngine.ts` | 70% | 60% | 50% | 70% |
| `services/exerciseSwapper.ts` | 70% | 60% | 50% | 70% |
| `services/mesocycleBuilder.ts` | 70% | 60% | 50% | 70% |
| `services/bodyCompEngine.ts` | 70% | 60% | 50% | 70% |

### Test Patterns
```typescript
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Use the user-event library for interactions
const user = userEvent.setup();
await user.click(screen.getByRole('button'));
```

## Key Files to Understand

| File | Purpose |
|------|---------|
| `services/progressionEngine.ts` | Set quality, E1RM, warmup protocols, PR detection, periodization phase |
| `services/weightEstimationEngine.ts` | Live next-set weight suggestions (`quickWeightEstimate`) + 1RM estimation |
| `services/fatigueEngine.ts` | Readiness and fatigue tracking |
| `services/volumeTracker.ts` | Weekly volume calculations per muscle |
| `services/mesocycleBuilder.ts` | Mesocycle program generation |
| `lib/training/trainingSchedule.ts` | Which calendar dates a mesocycle trains on (see Training Schedules) |
| `services/injuryAwareSwapper.ts` | Exercise swapping considering injuries |
| `types/schema.ts` | All domain types and enums |
| `lib/utils.ts` | Weight conversion, date formatting utilities |
| `stores/userStore.ts` | User state and preferences management |
| `lib/supabase/middleware.ts` | Session handling for auth |
| `app/(dashboard)/layout.tsx` | Protected route wrapper |

## Common Tasks

### Adding a New Exercise Field
1. Update `types/schema.ts` (Exercise interface)
2. Update `types/database.ts` (database types)
3. Create migration in `supabase/migrations/`
4. Update affected services and components

### Adding a New Muscle Group
1. Update `MUSCLE_GROUPS` const in `types/schema.ts`
2. Update `DEFAULT_VOLUME_LANDMARKS` for all experience levels
3. Add to exercise seed data if needed

### Creating a New Dashboard Page
1. Create page at `app/(dashboard)/dashboard/[name]/page.tsx`
2. Page is Server Component by default
3. Use client components for interactive parts

### Adding a New Service
1. Create file in `/services` directory
2. Keep it as pure functions (no DB calls)
3. Add corresponding types in `/types` if needed
4. Add tests in `/services/__tests__/`
5. Add coverage threshold in `jest.config.js`

### Working with Social Features
**The community features are HIDDEN** (`SOCIAL_FEATURES_ENABLED = false` in
`lib/socialFeatures.ts`): activity feed, discover/shared workouts, public
profiles, follows, user search, leaderboards, comments and reactions. Users
sharing content with each other brings in App Store Guideline 1.2 (report,
block, filter, moderation), so the app ships without it.

- The code, tables, migrations and data are all kept. Don't drop social tables
  or delete the code without a separate decision.
- `lib/supabase/middleware.ts` redirects every route in
  `SOCIAL_ROUTE_PREFIXES` to `/dashboard` (and `/onboarding/profile` to the
  next onboarding step), so typed URLs and `hypertrack://` deep links can't
  reach them. A new social route must be added to that list.
- Entry points (More page, Sidebar, the workout page's share-to-feed button,
  onboarding's username step) check `SOCIAL_FEATURES_ENABLED`. Don't add a
  new link to a social screen without the same check.
- Not social, and kept: "Copy summary" on the session summary (the OS share
  sheet, nothing posted in-app) and the strength percentiles (static
  strength-standard tables, not other users' data).
- To restore: set the flag to `true` — after adding Guideline 1.2 tooling.
- Components live in `/components/social`, hooks `useFollow`, `useReactions`,
  `useComments`, `useActivityFeed`, types in `types/social.ts`, and history in
  `docs/SOCIAL_FEATURES_*.md`.

## Environment Variables

```env
# Required
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# AI Coaching (Elite tier) - uses xAI Grok
XAI_API_KEY=

# Nutrition / label / progress-photo AI - uses Anthropic Claude
ANTHROPIC_API_KEY=

# Payments
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=

# Mobile (Capacitor)
NEXT_PUBLIC_APP_URL=  # Production URL for Capacitor

# Wearables (optional)
FITBIT_CLIENT_ID=
FITBIT_CLIENT_SECRET=
```

## Important Warnings

1. **Never expose server-side keys**: `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `XAI_API_KEY`, and `ANTHROPIC_API_KEY` are server-only

2. **Weight units**: Always store in kg, convert only for display

3. **RIR/RPE conversion**: The app uses RIR (Reps In Reserve) for user input but converts to RPE internally. See `rirToRpe()` in `types/schema.ts`

4. **Pure services**: `/services` files must not import Supabase client or make API calls

5. **Bodyweight exercises**: Use `effectiveLoadKg` (bodyweight +/- modifications) for progression tracking

6. **Database constraints**: Check migrations for constraints (e.g., reps have upper bounds of 999)

7. **Motion capture is a parallel telemetry stream** (experimental,
   `users.motion_capture_enabled`, off by default): `services/shared/motion/`
   (pure signal processing), `lib/motion/` (sensors/persistence),
   `components/motion/` + `app/(dashboard)/dashboard/motion/`. It is
   display-only: it must NOT import or feed e1RM, the prescription engine,
   or the volume model — enforced by
   `services/shared/motion/__tests__/importGuard.test.ts`. A `MotionCapture`
   references a set by id (sets know nothing about motion) and must always
   reference a `MachineCalibration`. Raw IMU buffers are only persisted when
   `users.motion_capture_raw_retention` is on, capped per session.
   The velocity → estimated-RIR line (`services/shared/motion/velocityRir.ts`,
   MVT-based) is the ONE sanctioned cross-session comparison, still
   display-only; its motion⋈set_logs label join lives OUTSIDE the feature
   dirs in `hooks/useVelocityRirProfiles.ts` — motion modules never touch
   set tables.
   In-workout capture is an explicit Start/Stop on the active set row
   (`components/motion/useMotionSetCapture.ts`, pure half in
   `services/shared/motion/manualCapture.ts`). Every capture is CLEANED
   before anything reads it (`captureGating.ts`: pause split, setup /
   re-rack artifact rejection vs the median of all detected reps, PC1
   recomputed over clean reps) and confidence-gated; a low-confidence
   capture yields no velocity claims and no technique cues.
   **Coach feedback** (`coachFeedback.ts`) replaces the old Observations:
   deterministic findings, each carrying the reps/numbers that triggered
   it — no finding, no sentence (a test checks every number in every cue
   comes from its evidence). Optional LLM phrasing
   (`NEXT_PUBLIC_MOTION_COACH_LLM`, off by default) only rewords findings
   and is discarded if it adds any number. Sanctioned couplings:
   - **Rep prefill.** Stop prefills the active rep FIELD (or offers the
     count). The typed number is what gets logged; motion never writes a set.
   - **RIR prefill.** Stop also preselects the active RIR CHIP from
     `estimateSetRir` (`services/shared/motion/sensorRir.ts`): the learned
     MVT profile when usable (its refusal is respected), else the
     velocity-loss zone via `MOTION_SET_CONFIG.coach.zoneRir`;
     low-confidence captures give nothing. A chip the lifter already
     tapped is never overwritten (offered instead). This is the one path
     by which motion reaches a logged effort, so it is contained: an
     untouched prefill logs `feedback.rirSource = 'sensor'`, which (a)
     excludes the set from MVT labels (`useVelocityRirProfiles`), (b)
     gives the coach no logged RIR to cross-check, and (c) is dropped by
     any RIR edit (`buildSetEditPatch`).
   - **Set-row tint.** A logged normal working set's sensor icon (and a
     thin left bar) is tinted by `velocityTargetFit(zone, targetRir)`:
     green when the velocity loss matches what the target RIR implies,
     amber when it slowed more, neutral when less or when the capture is
     low-confidence. Relative to the target, never an absolute "good".
   - **Next-set call.** `services/setRecommendationLine.ts` (outside the
     feature dirs) phrases the prescription engine's own output; the
     SuggestionBanner is its single home ("{verdict} → W × R"). The effort
     finding may only turn an engine "add" into "hold" (near-failure
     velocity vs logged RIR ≥ 2) — never adds load.
   - **Cross-session.** Besides velocityRir, the coach compares against
     the same set number last session, same calibration: rep-by-rep mean ω
     at the same load only; at ANY load, how much each set slowed
     (velocity loss is relative to the set's own first reps); and, only at
     a heavier load and only in that direction, whether the opening reps
     held their speed. The earlier capture must pass the same confidence gate as today's. (No in-session "vs last set": fatigue alone makes
     the next set slower.) The set_logs join for it lives in
     `hooks/useMotionCaptureHistory.ts`, outside the feature dirs.
   Persisted captures carry a cleaning snapshot (`analysis_metrics.cleaned`,
   `cleaningVersion`); older captures are reprocessed from raw if it exists,
   otherwise shown uncoached. Coaching waits for a logged effort (RIR chip
   or RPE). A >5 s pause splits the capture; the split costs confidence
   only if the kept block disagrees with (or can't be checked against) the
   logged rep count. Where a pause sits comes from `exercises.pause_point`,
   else movement pattern, else "between reps". All thresholds: `MOTION_SET_CONFIG`
   (`services/shared/motion/motionSetConfig.ts`).

## Loading States & Data Caching (cached-first)

Dashboard data views use a **cached-first / stale-while-revalidate** model via
React Query. Follow this so navigation stays instant and we don't regress to
blocking spinners.

- **Single cache layer**: React Query only. The `QueryProvider`
  (`components/providers/QueryProvider.tsx`) is mounted once at the dashboard
  shell (`app/(dashboard)/layout.tsx`) with `QueryClientProvider` +
  `PersistQueryClientProvider`. Do **not** add SWR or a second `QueryClient`.
- **Full-viewport loaders are for cold start only.** A full-screen
  `LoadingAnimation`/`FullPageLoading` may render **only** on the first-ever
  load with an empty persisted cache. Every revisit, day/param switch, or warm
  reload must render cached data or region-scoped skeletons — never a
  full-page spinner. Gate the cold-start branch like:
  `if (isLoading && !query.data && !isRestoring)` (see `useIsRestoring`), and
  reserve a `*-full-loading` testid for that branch so the guardrail test can
  assert it never appears on a revisit.
- **New data views**: fetch with `useQuery`, not `fetch`-in-`useEffect` +
  early-return spinner. Key by a stable, `PERSISTED_QUERY_PREFIXES`-prefixed
  key (`lib/query/queryClient.ts`) if it should survive reloads.
- **Cache policy**: immutable-in-practice data (past nutrition days, completed
  history, DEXA scans, exercise catalog, a template's contents) gets a long
  `staleTime` (`IMMUTABLE_GC_TIME`) + explicit invalidation on edit. Live data
  (today's totals) gets a short `staleTime` with background refetch. Param
  switches use `placeholderData: keepPreviousData` so the page never unmounts
  to a spinner; skeleton only the numbers via `isPlaceholderData`.
- **Mutations** must keep the cache correct: `queryClient.setQueryData` for
  optimistic updates (see the nutrition/exercises/history pages) or
  `invalidateQueries` on edits, so a revisit never shows stale data. Never
  disturb the active-workout Zustand/outbox state — it is out of scope.
- **Exemplar**: the Eat page (`app/(dashboard)/dashboard/nutrition/page.tsx`)
  and its hooks (`hooks/useNutritionData.ts`).
- **Guardrail test**: `ux-audit/verify/lib.mjs#assertNoReloadSpinner` fails if
  a page's loading testid appears on an SPA revisit; per-surface specs live in
  `ux-audit/verify/`.

## Claude Connector (MCP)

`/mcp` is a read-only MCP server so Claude can answer questions from a
user's own data. Add `https://www.hypertrack.app/mcp` as a custom connector.

- **Auth**: Supabase Auth is the OAuth 2.1 server (must be enabled on the
  project, with authorization path `/oauth/consent` and dynamic client
  registration). `lib/mcp/auth.ts` verifies the bearer token;
  `app/.well-known/oauth-protected-resource/*` advertises the issuer;
  `app/oauth/consent/page.tsx` is the approve/deny screen.
- **Tools** (`lib/mcp/tools.ts`): every call builds a Supabase client from the
  caller's token, so RLS scopes it to their rows; each query also filters by
  user id. All tools are read-only. Add write tools only deliberately, with
  `readOnlyHint: false` and the consent copy updated to match.
- **Shaping** (`lib/mcp/summaries.ts`): pure, tested helpers. Report logged
  loads with `formatLoad` (exact), never `formatWeight` (rounds to 2.5), and
  never print a duration exercise's `reps` (seconds) as a rep count.
- **Read-only is enforced below the tools.** A connected app holds a real
  user access token and could call the Data API directly, so
  `20261113000001_oauth_client_read_only.sql` rejects every non-GET Data API
  request and every Storage write from a token with a `client_id` claim
  (OAuth-client tokens have one; first-party sign-ins do not), and the
  middleware returns 403 for such a token presented as a session cookie.
  Apply that migration BEFORE enabling the OAuth server. A write tool would
  have to go through a deliberate, narrow server-side path, not a relaxed
  policy.
- `/mcp`, `/.well-known` and `/oauth/consent` are public routes in
  `lib/supabase/middleware.ts`: the connector authenticates with a bearer
  token, never a session cookie.

## CI/CD

GitHub Actions workflow (`.github/workflows/test.yml`):
- Runs on push/PR to main/master
- Node.js 20
- Runs type-check, lint, one Jest run with coverage thresholds (`npm run test:coverage`), and the fast simulation suite
- Uploads coverage reports as artifacts

## Mobile App (Capacitor)

The app ships on iOS via Capacitor (the `cap:*android` scripts and `@capacitor/android` dependency exist, but there is no `android/` project):
- **App ID**: `app.hypertrack.workout`
- **Web Dir**: `native-shell` (only the bundled offline page, `server.errorPath`; the app loads the production URL)
- **Production URL**: `https://www.hypertrack.app` (the canonical host; `hypertrack.app` 308-redirects to it, and Capacitor hands a cross-host navigation to Safari)

### Native Features
- Offline fallback page bundled in the app (`native-shell/offline.html`)
- Status bar customization
- Splash screen with dark theme (#0a0a0a)
- `ios.scheme: 'HyperTrack'` is the webview's local URL scheme, not a deep link. The `hypertrack://` URL scheme is registered in `Info.plist`; there are no universal links (no associated domains / AASA)

### Development Workflow
1. Make changes to the web app
2. Build: `npm run build`
3. Sync: `npm run cap:sync`
4. Test: `npm run cap:run:ios`
5. For live development: `npm run cap:livereload:ios`

## Simulated-User Testing Harness (`simulation/`)

A deterministic, persona-driven harness that runs virtual users against the
REAL prescription, volume, fatigue/recovery, progression and trend code over
simulated months. It detects state corruption, accounting errors, temporal
bugs, stale references, non-deterministic engine behaviour, violated
prescription contracts, and long-horizon emergent failures.

```bash
npm run simulate                                      # fast suite (runs in CI)
npm run simulate -- --full                            # ~6 sim months x 50 seeds
npm run simulate -- --persona=ego-lifter --seed=3     # reproduce a failure
npm run simulate -- --scenario=SET3_MISS              # deterministic scenarios
```

**The governing rule: the harness may model USER BEHAVIOUR, never what the
engine should prescribe.** Personas decide what a human does with a given
target; every number the app produces still comes from the app. A harness that
owns a second implementation of the rules turns every disagreement into
evidence about itself. Assertions check PRIMITIVES — do the rows add up, are
the references live, are the numbers numbers.

| Module | Purpose |
|---|---|
| `simulation/sessionDriver.ts` | Headless user. Composes production functions only — including `completeSession` (real finish flow) and the shared delete+renumber operation. |
| `simulation/fakeSupabase.ts` | In-memory client. **Throws on anything it doesn't understand** — a silent `[]` would make the harness report fictional bugs. Enforces no constraints/RLS. |
| `simulation/persona.ts` / `personas.ts` | The `PerformanceOutcome` contract and seven personas. |
| `simulation/rng.ts` | Seeded RNG. Nothing may call `Math.random()`. |
| `simulation/assertions.ts` | INVARIANT / CONTRACT / GUARDRAIL. |
| `simulation/runner.ts` | Drives a persona, asserting after every state-changing operation. |
| `simulation/fixtures.ts` | Bootstrap data only (user, exercises, session shell). |

Rules:
1. **Never** reimplement prescription, volume, fatigue, trend or recovery logic
   in the harness. Call production.
2. All randomness is seeded; the same seed reproduces the same normalized trace.
   Add RNG draws at the END of a decision — inserting one shifts every
   subsequent value and invalidates recorded seeds.
3. The clock must advance between logged sets. Three engine paths use
   `ORDER BY … LIMIT` on a timestamp, and ties resolve by unspecified row order.
4. **`APPROVED_REPETITION_REASONS` (Set-3 contract) may only be extended by
   Josh, in a separate change** — never to make a failing assertion pass.
5. GUARDRAILs are warnings. Promoting one to a CONTRACT is Josh's call.
6. A failing INVARIANT/CONTRACT is reported as a bug with its reproducing seed;
   the engine is NOT patched in the same change as harness work.
7. Every operation the driver exposes must be the one the APP calls, not a
   local composition of smaller ones. Sessions finish through
   `submitFinishOptimistic`; deletions go through `planSetDeletion` +
   `persistSetDeletion`, the same pair the workout page uses. A driver that
   assembles its own version of a multi-step operation quietly tests different
   semantics from the app, which makes its findings fiction.
8. Simulated sessions must BELONG to a mesocycle. `runPostSessionMesoUpdates`
   short-circuits on a null `mesocycle_id`, so unlinked sessions silently skip
   the week advance, the weekly fatigue log and the deload check.

Open findings live in `docs/SIMULATION_FINDING_*.md`. Known defects are pinned
with `it.failing` in `simulation/__tests__/scenarios.test.ts`, so they go red
when the engine is fixed.

## Synthetic User Panel (`ux-panel/`)

LLM personas drive the real app at phone width against a LOCAL Supabase,
write free-text reviews, and get scored with semantic similarity rating
(arXiv 2510.08338). The output is a usability-study-style readout with
ranked issues, plus score distributions for comparing builds. See
`ux-panel/README.md`.

- Never point it at production: it refuses non-local Supabase URLs, and every
  account it creates is `@synthetic-panel.test` + `user_metadata.synthetic_panel`.
- Real runs spend Anthropic credit and print an estimate first;
  `--dry-run --fake-llm` is free.
- Scores are relative (build vs. build), never predicted App Store ratings.
- `ux-panel/local-db/setup.sh` exists because `supabase/migrations` does not
  replay on an empty DB (two stub files, two shadowed CREATE TABLEs); see
  `ux-panel/local-db/fixups.sql`.
