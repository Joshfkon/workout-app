/**
 * Snapshot and unit tests for ExerciseCard component
 *
 * Covers the one-tap set logger flow (SetLoggerRow + SuggestionBanner),
 * plateau badge, bodyweight handling, and the compact completed/pending
 * set lines.
 */

import React from 'react';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { storeSmallestPlate } from '@/lib/workout/smallestPlate';
import { ExerciseCard } from '../ExerciseCard';
import { useWorkoutStore, WARMUP_COMPLETION_TTL_MS } from '@/stores/workoutStore';
import { useUserStore } from '@/stores/userStore';
import type {
  Exercise,
  ExerciseBlock,
  SetLog,
  ExercisePerformanceSnapshot,
} from '@/types/schema';

// Mock the child components that carry their own behavior/timers
jest.mock('../InlineRestTimerBar', () => ({
  InlineRestTimerBar: ({ seconds, isRunning }: any) => (
    <div data-testid="inline-rest-timer" data-seconds={seconds} data-running={isRunning}>
      Rest Timer Mock
    </div>
  ),
}));

jest.mock('../DropsetPrompt', () => ({
  DropsetPrompt: ({ onComplete, onCancel }: any) => (
    <div data-testid="dropset-prompt">
      <button onClick={() => onComplete({ weightKg: 50, reps: 8, rpe: 9 })}>Complete Dropset</button>
      <button onClick={onCancel}>Cancel Dropset</button>
    </div>
  ),
}));

jest.mock('../BodyweightSetEditRow', () => ({
  BodyweightSetEditRow: () => <div data-testid="bodyweight-edit">Bodyweight Edit Mock</div>,
}));

jest.mock('../SegmentedControl', () => ({
  SegmentedControl: ({ options, value, onChange }: any) => (
    <div data-testid="segmented-control">
      {options.map((opt: any) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          data-selected={value === opt.value}
        >
          {opt.label}
        </button>
      ))}
    </div>
  ),
}));

// The 12-week sparkline inside the expanded history detail fetches via React
// Query (useExerciseDetailHistory); mock the hook so the card renders without
// a QueryClientProvider. Tests seed sessions through mockDetailHistoryData.
let mockDetailHistoryData: any[] = [];
jest.mock('@/hooks/useExerciseDetailHistory', () => ({
  useExerciseDetailHistory: () => ({ data: mockDetailHistoryData, isLoading: false }),
}));

// Mock exerciseSwapper
jest.mock('@/services/exerciseSwapper', () => ({
  findSimilarExercises: jest.fn(() => []),
  calculateSimilarityScore: jest.fn(() => 0.8),
}));

// Mock injuryAwareSwapper
jest.mock('@/services/injuryAwareSwapper', () => ({
  getInjuryRisk: jest.fn(() => 'safe'),
  INJURY_LABELS: {
    lower_back: 'Lower Back',
    shoulder: 'Shoulder',
    knee: 'Knee',
  },
}));

// Mock utils - include cn function used by UI components. Conversion mocks
// are faithful so unit-handling assertions stay meaningful.
jest.mock('@/lib/utils', () => ({
  SMALLEST_PLATE_OPTIONS: { kg: [0.5, 1.25, 2.5], lb: [1.25, 2.5, 5] },
  DEFAULT_SMALLEST_PLATE: { kg: 1.25, lb: 2.5 },
  cn: (...classes: any[]) => classes.filter(Boolean).join(' '),
  convertWeight: jest.fn((w, from, to) => {
    if (from === to) return w;
    return to === 'lb' ? w * 2.20462 : w / 2.20462;
  }),
  formatWeight: jest.fn((w, unit) => `${w}${unit}`),
  formatMuscleName: jest.fn((m: string) => m.split(/[_\s]+/).map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ')),
  formatWeightValue: jest.fn((w, unit) => (unit === 'lb' ? Math.round((w * 2.20462) / 2.5) * 2.5 : w)),
  convertWeightForDisplay: jest.fn((w, unit) =>
    unit === 'lb' ? Math.round(w * 2.20462 * 10) / 10 : Math.round(w * 10) / 10
  ),
  inputWeightToKg: jest.fn((w, unit) => (unit === 'lb' ? w / 2.20462 : w)),
  sumDisplayVolume: jest.fn(
    (sets: { weightKg: number; reps: number }[], unit: 'kg' | 'lb') =>
      Math.round(
        sets.reduce(
          (sum, s) =>
            sum + (unit === 'lb' ? Math.round(s.weightKg * 2.20462 * 10) / 10 : s.weightKg) * s.reps,
          0
        )
      )
  ),
  roundToPlateIncrement: jest.fn((w) => Math.round(w / 2.5) * 2.5),
  roundToIncrement: jest.fn((w, inc) => (inc > 0 ? Math.round(w / inc) * inc : w)),
  clamp: jest.fn((v, min, max) => Math.max(min, Math.min(max, v))),
  formatDuration: jest.fn((s) => `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`),
  generateId: jest.fn(() => 'generated-id-' + Math.random().toString(36).substr(2, 9)),
}));

// Test fixtures
const createMockExercise = (overrides: Partial<Exercise> = {}): Exercise => ({
  id: 'exercise-1',
  name: 'Bench Press',
  primaryMuscle: 'chest',
  secondaryMuscles: ['triceps', 'shoulders'],
  mechanic: 'compound',
  defaultRepRange: [8, 12] as [number, number],
  defaultRir: 2,
  minWeightIncrementKg: 2.5,
  formCues: ['Keep shoulder blades retracted', 'Maintain arch'],
  commonMistakes: ['Flaring elbows', 'Bouncing off chest'],
  setupNote: 'Set up with eyes under the bar',
  movementPattern: 'horizontal_push',
  equipmentRequired: ['barbell', 'bench'],
  ...overrides,
});

const createMockBlock = (overrides: Partial<ExerciseBlock> = {}): ExerciseBlock => ({
  id: 'block-1',
  workoutSessionId: 'session-1',
  exerciseId: 'exercise-1',
  order: 1,
  supersetGroupId: null,
  supersetOrder: null,
  targetSets: 3,
  targetRepRange: [8, 12] as [number, number],
  targetRir: 2,
  targetWeightKg: 60,
  targetRestSeconds: 180,
  progressionType: null,
  suggestionReason: '',
  warmupProtocol: [],
  note: null,
  dropsetsPerSet: 0,
  dropPercentage: 0,
  ...overrides,
});

const createMockSetLog = (overrides: Partial<SetLog> = {}): SetLog => ({
  id: 'set-1',
  exerciseBlockId: 'block-1',
  setNumber: 1,
  reps: 10,
  weightKg: 100,
  rpe: 8,
  restSeconds: 180,
  isWarmup: false,
  setType: 'normal',
  parentSetId: null,
  quality: 'stimulative',
  qualityReason: 'Good effort',
  note: null,
  loggedAt: new Date().toISOString(),
  ...overrides,
});

const createSnapshot = (
  overrides: Partial<ExercisePerformanceSnapshot> = {}
): ExercisePerformanceSnapshot => ({
  id: 'snap-1',
  userId: 'user-1',
  exerciseId: 'exercise-1',
  sessionDate: '2026-05-01',
  topSetWeightKg: 100,
  topSetReps: 8,
  topSetRpe: 8,
  totalWorkingSets: 3,
  estimatedE1RM: 120,
  ...overrides,
});

/**
 * Dates must be relative to "now": ExerciseCard passes the current date to
 * detectPlateau, which skips exercises not trained within its staleness
 * window, so fixed dates would rot as real time advances.
 */
const weeksAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n * 7);
  return d.toISOString().slice(0, 10);
};

/** Five weeks of flat E1RM ending today — unambiguous plateau for detectPlateau. */
const plateauedSnapshots: ExercisePerformanceSnapshot[] = [
  createSnapshot({ id: 's1', sessionDate: weeksAgo(4) }),
  createSnapshot({ id: 's2', sessionDate: weeksAgo(3) }),
  createSnapshot({ id: 's3', sessionDate: weeksAgo(2) }),
  createSnapshot({ id: 's4', sessionDate: weeksAgo(1) }),
  createSnapshot({ id: 's5', sessionDate: weeksAgo(0) }),
];

// Warmup checkmarks live in the persisted workout store keyed by block id;
// every fixture here uses 'block-1', so clear them between tests or a
// checkbox clicked in one test bleeds into the next test's (n/m) count.
beforeEach(() => {
  act(() => {
    useWorkoutStore.setState({ warmupCompletions: {} });
  });
});

describe('ExerciseCard', () => {
  const defaultProps = {
    exercise: createMockExercise(),
    block: createMockBlock(),
    sets: [],
    unit: 'kg' as const,
    isActive: false,
  };

  describe('switching machines before logging', () => {
    function at(gym: string, load: number) {
      const previousSets = load ? [{ weightKg: load, reps: 10, rpe: 8 }] : [];
      return <ExerciseCard {...defaultProps} isActive currentLocationId={gym} onSetComplete={jest.fn()}
        exercise={{ ...defaultProps.exercise, name: 'ISO-Lateral Horizontal Bench Press', equipmentRequired: ['machine'] }}
        previousSets={previousSets}
        exerciseHistory={{
          progressionScope: 'local', lastWorkoutDate: '2026-12-01', lastWorkoutSets: previousSets,
          estimatedE1RM: load * 1.4, totalSessions: load ? 2 : 0, personalRecord: null,
        }} />;
    }
    const weight = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Weight:/ }));
      const input = screen.getByRole('spinbutton', { name: 'Weight' }) as HTMLInputElement;
      const value = input.value === '' ? null : Number(input.value);
      fireEvent.blur(input);
      return value;
    };
    it('refreshes the untouched input on a gym change and restores it on rollback', () => {
      const { rerender } = render(at('fitness19', 100));
      const initial = weight();
      expect(Number(initial)).toBeGreaterThan(80);
      rerender(at('basement', 40));
      expect(weight()).toBeGreaterThan(0);
      expect(weight()).toBeLessThan(60);
      rerender(at('fitness19', 100));
      expect(weight()).toBe(initial);
    });
    it('clears the old target until a confirmed history arrives for the new gym', () => {
      const { rerender } = render(at('fitness19', 100));
      rerender(at('basement', 0));
      expect(weight()).toBeNull();
      rerender(at('basement', 40));
      expect(weight()).toBeGreaterThan(0);
      expect(weight()).toBeLessThan(60);
    });
    it('preserves a manually entered working load during a location change', () => {
      const { rerender } = render(at('fitness19', 100));
      fireEvent.click(screen.getByRole('button', { name: /^Weight:/ }));
      const input = screen.getByRole('spinbutton', { name: 'Weight' });
      fireEvent.change(input, { target: { value: '53' } });
      fireEvent.blur(input);
      rerender(at('basement', 40));
      expect(weight()).toBe(53);
    });
  });

  // A machine at a gym with no confirmed sets used to show an empty 0 and
  // "No confirmed sets at … yet". It now prefills an educated guess, marked
  // as a guess on new equipment.
  describe('new equipment at this gym', () => {
    const machine = { ...defaultProps.exercise, name: 'Lat Pulldown', equipmentRequired: ['lat_pulldown'] };
    const emptyHere = {
      progressionScope: 'local' as const, lastWorkoutDate: '', lastWorkoutSets: [],
      estimatedE1RM: 0, totalSessions: 0, personalRecord: null,
    };
    const renderAt = (fromGym: string | null) =>
      render(
        <ExerciseCard {...defaultProps} isActive currentLocationId="basement" onSetComplete={jest.fn()}
          exercise={machine} previousSets={[]} exerciseHistory={emptyHere}
          machineLocationName="My Basement"
          coldStartSuggestion={{
            weightKg: 50,
            reason: 'new equipment',
            explanation: 'Estimated.',
            newEquipment: { gymName: 'My Basement', fromGym },
          }} />
      );

    it('prefills the guess and marks it as a guess on new equipment', () => {
      renderAt('Planet Fitness');
      expect(screen.getByRole('button', { name: /^Weight:/ })).toHaveAccessibleName(/50/);
      expect(screen.getByText('guess')).toBeInTheDocument();
      const source = screen.getByTestId('suggestion-source');
      expect(source).toHaveTextContent(/New equipment at My Basement/);
      expect(source).toHaveTextContent(/Planet Fitness/);
      expect(screen.queryByText(/No confirmed sets/)).toBeNull();
    });

    it('names the profile basis when there is no other-gym history', () => {
      renderAt(null);
      const source = screen.getByTestId('suggestion-source');
      expect(source).toHaveTextContent(/New equipment at My Basement/);
      expect(source).toHaveTextContent(/guess/i);
    });
  });

  describe('Snapshot Tests', () => {
    it('renders empty state (no sets logged)', () => {
      const { container } = render(<ExerciseCard {...defaultProps} />);
      expect(container).toMatchSnapshot();
    });

    it('renders with completed sets', () => {
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 7 }),
        createMockSetLog({ id: 'set-2', setNumber: 2, weightKg: 100, reps: 9, rpe: 8 }),
      ];

      const { container } = render(<ExerciseCard {...defaultProps} sets={sets} />);
      expect(container).toMatchSnapshot();
    });

    it('renders active state with logger row and suggestion banner', () => {
      const { container } = render(<ExerciseCard {...defaultProps} isActive={true} />);
      expect(container).toMatchSnapshot();
    });

    it('renders with exercise history', () => {
      const exerciseHistory = {
        lastWorkoutDate: '2024-01-10',
        lastWorkoutSets: [
          { weightKg: 100, reps: 10, rpe: 8 },
          { weightKg: 100, reps: 9, rpe: 9 },
        ],
        estimatedE1RM: 125,
        personalRecord: {
          weightKg: 120,
          reps: 1,
          e1rm: 120,
          date: '2023-12-15',
        },
        totalSessions: 24,
      };

      const { container } = render(
        <ExerciseCard {...defaultProps} exerciseHistory={exerciseHistory} />
      );
      expect(container).toMatchSnapshot();
    });

    it('renders in lb unit mode', () => {
      const { container } = render(
        <ExerciseCard {...defaultProps} unit="lb" recommendedWeight={100} />
      );
      expect(container).toMatchSnapshot();
    });

    it('renders with hypertrophy score tier pill', () => {
      const { container } = render(
        <ExerciseCard
          {...defaultProps}
          exercise={createMockExercise({
            hypertrophyScore: {
              tier: 'S',
              stretchUnderLoad: 5,
              resistanceProfile: 4,
              progressionEase: 5,
            },
          } as any)}
        />
      );
      expect(container).toMatchSnapshot();
    });

    it('renders bodyweight exercise', () => {
      const { container } = render(
        <ExerciseCard
          {...defaultProps}
          exercise={createMockExercise({
            id: 'pullup-1',
            name: 'Pull-ups',
            primaryMuscle: 'back',
            equipmentRequired: ['bodyweight'],
          })}
          userBodyweightKg={80}
        />
      );
      expect(container).toMatchSnapshot();
    });

    it('renders with plateau pill', () => {
      const { container } = render(
        <ExerciseCard {...defaultProps} performanceSnapshots={plateauedSnapshots} />
      );
      expect(container).toMatchSnapshot();
    });
  });

  describe('Progression-health pills (services/progressionHealth, in-app surfacing)', () => {
    const healthSession = (date: string, weightKg: number, reps: number[], rir = 2) => ({
      date,
      sets: reps.map((r) => ({ weightKg, reps: r, rir })),
    });

    it('surfaces the stall pill after 4 consecutive sessions at a static load', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          progressionHealthSessions={[
            healthSession(weeksAgo(3), 100, [10, 10, 9]),
            healthSession(weeksAgo(2), 100, [10, 10, 10]),
            healthSession(weeksAgo(1), 100, [11, 10, 10]),
            healthSession(weeksAgo(0), 100, [11, 11, 10]),
          ]}
        />
      );
      expect(screen.getByTestId('progression-stall-pill')).toBeInTheDocument();
    });

    it('surfaces the explicit load-increase pill after 2 sessions above the range ceiling at reserve', () => {
      // 14 reps @ RIR 3 against the block's 8-12 range, two sessions running
      // (the Kelso Shrug case): the recommendation renders in words.
      render(
        <ExerciseCard
          {...defaultProps}
          progressionHealthSessions={[
            healthSession(weeksAgo(1), 100, [13, 11, 10], 2),
            healthSession(weeksAgo(0), 100, [14, 10, 10], 3),
          ]}
        />
      );
      expect(screen.getByTestId('load-increase-pill')).toBeInTheDocument();
      expect(screen.getByText(/increase load/i)).toBeInTheDocument();
    });

    it('renders neither pill on healthy progression', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          progressionHealthSessions={[
            healthSession(weeksAgo(2), 95, [10, 10, 10]),
            healthSession(weeksAgo(1), 97.5, [10, 10, 10]),
            healthSession(weeksAgo(0), 100, [10, 10, 10]),
          ]}
        />
      );
      expect(screen.queryByTestId('progression-stall-pill')).not.toBeInTheDocument();
      expect(screen.queryByTestId('load-increase-pill')).not.toBeInTheDocument();
    });
  });

  describe('Header', () => {
    it('displays the exercise name and muscle meta line — grade/caution metadata moved to the info view', () => {
      render(<ExerciseCard {...defaultProps} />);
      expect(screen.getByText('Bench Press')).toBeInTheDocument();
      // Muscle meta line under the title row
      expect(screen.getByText(/chest/i)).toBeInTheDocument();
      // Caution/safety badge removed (Bench Press is a 'protect' exercise)
      expect(screen.queryByText(/protect/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/caution/i)).not.toBeInTheDocument();
    });

    it('does not render the set-count badge in the title row', () => {
      render(<ExerciseCard {...defaultProps} />);
      expect(screen.queryByText(/0\/3/)).not.toBeInTheDocument();
    });

    it('renders the last-session meta line with an expandable history detail', async () => {
      const user = userEvent.setup();
      render(
        <ExerciseCard
          {...defaultProps}
          exerciseHistory={{
            lastWorkoutDate: '2024-01-10',
            lastWorkoutSets: [
              { weightKg: 60, reps: 9, rpe: 8 },
              { weightKg: 60, reps: 8, rpe: 8 },
            ],
            estimatedE1RM: 80,
            personalRecord: null,
            totalSessions: 5,
          }}
        />
      );
      // "chest · last session 60 kg × 9, × 8 @ 2 RIR"
      const metaLine = screen.getByText(/last session 60 kg × 9, × 8 @ 2 RIR/);
      expect(metaLine).toBeInTheDocument();

      // Tapping the meta line expands the history detail
      await user.click(metaLine);
      expect(screen.getByText('Last workout')).toBeInTheDocument();
      expect(screen.getByText(/Estimated 1RM/)).toBeInTheDocument();
      expect(screen.getByText(/5 sessions/)).toBeInTheDocument();

      // Tapping again collapses it
      await user.click(metaLine);
      expect(screen.queryByText('Last workout')).not.toBeInTheDocument();
    });

    it('leads the meta line with the calibration tag so phone truncation cannot hide it', () => {
      // The which-gym's-track signal used to trail the whole line, where the
      // meta line's ellipsis swallowed it exactly when it mattered (a long
      // set list at an unfamiliar gym). It now sits before the set list.
      render(
        <ExerciseCard
          {...defaultProps}
          exerciseHistory={{
            lastWorkoutDate: '2024-01-10',
            lastWorkoutSets: [{ weightKg: 60, reps: 9, rpe: 8 }],
            estimatedE1RM: 80,
            personalRecord: null,
            totalSessions: 5,
            progressionScope: 'local',
            estimatedFromOtherLocation: true,
          }}
        />
      );
      expect(
        screen.getByText(/last session · est\. from another gym — 60 kg × 9/)
      ).toBeInTheDocument();
    });

    it("tags this gym's own track as here, before the set list", () => {
      render(
        <ExerciseCard
          {...defaultProps}
          exerciseHistory={{
            lastWorkoutDate: '2024-01-10',
            lastWorkoutSets: [{ weightKg: 60, reps: 9, rpe: 8 }],
            estimatedE1RM: 80,
            personalRecord: null,
            totalSessions: 5,
            progressionScope: 'local',
            estimatedFromOtherLocation: false,
          }}
        />
      );
      expect(screen.getByText(/last session · here — 60 kg × 9/)).toBeInTheDocument();
    });

    describe('12-week history sparkline in the expanded detail', () => {
      const daysAgo = (n: number): string => {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return d.toISOString();
      };

      const detailSession = (date: string, bestE1RM: number) => ({
        sessionId: `session-${date}`,
        date,
        isDeload: false,
        locationName: null,
        sets: [{ weightKg: 100, reps: 8, rpe: 8, setType: 'normal' }],
        bestE1RM,
        topSet: { weightKg: 100, reps: 8, rpe: 8, setType: 'normal' },
        totalVolume: 800,
      });

      const historyProps = {
        lastWorkoutDate: '2024-01-10',
        lastWorkoutSets: [{ weightKg: 60, reps: 9, rpe: 8 }],
        estimatedE1RM: 80,
        personalRecord: null,
        totalSessions: 5,
      };

      afterEach(() => {
        mockDetailHistoryData = [];
      });

      it('renders the sparkline when the exercise has recent sessions', async () => {
        const user = userEvent.setup();
        mockDetailHistoryData = [
          detailSession(daysAgo(7), 105),
          detailSession(daysAgo(14), 100),
        ];
        render(<ExerciseCard {...defaultProps} exerciseHistory={historyProps} />);

        await user.click(screen.getByText(/last session 60 kg × 9/));
        expect(screen.getByTestId('history-sparkline')).toBeInTheDocument();
        // Default (e1rm-path) exercise plots the est. 1RM per session
        expect(screen.getByText(/est\. 1RM · 2 sessions/)).toBeInTheDocument();
      });

      it('does not mount the sparkline on a near-cold-start exercise (< 2 known sessions)', async () => {
        const user = userEvent.setup();
        mockDetailHistoryData = [
          detailSession(daysAgo(7), 105),
          detailSession(daysAgo(14), 100),
        ];
        render(
          <ExerciseCard
            {...defaultProps}
            exerciseHistory={{ ...historyProps, totalSessions: 1 }}
          />
        );

        await user.click(screen.getByText(/last session 60 kg × 9/));
        expect(screen.queryByTestId('history-sparkline')).not.toBeInTheDocument();
      });

      it('renders no sparkline while the window holds fewer than two sessions', async () => {
        const user = userEvent.setup();
        mockDetailHistoryData = [detailSession(daysAgo(7), 105)];
        render(<ExerciseCard {...defaultProps} exerciseHistory={historyProps} />);

        await user.click(screen.getByText(/last session 60 kg × 9/));
        expect(screen.queryByTestId('history-sparkline')).not.toBeInTheDocument();
      });
    });

    it('breaks out added weight for bodyweight sets ("BW+25") instead of the blended effective load', async () => {
      const user = userEvent.setup();
      render(
        <ExerciseCard
          {...defaultProps}
          exerciseHistory={{
            lastWorkoutDate: '2024-01-10',
            lastWorkoutSets: [
              // Effective load 100 kg = 75 kg bodyweight + 25 kg added; the
              // display must lead with the composition, not the mystery 100.
              {
                weightKg: 100,
                reps: 14,
                rpe: 7.5,
                bw: { modification: 'weighted', addedWeightKg: 25 },
              },
              {
                weightKg: 75,
                reps: 12,
                rpe: 7.5,
                bw: { modification: 'none' },
              },
            ],
            estimatedE1RM: 120,
            personalRecord: null,
            totalSessions: 5,
          }}
        />
      );
      // Meta line (Phase 0b honest per-set loads): set 1 was weighted
      // (BW+25), set 2 was PLAIN bodyweight — the old single-load line
      // attributed BW+25 to both, which is exactly the header corruption
      // formatSetHistoryLine exists to prevent.
      expect(screen.getByText(/last session BW\+25 kg × 14 · BW × 12/)).toBeInTheDocument();

      // Chips in the expanded history keep the breakdown per set, with the
      // effective load preserved as a tooltip.
      await user.click(screen.getByText(/last session BW\+25/));
      expect(screen.getByText(/BW\+25 × 14/)).toBeInTheDocument();
      // The honest meta line ALSO contains "BW × 12" now, so assert the
      // chip's presence without requiring uniqueness across the card.
      expect(screen.getAllByText(/BW × 12/).length).toBeGreaterThanOrEqual(2);
      expect(screen.getByTitle('Effective load 100 kg')).toBeInTheDocument();
    });

    it('keeps the effective-load display for sets without a recorded breakdown', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          exerciseHistory={{
            lastWorkoutDate: '2024-01-10',
            lastWorkoutSets: [{ weightKg: 100, reps: 14, rpe: 8 }],
            estimatedE1RM: 120,
            personalRecord: null,
            totalSessions: 5,
          }}
        />
      );
      expect(screen.getByText(/last session 100 kg × 14/)).toBeInTheDocument();
    });

    it('shows the last session total volume in the meta line and history detail', async () => {
      const user = userEvent.setup();
      render(
        <ExerciseCard
          {...defaultProps}
          exerciseHistory={{
            lastWorkoutDate: '2024-01-10',
            lastWorkoutSets: [
              { weightKg: 60, reps: 9, rpe: 8 },
              { weightKg: 60, reps: 8, rpe: 8 },
            ],
            estimatedE1RM: 80,
            personalRecord: null,
            totalSessions: 5,
          }}
        />
      );
      // 60×9 + 60×8 = 1,020 kg appended to the last-session summary
      const metaLine = screen.getByText(/last session 60 kg × 9, × 8 @ 2 RIR · 1,020 kg vol/);
      expect(metaLine).toBeInTheDocument();

      // Expanded history detail repeats it as "Total volume"
      await user.click(metaLine);
      expect(screen.getByText(/Total volume/)).toBeInTheDocument();
      expect(screen.getByText('1,020 kg')).toBeInTheDocument();
    });

    describe('Session context on the Last Workout block (time of day + sleep)', () => {
      // Local wall-clock timestamps: the card renders in the viewer's timezone,
      // so build them locally rather than pinning a UTC string.
      const localISO = (h: number, min: number) =>
        new Date(2024, 0, 10, h, min).toISOString();

      const historyWithTimes = {
        lastWorkoutDate: '2024-01-10',
        lastWorkoutStartedAt: localISO(18, 42),
        lastWorkoutSets: [
          { weightKg: 60, reps: 9, rpe: 8, loggedAt: localISO(18, 42) },
          { weightKg: 60, reps: 8, rpe: 8, loggedAt: localISO(18, 51) },
        ],
        estimatedE1RM: 80,
        personalRecord: null,
        totalSessions: 5,
      };

      const expand = async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByText(/last session 60 kg × 9, × 8 @ 2 RIR/));

      it('shows the time of day next to the date, and each set"s own log time', async () => {
        const user = userEvent.setup();
        render(<ExerciseCard {...defaultProps} exerciseHistory={historyWithTimes} />);
        await expand(user);

        expect(screen.getByTestId('last-workout-when')).toHaveTextContent('Jan 10 · 6:42 PM');
        // Per-set stamps stay per-set: the second set was 9 minutes later.
        expect(screen.getByTitle('Logged 6:51 PM')).toBeInTheDocument();
      });

      it('shows the sleep logged for the night before that session', async () => {
        const user = userEvent.setup();
        render(
          <ExerciseCard
            {...defaultProps}
            exerciseHistory={historyWithTimes}
            lastWorkoutSleep={{ hours: 7.5, quality: 'good' }}
            sleepLoggingActive
          />
        );
        await expand(user);

        expect(screen.getByTestId('last-workout-sleep')).toHaveTextContent(
          'Slept 7.5h · good quality'
        );
      });

      it('names the gap when a sleep-logging user missed that night', async () => {
        const user = userEvent.setup();
        render(
          <ExerciseCard
            {...defaultProps}
            exerciseHistory={historyWithTimes}
            lastWorkoutSleep={null}
            sleepLoggingActive
          />
        );
        await expand(user);

        expect(screen.getByTestId('last-workout-sleep')).toHaveTextContent('Sleep not logged');
      });

      it('stays silent about sleep for users who do not log it', async () => {
        const user = userEvent.setup();
        render(
          <ExerciseCard
            {...defaultProps}
            exerciseHistory={historyWithTimes}
            lastWorkoutSleep={null}
            sleepLoggingActive={false}
          />
        );
        await expand(user);

        expect(screen.queryByTestId('last-workout-sleep')).not.toBeInTheDocument();
      });

      it('shows the date alone when the session carries no timestamp', async () => {
        const user = userEvent.setup();
        render(
          <ExerciseCard
            {...defaultProps}
            exerciseHistory={{
              lastWorkoutDate: localISO(12, 0),
              lastWorkoutSets: [
                { weightKg: 60, reps: 9, rpe: 8 },
                { weightKg: 60, reps: 8, rpe: 8 },
              ],
              estimatedE1RM: 80,
              personalRecord: null,
              totalSessions: 5,
            }}
          />
        );
        await expand(user);

        expect(screen.getByTestId('last-workout-when')).toHaveTextContent('Jan 10');
        expect(screen.getByTestId('last-workout-when').textContent).not.toContain('·');
      });
    });

    it('shows current session volume plus the projection for remaining programmed sets', () => {
      // 2 of 3 programmed sets logged: 100×10 + 100×9 = 1,900 kg so far, and
      // the third set's prefill projects the finish-all-sets total above that.
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 7 }),
        createMockSetLog({ id: 'set-2', setNumber: 2, weightKg: 100, reps: 9, rpe: 8 }),
      ];
      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);

      const line = screen.getByTestId('session-volume-line');
      expect(line).toHaveTextContent(/Lifted so far 1,900 kg/);
      expect(line).toHaveTextContent(/if you finish/);
      // Plain words first, the technical term still named.
      expect(line).toHaveTextContent(/\(volume: weight × reps, all sets\)/);
    });

    it('hides the session volume line in beginner mode', () => {
      useUserStore.setState({
        user: {
          id: 'u1',
          experience: 'novice',
          preferences: { units: 'kg', beginnerMode: true },
          volumeLandmarks: {},
        } as unknown as import('@/types/schema').User,
      });
      try {
        const sets = [
          createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 7 }),
          createMockSetLog({ id: 'set-2', setNumber: 2, weightKg: 100, reps: 9, rpe: 8 }),
        ];
        render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);
        expect(screen.queryByTestId('session-volume-line')).not.toBeInTheDocument();
      } finally {
        useUserStore.setState({ user: null });
      }
    });

    it('renders no session volume line on an untouched inactive exercise', () => {
      render(<ExerciseCard {...defaultProps} />);
      expect(screen.queryByTestId('session-volume-line')).not.toBeInTheDocument();
    });

    it('calls onExerciseNameClick when exercise name is clicked', async () => {
      const user = userEvent.setup();
      const onExerciseNameClick = jest.fn();

      render(<ExerciseCard {...defaultProps} onExerciseNameClick={onExerciseNameClick} />);

      await user.click(screen.getByText('Bench Press'));
      expect(onExerciseNameClick).toHaveBeenCalled();
    });

    it('renders the (i) info trigger which opens the exercise info view', async () => {
      const user = userEvent.setup();
      const onExerciseNameClick = jest.fn();

      render(<ExerciseCard {...defaultProps} onExerciseNameClick={onExerciseNameClick} />);

      const infoTrigger = screen.getByTestId('exercise-info-trigger');
      await user.click(infoTrigger);
      expect(onExerciseNameClick).toHaveBeenCalledTimes(1);
    });

    it('tints the (i) icon amber for a cautioned exercise, default otherwise', () => {
      const { rerender } = render(
        <ExerciseCard
          {...defaultProps}
          // 'bulgarian' matches the push_cautiously pattern
          exercise={createMockExercise({ name: 'Bulgarian Split Squat', primaryMuscle: 'quads' })}
          onExerciseNameClick={jest.fn()}
        />
      );
      expect(screen.getByTestId('exercise-info-trigger').className).toContain('text-status-warn');

      rerender(
        <ExerciseCard
          {...defaultProps}
          // 'pulldown' matches the machine/cable safe pattern
          exercise={createMockExercise({ id: 'lat-pd', name: 'Lat Pulldown', primaryMuscle: 'back' })}
          onExerciseNameClick={jest.fn()}
        />
      );
      const trigger = screen.getByTestId('exercise-info-trigger');
      expect(trigger.className).not.toContain('text-status-warn');
      expect(trigger.className).toContain('text-ink-2');
    });
  });

  describe('Live effort warning (SuggestionBanner)', () => {
    // Within-session fixture: 100 kg × 10 @ RPE 8 (2 RIR) logged → capacity
    // anchor e1RM = 100·(1+12/30) = 140 kg (Epley, services/setRecommender).
    // Rep-max at 100 kg on set 2 (1% fatigue haircut): round(30·(138.6/100−1))
    // = 12 reps. So 100 × 12 back-computes to exactly 0 RIR.
    const loggedSets = [
      createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8 }),
    ];

    it('turns amber at predicted RIR ≤ 0 and restores blue when stepping back down', async () => {
      const user = userEvent.setup();
      render(
        <ExerciseCard
          {...defaultProps}
          sets={loggedSets}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // Prefill is 100 kg × 9 (banner: "On target → 100 kg × 9"); no warning initially.
      expect(screen.getByText(/^100 kg × 9$/)).toBeInTheDocument();
      expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();

      // Step reps 9 → 12 (rep-max at this weight) → predicted RIR 0.
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));

      // Debounced ~250ms; assertive copy for a directly-trained exercise.
      await waitFor(() => {
        expect(screen.getByTestId('effort-warning')).toHaveTextContent(
          "100 kg × 12 — likely all you've got (0 left in the tank)"
        );
      });
      // The suggestion copy stays mounted (it reserves the banner's height so
      // the flip can't shift the steppers below) but is hidden from AT.
      expect(screen.getByText(/^100 kg × 9$/).closest('[data-testid="suggestion-strip"]')).toHaveAttribute(
        'aria-hidden',
        'true'
      );

      // Step back down to 11 → predicted RIR 1 → hysteresis exit, blue restored.
      await user.click(screen.getByRole('button', { name: 'Decrease reps' }));
      await waitFor(() => {
        expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
      });
      expect(screen.getByText(/^100 kg × 9$/).closest('[data-testid="suggestion-strip"]')).toHaveAttribute(
        'aria-hidden',
        'false'
      );
    });

    it('does not warn at predicted RIR 1 (enter threshold is ≤ 0 only)', async () => {
      const user = userEvent.setup();
      render(
        <ExerciseCard
          {...defaultProps}
          sets={loggedSets}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // 9 → 11 reps: predicted RIR exactly 1 — must stay blue.
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));

      // Give the 250ms debounce time to fire before asserting absence.
      await act(() => new Promise((r) => setTimeout(r, 400)));
      expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
    });

    it('clears the warning when the set is logged', async () => {
      const user = userEvent.setup();
      const { rerender } = render(
        <ExerciseCard
          {...defaultProps}
          sets={loggedSets}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await waitFor(() => {
        expect(screen.getByTestId('effort-warning')).toBeInTheDocument();
      });

      // Parent persists the logged set → set number advances → per-set reset.
      rerender(
        <ExerciseCard
          {...defaultProps}
          sets={[
            ...loggedSets,
            createMockSetLog({ id: 'set-2', setNumber: 2, weightKg: 100, reps: 12, rpe: 10 }),
          ]}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await waitFor(() => {
        expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
      });
    });

    // UX round 14: on a cold start the only basis is the app's own rough
    // guess, so it must not warn the lifter about that guess. It used to show
    // "90 lbs × 13 may be near max" on the very weight × reps it prefilled.
    it('cold start: no near-max warning or forecast on the app’s own starting guess', async () => {
      const user = userEvent.setup();
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
          coldStartSuggestion={{
            weightKg: 60,
            reason: 'starting point estimated from your training profile',
            explanation: 'Based on your training profile.',
          }}
        />
      );

      // The initial prefill carries no forecast at all.
      await act(() => new Promise((r) => setTimeout(r, 400)));
      expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
      expect(screen.queryByTestId('predicted-rir')).not.toBeInTheDocument();
      expect(screen.queryByText(/may be more than you can do/)).not.toBeInTheDocument();

      // Stepping reps well past the guess's implied max still claims no max.
      for (let i = 0; i < 4; i++) {
        await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      }
      await act(() => new Promise((r) => setTimeout(r, 400)));
      expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
      expect(screen.queryByText(/may be near max/)).not.toBeInTheDocument();
      // One gentle note remains: the strip says it's an estimate to adjust.
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(/starting estimate.*Adjust if it feels heavy/);
    });
  });

  describe('One-tap set logging (SetLoggerRow)', () => {
    it('logs a set with prefilled suggestion values in exactly one tap', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('new-set-id');

      render(
        <ExerciseCard {...defaultProps} isActive={true} onSetComplete={onSetComplete} />
      );

      // Suggestion prefill: block target weight 60kg, mid of 8-12 = 10 reps,
      // default RIR chip = block target RIR (2). One tap:
      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledTimes(1);
      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          weightKg: 60,
          reps: 10,
          rpe: 7.5, // rirToRpe(2)
          setType: 'normal',
          feedback: expect.objectContaining({ repsInTank: 2, form: 'clean', rirSource: 'target' }),
        })
      );
    });

    it('publishes the active row to the Apple Watch and logs a wrist set through onSetComplete', async () => {
      const onSetComplete = jest.fn().mockResolvedValue('new-set-id');
      const { getActiveLogger } = jest.requireActual<typeof import('@/lib/watch/activeLogger')>(
        '@/lib/watch/activeLogger'
      );
      const { createWatchMessageHandler } = jest.requireActual<
        typeof import('@/lib/watch/handleWatchMessage')
      >('@/lib/watch/handleWatchMessage');

      const { unmount } = render(
        <ExerciseCard {...defaultProps} isActive={true} onSetComplete={onSetComplete} />
      );

      const active = getActiveLogger();
      expect(active?.snapshot).toMatchObject({
        blockId: defaultProps.block.id,
        setNumber: 1,
        weight: '60',
        reps: '10',
        targetRir: 2,
      });

      const handle = createWatchMessageHandler({
        getContext: () => ({
          sessionId: 's1',
          blocks: [{ id: defaultProps.block.id }],
          currentBlockIndex: 0,
          skippedBlockIds: new Set(),
        }),
        getActiveLogger,
        goToBlock: jest.fn(),
        finishWorkout: jest.fn(),
        resendState: jest.fn(),
      });
      await act(async () => {
        await handle({
          type: 'logSet',
          id: 'w1',
          sessionId: 's1',
          blockId: defaultProps.block.id,
          setNumber: 1,
          weight: 62.5,
          reps: 9,
          rir: 1,
        });
      });

      expect(onSetComplete).toHaveBeenCalledTimes(1);
      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          weightKg: 62.5,
          reps: 9,
          rpe: 9, // rirToRpe(1)
          setType: 'normal',
          feedback: expect.objectContaining({ repsInTank: 1, form: 'clean' }),
        })
      );

      unmount();
      expect(getActiveLogger()).toBeNull();
    });

    it('changing the RIR chip changes the logged RIR and derived RPE', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('new-set-id');

      render(
        <ExerciseCard {...defaultProps} isActive={true} onSetComplete={onSetComplete} />
      );

      await user.click(screen.getByRole('button', { name: '0 reps in reserve (maxed)' }));
      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          rpe: 10, // rirToRpe(0)
          feedback: expect.objectContaining({ repsInTank: 0 }),
        })
      );
    });

    it('pre-selects the calibration-adjusted RIR chip when provided', async () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          adjustedRir={{
            prescribedRIR: 0,
            internalTargetRIR: 2,
            hasAdjustment: true,
            adjustmentReason: 'you tend to stop 2 reps early',
          }}
        />
      );

      expect(screen.getByRole('button', { name: '0 reps in reserve (maxed)' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
    });

    it('weight stepper respects the exercise minWeightIncrementKg', async () => {
      const user = userEvent.setup();

      render(
        <ExerciseCard
          {...defaultProps}
          exercise={createMockExercise({ minWeightIncrementKg: 2.5 })}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // Prefilled 60 kg; one + tap steps by exactly 2.5 kg
      await user.click(screen.getByRole('button', { name: 'Increase weight' }));
      expect(
        screen.getByRole('button', { name: /Weight: 62\.5 kg/ })
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Decrease weight' }));
      expect(screen.getByRole('button', { name: /Weight: 60 kg/ })).toBeInTheDocument();
    });

    it('reps stepper adjusts reps by one', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('id');

      render(
        <ExerciseCard {...defaultProps} isActive={true} onSetComplete={onSetComplete} />
      );

      await user.click(screen.getByRole('button', { name: 'Increase reps' }));
      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({ reps: 11 })
      );
    });

    it('preserves the exact previous-set weight the lifter typed when seeding (no plate rounding)', () => {
      // 157 lb typed, stored as DECIMAL(6,2) kg (71.21) — round-trips to 157,
      // even though 157 is off the 5 lb barbell grid.
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          isActive={true}
          previousSets={[{ weightKg: 71.21, reps: 10 }]}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      expect(
        screen.getByRole('button', { name: /Weight: 157 lbs/ })
      ).toBeInTheDocument();
    });

    it('PANEL REPRO: when the lb grid rounds the load up, last session\'s reps are kept, not +1', () => {
      // Last session 40 kg (88.2 lb) × 10, 9, 8 at 2 RIR. The engine's
      // position match asks 40 kg × 11; the lb grid shows 90 lb, which is
      // already heavier, so the prefill must be 90 × 10, not 90 × 11.
      const prev = [
        { weightKg: 40, reps: 10, rpe: 8 },
        { weightKg: 40, reps: 9, rpe: 8 },
        { weightKg: 40, reps: 8, rpe: 8 },
      ];
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          isActive={true}
          block={createMockBlock({ targetRepRange: [8, 12] as [number, number], targetSets: 3, targetWeightKg: 40 })}
          previousSets={prev}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );
      expect(screen.getByRole('button', { name: /Weight: 90 lbs/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reps: 10 reps/ })).toBeInTheDocument();
      expect(screen.getAllByText(/rounded up to the nearest plate/).length).toBeGreaterThan(0);
    });

    it('still adds the rep when the load shows exactly as last time (kg user)', () => {
      const prev = [
        { weightKg: 40, reps: 10, rpe: 8 },
        { weightKg: 40, reps: 9, rpe: 8 },
        { weightKg: 40, reps: 8, rpe: 8 },
      ];
      render(
        <ExerciseCard
          {...defaultProps}
          unit="kg"
          isActive={true}
          block={createMockBlock({ targetRepRange: [8, 12] as [number, number], targetSets: 3, targetWeightKg: 40 })}
          previousSets={prev}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );
      expect(screen.getByRole('button', { name: /Weight: 40 kg/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reps: 11 reps/ })).toBeInTheDocument();
    });

    it('snaps a kg-native previous-set weight onto the lb grid instead of showing the conversion', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          isActive={true}
          previousSets={[{ weightKg: 100, reps: 10 }]}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // 100 kg = 220.46 lb — not a number anyone loaded; the barbell grid is 5 lb.
      expect(screen.getByRole('button', { name: /Weight: 220 lbs/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Weight: 220\.5 lbs/ })).not.toBeInTheDocument();
    });

    it('keeps showing the AI suggestion in the banner after the user edits the weight input', async () => {
      const user = userEvent.setup();

      // 100 kg × 10 @ RPE 8 (2 RIR) exactly matches the 8-12 @ 2 RIR target,
      // so the recommender holds 100 kg and predicts 9 reps for the next set.
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8 }),
      ];

      render(
        <ExerciseCard
          {...defaultProps}
          sets={sets}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      expect(screen.getByText(/^100 kg × 9$/)).toBeInTheDocument();

      // Type a completely different weight into the logger input
      await user.click(screen.getByRole('button', { name: /Weight: 100 kg/ }));
      const weightInput = screen.getByRole('spinbutton', { name: 'Weight' });
      await user.clear(weightInput);
      await user.type(weightInput, '999');

      // The logger reflects the edit, but the banner must NOT echo it —
      // it keeps showing what the recommender actually suggested. The
      // entered-weight copy exists only as the banner's invisible height
      // sizer (layout stability), hidden from AT, with no warning exposed.
      expect(weightInput).toHaveValue(999);
      expect(screen.getByText(/^100 kg × 9$/).closest('[data-testid="suggestion-strip"]')).toHaveAttribute(
        'aria-hidden',
        'false'
      );
      expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
      expect(screen.getByText(/999 kg ×/).closest('p')).toHaveAttribute('aria-hidden', 'true');
    });

    it('shows ONE "why" line on the strip; the engine reason moves to the ⓘ sheet', async () => {
      const user = userEvent.setup();
      render(<ExerciseCard {...defaultProps} isActive={true} />);
      // No history and a target weight -> the plain source line is on the
      // strip, and the profile-estimate reason (which says the same thing in
      // other words) is not repeated next to it.
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(/starting estimate/);
      expect(screen.queryByText(/starting point estimated/)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'How this suggestion works' }));
      expect(screen.getByText(/starting point estimated/)).toBeInTheDocument();
    });

    it('the strip, the preset chip and the effort line share one target RIR (no "@ 3" over a 4+ chip)', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          block={{ ...defaultProps.block, targetRir: 3 }}
          isActive={true}
          readinessModulation={{
            rirDelta: 1,
            suggestSetReduction: false,
            banner: 'Adjusted for readiness — leaving one extra rep in reserve today',
          }}
        />
      );
      // Program 3 + readiness 1 = 4: the strip used to clamp to "@ 3".
      expect(screen.getByTestId('suggestion-source').closest('[data-testid="suggestion-strip"]')).toHaveTextContent(/@ 4 RIR/);
      expect(screen.getByRole('button', { name: '4+ reps in reserve (cruise)' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(screen.getByTestId('rir-preset-note')).toHaveTextContent('Preset to your target (4+)');
    });

    it('cold start (no history): the banner says the number is a profile estimate', () => {
      render(<ExerciseCard {...defaultProps} isActive={true} />);
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(
        'First time on this lift — starting estimate from your training profile. Adjust if it feels heavy: pick a weight you could lift ~12 times'
      );
      // ...and that the numbers are editable, under the logger.
      expect(screen.getByTestId('prefill-editable-hint')).toHaveTextContent('tap one or use − / + to change it');
    });

    it('cold start from a profile estimate says what the guess rests on', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          coldStartSuggestion={{
            weightKg: 30,
            reason: 'starting point estimated from your training profile',
            explanation: 'Based on typical strength for your experience level.',
            estimateSource: 'strength_standards',
          }}
        />
      );
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(
        'First time on this lift — starting estimate from typical strength for your experience and bodyweight. Adjust if it feels heavy: pick a weight'
      );
    });

    it('cold start transferred from a related lift names that lift in the source line', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          coldStartSuggestion={{
            weightKg: 60,
            reason: 'starting point estimated from your Barbell Back Squat strength',
            explanation: 'Transferred from a logged related exercise.',
            transferFrom: 'Barbell Back Squat',
          }}
        />
      );
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(
        'First time on this lift — starting estimate from your Barbell Back Squat. Adjust if it feels heavy: pick a weight you could lift ~12 times'
      );
      // The prescribed number is unchanged by the explanation.
      expect(screen.getByTestId('suggestion-source').closest('[data-testid="suggestion-strip"]')).toHaveTextContent(
        /^60 kg × 8–12 @ 2 RIR/
      );
    });

    it('with history, the banner points at the user’s own sets — once', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          previousSets={[{ weightKg: 100, reps: 10, rpe: 8 }]}
        />
      );
      // The banner paragraph names the user's own sets, and never twice
      // (reason + a repeated "From your last session" line).
      const banner = screen.getByTestId('suggestion-rir-plain').closest('[data-testid="suggestion-strip"]')?.textContent ?? '';
      expect(banner).toMatch(/last (session|set)|Last (time|set) |recent sets on this lift/);
      expect((banner.match(/last session/g) ?? []).length).toBeLessThanOrEqual(1);
    });

    it('UX round 14: a load step prefills and headlines the reps predicted at the target RIR, not the range floor', () => {
      // Bench: last time 3 × 135 lbs × 10 at 2 RIR, range 6–10. The engine
      // steps the load one increment and resets its ask to the floor (6);
      // the strip's own forecast at the new load says ~9 reps leaves 2.
      const prev = [0, 1, 2].map(() => ({ weightKg: 135 / 2.20462, reps: 10, rpe: 8 }));
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          exercise={createMockExercise({ name: 'Barbell Bench Press', minWeightIncrementKg: 5 / 2.20462 })}
          block={createMockBlock({ targetRepRange: [6, 10] as [number, number], targetWeightKg: 135 / 2.20462 })}
          previousSets={prev}
          exerciseHistory={{ lastWorkoutDate: weeksAgo(1), lastWorkoutSets: prev, estimatedE1RM: 0, personalRecord: null, totalSessions: 4 }}
          isActive={true}
        />
      );
      const banner = screen.getByTestId('suggestion-source').closest('[data-testid="suggestion-strip"]')!;
      // Weight unchanged: one step up from 135.
      expect(banner).toHaveTextContent(/^140 lbs × 9 @ 2 RIR/);
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent('135 lbs × 10');
      // The prefill agrees with the headline.
      expect(screen.getByRole('button', { name: /Reps: 9 reps/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Reps: 6 reps/ })).not.toBeInTheDocument();
    });

    it('explains "RIR" accessibly where the banner shows the target', () => {
      render(<ExerciseCard {...defaultProps} isActive={true} />);
      const abbr = screen
        .getAllByText('RIR')
        .find((el) => el.tagName === 'ABBR');
      expect(abbr).toHaveAttribute('title', 'reps in reserve: how many more you could have done');
      expect(abbr?.closest('span')).toHaveTextContent(
        /@ \d RIR \(reps in reserve: how many more you could have done\)/
      );
    });

    it('surfaces the readiness easing in the suggestion reason', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          readinessModulation={{
            rirDelta: 1,
            suggestSetReduction: false,
            banner: 'Adjusted for readiness — leaving one extra rep in reserve today',
          }}
        />
      );

      // The easing rides the visible source line (the full reason is in the
      // ⓘ sheet), so a raised target is never unexplained on the strip.
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(/eased for readiness/);
      // Target RIR 2 + readiness delta 1 -> chip 3 pre-selected
      expect(screen.getByRole('button', { name: '3 reps in reserve (easy)' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
    });
  });

  describe('Weight-edit reps recompute (field-edit rules)', () => {
    // The reps auto-adjust after a weight edit is debounced by 400ms, so these
    // tests drive time explicitly.
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    const setupUser = () => userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    const flushDebounce = () => {
      act(() => {
        jest.advanceTimersByTime(450);
      });
    };

    /** One completed working set: 100 kg × 10 @ RPE 8 (2 RIR) against 8-12 @ 2. */
    const completedSet = () =>
      createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8 });

    const editWeight = async (user: ReturnType<typeof setupUser>, current: RegExp, value: string) => {
      await user.click(screen.getByRole('button', { name: current }));
      const input = screen.getByRole('spinbutton', { name: 'Weight' });
      await user.clear(input);
      await user.type(input, value);
    };

    it('recomputes reps from the suggestion e1RM when the weight is edited', async () => {
      const user = setupUser();
      render(
        <ExerciseCard
          {...defaultProps}
          sets={[completedSet()]}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // Suggestion prefill off the completed set: hold 100 kg, predict 9 reps.
      expect(screen.getByRole('button', { name: /Reps: 9 reps/ })).toBeInTheDocument();

      await editWeight(user, /Weight: 100 kg/, '90');
      flushDebounce();

      // Same e1RM the suggestion used: 100×10 @ 2 RIR → 140 kg. At 90 kg:
      // 30·(140/90 − 1) − 2 = 14.7, de-rated ×0.95 (one set done) → 14.
      // A real prediction — NOT the rep-range max (12) or the display cap (17).
      expect(screen.getByRole('button', { name: /Reps: 14 reps/ })).toBeInTheDocument();
    });

    it('predicts fewer reps for a heavier edit (same anchor, smooth curve)', async () => {
      const user = setupUser();
      render(
        <ExerciseCard
          {...defaultProps}
          sets={[completedSet()]}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await editWeight(user, /Weight: 100 kg/, '110');
      flushDebounce();

      // 30·(140/110 − 1) − 2 = 6.2 → ×0.95 → 6.
      expect(screen.getByRole('button', { name: /Reps: 6 reps/ })).toBeInTheDocument();
    });

    it('AMRAP row: weight edits recompute reps at RIR 0 and stay near the suggestion', async () => {
      const user = setupUser();
      // Last set 142.5×7 @ RPE 8 (2 RIR) against 5-10 @ 2 → AMRAP suggestion
      // holds 142.5 and predicts 7 + 2 = 9 reps to failure.
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 142.5, reps: 7, rpe: 8 }),
      ];
      render(
        <ExerciseCard
          {...defaultProps}
          block={createMockBlock({ targetSets: 2, targetRepRange: [5, 10] as [number, number] })}
          sets={sets}
          isActive={true}
          isAmrapSuggested={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      expect(screen.getByRole('button', { name: /Reps: 9 reps/ })).toBeInTheDocument();

      await editWeight(user, /Weight: 142\.5 kg/, '140');
      flushDebounce();

      // e1RM 142.5×7 @ 2 RIR → 185.25 kg. AMRAP predicts to failure (RIR 0):
      // 30·(185.25/140 − 1) = 9.7 → ×0.95 → 9. A visibly small move from 9,
      // never a reset to the range cap.
      expect(screen.getByRole('button', { name: /Reps: 9 reps/ })).toBeInTheDocument();
    });

    it('AMRAP row: a heavier edit predicts proportionally fewer reps', async () => {
      const user = setupUser();
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 142.5, reps: 7, rpe: 8 }),
      ];
      render(
        <ExerciseCard
          {...defaultProps}
          block={createMockBlock({ targetSets: 2, targetRepRange: [5, 10] as [number, number] })}
          sets={sets}
          isActive={true}
          isAmrapSuggested={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await editWeight(user, /Weight: 142\.5 kg/, '150');
      flushDebounce();

      // 30·(185.25/150 − 1) = 7.05 → ×0.95 → 7.
      expect(screen.getByRole('button', { name: /Reps: 7 reps/ })).toBeInTheDocument();
    });

    it('never touches reps the user edited manually, even on later weight edits', async () => {
      const user = setupUser();
      render(
        <ExerciseCard
          {...defaultProps}
          sets={[completedSet()]}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // User types their own rep count first...
      await user.click(screen.getByRole('button', { name: /Reps: 9 reps/ }));
      const repsInput = screen.getByRole('spinbutton', { name: 'Reps' });
      await user.clear(repsInput);
      await user.type(repsInput, '12');

      // ...then edits the weight. The recompute must not fire on a dirty field.
      await editWeight(user, /Weight: 100 kg/, '90');
      flushDebounce();

      expect(screen.getByRole('button', { name: /Reps: 12 reps/ })).toBeInTheDocument();
    });

    it('LIVE REPRO: session-start edit answers from the suggestion curve, not the inflated stored e1RM (32.5→35 lbs ⇒ ~6, never 20)', async () => {
      const user = setupUser();
      // Session start, nothing logged yet. Last session: 32.5 lbs × 9 @ 2 RIR
      // (14.742 kg, RPE 8) ⇒ the on-screen suggestion's curve is a ~44.4 lb
      // e1RM. The STORED all-time e1RM is stale and inflated (28 kg ≈ 62 lbs).
      // Old behavior: the edit recompute anchored on the stored 28 kg via
      // max(), predicted ~21 reps, and saturated at range-max(15)+5 = 20.
      const prevSet = { weightKg: 14.742, reps: 9, rpe: 8 };
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          block={createMockBlock({ targetRepRange: [10, 15] as [number, number], targetWeightKg: 14.742 })}
          previousSets={[prevSet]}
          exerciseHistory={{
            lastWorkoutDate: weeksAgo(1),
            lastWorkoutSets: [prevSet],
            estimatedE1RM: 28, // inflated vs the ~20.1 kg the suggestion implies
            personalRecord: null,
            totalSessions: 12,
          }}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await editWeight(user, /Weight: /, '35');
      flushDebounce();

      // 35 lb = 15.876 kg on the 20.15 kg (44.4 lb) curve @ 2 RIR ⇒ 6 reps.
      expect(screen.getByRole('button', { name: /Reps: 6 reps/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Reps: 20 reps/ })).not.toBeInTheDocument();

      // The rationale line shows the curve working, with the e1RM it used.
      const note = screen.getByTestId('weight-edit-recompute-note');
      expect(note).toHaveTextContent('35 lbs ⇒ ~6 reps @ 2 RIR');
      expect(note).toHaveTextContent(/from your est\. max 44(\.\d+)? lbs/);
      expect(note).not.toHaveTextContent(/e1RM/);
    });

    it('PANEL REPRO: a weight far below the working weight leaves reps alone instead of "~50 reps"', async () => {
      const user = setupUser();
      // Last session 88.2 lbs (40 kg) × 10 @ 2 RIR ⇒ ~123.5 lb est. max. A
      // beginner types 45 lbs: the curve answers ~50 reps @ 2 RIR, far past
      // the range it is valid for.
      const prevSet = { weightKg: 40, reps: 10, rpe: 8 };
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          block={createMockBlock({ targetRepRange: [8, 12] as [number, number], targetWeightKg: 40 })}
          previousSets={[prevSet]}
          exerciseHistory={{ lastWorkoutDate: weeksAgo(1), lastWorkoutSets: [prevSet], estimatedE1RM: 56, personalRecord: null, totalSessions: 6 }}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );
      const before = screen.getByRole('button', { name: /Reps: \d+ reps/ }).getAttribute('aria-label');

      await editWeight(user, /Weight: /, '45');
      flushDebounce();

      expect(screen.getByRole('button', { name: /Reps: \d+ reps/ }).getAttribute('aria-label')).toBe(before);
      expect(screen.getByTestId('weight-edit-recompute-note')).toHaveTextContent(
        '45 lbs is far below your working weight, so reps were left as they were'
      );
    });

    it('note slot stays mounted at all times — toggling it must not move the steppers (layout stability)', async () => {
      const user = setupUser();
      render(
        <ExerciseCard
          {...defaultProps}
          sets={[completedSet()]}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // Before any edit: the slot is already in the layout, just invisible.
      const note = screen.getByTestId('weight-edit-recompute-note');
      expect(note).toHaveAttribute('aria-hidden', 'true');

      // Debounced recompute fills the SAME element in.
      await editWeight(user, /Weight: 100 kg/, '90');
      flushDebounce();
      expect(screen.getByTestId('weight-edit-recompute-note')).toHaveAttribute(
        'aria-hidden',
        'false'
      );

      // A stepper press clears the note immediately — it hides, never unmounts,
      // so the logger row below cannot shift under the user's finger.
      await user.click(screen.getByRole('button', { name: 'Increase weight' }));
      expect(screen.getByTestId('weight-edit-recompute-note')).toHaveAttribute(
        'aria-hidden',
        'true'
      );
    });

    it('cold start (no e1RM anywhere): weight edits leave reps untouched', async () => {
      const user = setupUser();
      // No completed sets, no previous session, no exercise history — only the
      // planned block target (60 kg, mid-range 10 reps). There is no observed
      // e1RM, so a weight edit must not recompute (and must not reset) reps.
      render(
        <ExerciseCard {...defaultProps} isActive={true} onSetComplete={jest.fn().mockResolvedValue('id')} />
      );

      expect(screen.getByRole('button', { name: /Reps: 10 reps/ })).toBeInTheDocument();

      await editWeight(user, /Weight: 60 kg/, '40');
      flushDebounce();

      expect(screen.getByRole('button', { name: /Reps: 10 reps/ })).toBeInTheDocument();
    });

    it('UX round 14: a weight typed over a rough cold-start estimate keeps reps and claims no max', async () => {
      const user = setupUser();
      // Glute Drive repro: an 80 lb profile guess (≈ 120 lb implied max). The
      // lifter types 225. Before: reps refilled to 1, "225 lbs × 1 may be
      // near max" and "225 lbs ⇒ ~1 reps @ 2 RIR (from your est. max 120 lbs)".
      render(
        <ExerciseCard
          {...defaultProps}
          unit="lb"
          block={createMockBlock({ targetRepRange: [10, 15] as [number, number], targetWeightKg: 80 / 2.20462 })}
          isActive={true}
          onSetComplete={jest.fn().mockResolvedValue('id')}
          coldStartSuggestion={{
            weightKg: 80 / 2.20462,
            reason: 'starting point estimated from your training profile',
            explanation: 'Based on your bodyweight.',
            estimateSource: 'bodyweight_ratio',
          }}
        />
      );
      const before = screen.getByRole('button', { name: /Reps: \d+ reps/ }).getAttribute('aria-label');
      expect(before).not.toMatch(/Reps: 1 reps?/);

      await editWeight(user, /Weight: /, '225');
      flushDebounce();

      expect(screen.getByRole('button', { name: /Reps: \d+ reps/ }).getAttribute('aria-label')).toBe(before);
      expect(screen.getByTestId('weight-edit-recompute-note')).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByText(/est\. max/)).not.toBeInTheDocument();
      act(() => {
        jest.advanceTimersByTime(400);
      });
      expect(screen.queryByTestId('effort-warning')).not.toBeInTheDocument();
      expect(screen.queryByText(/may be near max/)).not.toBeInTheDocument();
    });

    it('logging the set clears the dirty flags for the next set', async () => {
      const user = setupUser();
      const onSetComplete = jest.fn().mockResolvedValue('new-set-id');
      const { rerender } = render(
        <ExerciseCard
          {...defaultProps}
          sets={[completedSet()]}
          isActive={true}
          onSetComplete={onSetComplete}
        />
      );

      // Dirty the reps field on the active set, then log it.
      await user.click(screen.getByRole('button', { name: /Reps: 9 reps/ }));
      const repsInput = screen.getByRole('spinbutton', { name: 'Reps' });
      await user.clear(repsInput);
      await user.type(repsInput, '12');
      await user.click(screen.getByRole('button', { name: 'Log set' }));
      act(() => {
        jest.advanceTimersByTime(150); // release the double-tap lock
      });

      // Parent persists the set and re-renders with it appended.
      const loggedSet = createMockSetLog({
        id: 'set-2',
        setNumber: 2,
        weightKg: 100,
        reps: 9,
        rpe: 8,
      });
      rerender(
        <ExerciseCard
          {...defaultProps}
          sets={[completedSet(), loggedSet]}
          isActive={true}
          onSetComplete={onSetComplete}
        />
      );

      // Fresh prefill for set 3: hold 100 kg, predict 8 reps.
      expect(screen.getByRole('button', { name: /Reps: 8 reps/ })).toBeInTheDocument();

      // The old set's manual-reps flag must be gone: a weight edit on the NEW
      // set recomputes again. Set 2 was rated (RPE 8 = 2 RIR), so it anchors
      // the next set (withinSessionAnchor): 100 × (1 + 11/30) = 136.7, one more
      // set of fatigue → 135.3, so at 90 kg: 30·(135.3/90 − 1) − 2 = 13.1 → 13.
      await editWeight(user, /Weight: 100 kg/, '90');
      flushDebounce();

      expect(screen.getByRole('button', { name: /Reps: 13 reps/ })).toBeInTheDocument();
    });
  });

  describe('Bodyweight support', () => {
    const bodyweightProps = {
      ...defaultProps,
      exercise: createMockExercise({
        id: 'pullup-1',
        name: 'Pull-ups',
        primaryMuscle: 'back',
        equipmentRequired: ['bodyweight'],
      }),
      userBodyweightKg: 80,
      isActive: true,
    };

    it('logs plain bodyweight sets with effectiveLoadKg = bodyweight', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('id');

      render(<ExerciseCard {...bodyweightProps} onSetComplete={onSetComplete} />);

      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          weightKg: 80,
          bodyweightData: expect.objectContaining({
            userBodyweightKg: 80,
            modification: 'none',
            effectiveLoadKg: 80,
          }),
        })
      );
    });

    it('weighted mode computes effectiveLoadKg = bodyweight + added load', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('id');

      render(<ExerciseCard {...bodyweightProps} onSetComplete={onSetComplete} />);

      // Switch to weighted mode via the segmented control
      await user.click(screen.getByRole('button', { name: 'Weighted' }));
      // Step the added load up by the exercise increment (2.5 kg)
      await user.click(screen.getByRole('button', { name: 'Increase weight' }));
      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          weightKg: 82.5,
          bodyweightData: expect.objectContaining({
            userBodyweightKg: 80,
            modification: 'weighted',
            addedWeightKg: 2.5,
            effectiveLoadKg: 82.5,
          }),
        })
      );
    });

    it('assisted mode computes effectiveLoadKg = bodyweight - assistance', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('id');

      render(<ExerciseCard {...bodyweightProps} onSetComplete={onSetComplete} />);

      await user.click(screen.getByRole('button', { name: 'Assisted' }));
      await user.click(screen.getByRole('button', { name: 'Increase weight' }));
      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          weightKg: 77.5,
          bodyweightData: expect.objectContaining({
            userBodyweightKg: 80,
            modification: 'assisted',
            assistanceWeightKg: 2.5,
            effectiveLoadKg: 77.5,
          }),
        })
      );
    });

    it('offers Weighted/Assisted off a stale weigh-in, not just today\'s', () => {
      // The page falls back to the most recent weigh-in; the card only ever
      // sees a number, so any non-null bodyweight must keep the control up.
      render(<ExerciseCard {...bodyweightProps} userBodyweightKg={72.4} />);

      expect(screen.getByRole('button', { name: 'Weighted' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Assisted' })).toBeInTheDocument();
      expect(screen.queryByTestId('bw-mode-needs-weigh-in')).not.toBeInTheDocument();
    });

    it('explains the missing control when no bodyweight is on record', () => {
      render(<ExerciseCard {...bodyweightProps} userBodyweightKg={undefined} />);

      expect(screen.queryByRole('button', { name: 'Weighted' })).not.toBeInTheDocument();
      expect(screen.getByTestId('bw-mode-needs-weigh-in')).toHaveTextContent(
        /Log your bodyweight/
      );
    });

    it('takes a mid-workout weigh-in in place and hands it to the parent in kg', async () => {
      const user = userEvent.setup();
      const onBodyweightLogged = jest.fn().mockResolvedValue(undefined);

      render(
        <ExerciseCard
          {...bodyweightProps}
          userBodyweightKg={undefined}
          onBodyweightLogged={onBodyweightLogged}
        />
      );

      await user.type(screen.getByRole('spinbutton', { name: 'Bodyweight in kg' }), '80');
      await user.click(screen.getByRole('button', { name: 'Log bodyweight' }));

      expect(onBodyweightLogged).toHaveBeenCalledWith(80);
    });

    it('converts a lb weigh-in to kg before handing it to the parent', async () => {
      const user = userEvent.setup();
      const onBodyweightLogged = jest.fn().mockResolvedValue(undefined);

      render(
        <ExerciseCard
          {...bodyweightProps}
          unit="lb"
          userBodyweightKg={undefined}
          onBodyweightLogged={onBodyweightLogged}
        />
      );

      await user.type(screen.getByRole('spinbutton', { name: 'Bodyweight in lbs' }), '176');
      await user.click(screen.getByRole('button', { name: 'Log bodyweight' }));

      // 176 lb ≈ 79.8 kg
      expect(onBodyweightLogged).toHaveBeenCalledWith(expect.closeTo(79.83, 1));
    });

    it('rejects an implausible weigh-in instead of anchoring load math to it', async () => {
      const user = userEvent.setup();
      const onBodyweightLogged = jest.fn().mockResolvedValue(undefined);

      render(
        <ExerciseCard
          {...bodyweightProps}
          userBodyweightKg={undefined}
          onBodyweightLogged={onBodyweightLogged}
        />
      );

      await user.type(screen.getByRole('spinbutton', { name: 'Bodyweight in kg' }), '5');
      await user.click(screen.getByRole('button', { name: 'Log bodyweight' }));

      expect(onBodyweightLogged).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(/between 20 and 400 kg/);
    });

    it('surfaces a save failure and lets the lifter retry', async () => {
      const user = userEvent.setup();
      const onBodyweightLogged = jest.fn().mockRejectedValue(new Error('offline'));

      render(
        <ExerciseCard
          {...bodyweightProps}
          userBodyweightKg={undefined}
          onBodyweightLogged={onBodyweightLogged}
        />
      );

      await user.type(screen.getByRole('spinbutton', { name: 'Bodyweight in kg' }), '80');
      await user.click(screen.getByRole('button', { name: 'Log bodyweight' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn't save/);
      // The form is still there for a retry once connectivity returns.
      expect(screen.getByRole('button', { name: 'Log bodyweight' })).toBeEnabled();
    });
  });

  describe('Feedback sheet (absorbs SetFeedbackCard)', () => {
    it('round-trips form rating and discomfort into the logged feedback', async () => {
      const user = userEvent.setup();
      const onSetComplete = jest.fn().mockResolvedValue('id');

      render(
        <ExerciseCard {...defaultProps} isActive={true} onSetComplete={onSetComplete} />
      );

      // Open the feedback sheet from the note icon
      await user.click(screen.getByRole('button', { name: 'Add set feedback' }));

      // Form rating
      await user.click(screen.getByText('Some breakdown'));

      // Discomfort: expand the joint picker — two taps (joint, then severity)
      await user.click(screen.getByText(/Log injury or discomfort/));
      await user.click(screen.getByTestId('joint-chip-lower_back'));
      await user.click(screen.getByTestId('joint-severity-chip-twinge'));

      // Close the sheet and log the set
      await user.click(screen.getByRole('button', { name: 'Done' }));
      await user.click(screen.getByRole('button', { name: 'Log set' }));

      expect(onSetComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          feedback: expect.objectContaining({
            form: 'some_breakdown',
            discomfort: expect.objectContaining({
              bodyPart: 'lower_back',
              severity: 'twinge',
            }),
          }),
        })
      );
    });
  });

  describe('Completed and pending set lines', () => {
    it('renders completed sets as compact lines with RIR and quality', () => {
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8, quality: 'stimulative' }),
      ];

      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);

      expect(screen.getByText(/Set 1 · 100 kg × 10/)).toBeInTheDocument();
      // rpeToRir(8) = 2. "stimulative" is the expected case, so it is not
      // printed — only other buckets are.
      expect(screen.getByText(/^2 left$/)).toBeInTheDocument();
      expect(screen.queryByText('stimulative')).not.toBeInTheDocument();
    });

    it('shows last session’s matching set next to each completed set', () => {
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8, quality: 'stimulative' }),
        createMockSetLog({ id: 'set-2', setNumber: 2, weightKg: 100, reps: 9, rpe: 8, quality: 'stimulative' }),
      ];

      render(
        <ExerciseCard
          {...defaultProps}
          sets={sets}
          isActive={true}
          previousSets={[{ weightKg: 95, reps: 10 }]}
        />
      );

      expect(screen.getByTestId('set-last-time-1')).toHaveTextContent('last 95 × 10');
      // No matching set last time → nothing printed for set 2.
      expect(screen.queryByTestId('set-last-time-2')).not.toBeInTheDocument();
    });

    it('prints the quality bucket when it is not the expected "stimulative"', () => {
      const sets = [
        createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 6, quality: 'effective' }),
      ];
      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);
      const label = screen.getByTitle(/^4\+ RIR — counts as 0\.25×/);
      expect(label).toHaveTextContent('easy');
    });

    it('shows the logged RIR from feedback, not the RPE-derived value', () => {
      // The display must prefer feedback.repsInTank over rpeToRir(set.rpe)
      // whenever the two disagree (rpeToRir(8) = 2, but the user logged 3).
      const sets = [
        createMockSetLog({
          id: 'set-1',
          setNumber: 1,
          weightKg: 100,
          reps: 10,
          rpe: 8,
          quality: 'effective',
          feedback: { repsInTank: 3, form: 'clean' },
        }),
      ];

      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);

      expect(screen.getByText(/^3 left$/)).toBeInTheDocument();
    });

    it('labels a 0 RIR set "maxed" — never "effective" (full-credit display bucket)', () => {
      const sets = [
        createMockSetLog({
          id: 'set-1',
          setNumber: 1,
          weightKg: 100,
          reps: 9,
          rpe: 10,
          quality: 'effective', // stored verdict from the live logging path
          feedback: { repsInTank: 0, form: 'clean' },
        }),
      ];

      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);

      expect(screen.getByText(/^0 left$/)).toBeInTheDocument();
      // The completed-line tag ("maxed" also appears as a RIR chip label, so
      // target the tag via its credit tooltip)
      const tag = screen.getByTitle(/full stimulus credit/);
      expect(tag).toHaveTextContent('maxed');
      expect(tag).toHaveClass('text-orange-400');
      expect(screen.queryByText('effective')).not.toBeInTheDocument();
    });

    it('labels a 3 RIR set "effective" and a 4+ RIR set "easy" (credit-tier buckets)', () => {
      const sets = [
        createMockSetLog({
          id: 'set-1',
          setNumber: 1,
          rpe: 7,
          quality: 'effective',
          feedback: { repsInTank: 3, form: 'clean' },
        }),
        createMockSetLog({
          id: 'set-2',
          setNumber: 2,
          rpe: 6,
          quality: 'effective',
          feedback: { repsInTank: 4, form: 'clean' },
        }),
      ];

      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} />);

      expect(screen.getByText('effective')).toBeInTheDocument();
      // "easy" is also a RIR chip label; the completed-line tag carries the
      // credit tooltip
      expect(screen.getByTitle(/4\+ RIR/)).toHaveTextContent('easy');
    });

    it('renders remaining sets as muted target lines', () => {
      render(<ExerciseCard {...defaultProps} isActive={true} />);

      // Active set 1 is the logger; sets 2 and 3 are pending lines
      expect(screen.getAllByText(/60 kg × 8–12 target/)).toHaveLength(2);
    });
  });

  describe('Inline set editing (RIR)', () => {
    const editableSets = [
      createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8, quality: 'stimulative' }),
    ];

    it('edits the RIR on a logged set via the chip row (rpe + exact repsInTank)', async () => {
      const user = userEvent.setup();
      const onSetEdit = jest.fn();

      render(
        <ExerciseCard {...defaultProps} sets={editableSets} isActive={true} onSetEdit={onSetEdit} />
      );

      await user.click(screen.getByText(/Set 1 · 100 kg × 10/));
      // rpeToRir(8) = 2, so the "2" chip starts selected
      expect(screen.getByRole('button', { name: 'Set RIR to 2' })).toHaveAttribute('aria-pressed', 'true');

      await user.click(screen.getByRole('button', { name: 'Set RIR to 0' }));
      await user.click(screen.getByRole('button', { name: 'Save set edit' }));

      expect(onSetEdit).toHaveBeenCalledWith('set-1', {
        weightKg: 100,
        reps: 10,
        rpe: 10, // rirToRpe(0)
        repsInTank: 0,
      });
    });

    it('weight/reps-only edits leave the stored RPE untouched and send no repsInTank', async () => {
      const user = userEvent.setup();
      const onSetEdit = jest.fn();

      render(
        <ExerciseCard {...defaultProps} sets={editableSets} isActive={true} onSetEdit={onSetEdit} />
      );

      await user.click(screen.getByText(/Set 1 · 100 kg × 10/));
      const weightInput = screen.getByLabelText('Edit weight');
      await user.clear(weightInput);
      await user.type(weightInput, '105');
      // Re-tapping the already-selected chip is also a no-op for effort
      await user.click(screen.getByRole('button', { name: 'Set RIR to 2' }));
      await user.click(screen.getByRole('button', { name: 'Save set edit' }));

      expect(onSetEdit).toHaveBeenCalledWith('set-1', { weightKg: 105, reps: 10, rpe: 8 });
    });

    it('pre-selects the chip from logged feedback (RIR 3 has its own discrete chip)', async () => {
      const user = userEvent.setup();
      const onSetEdit = jest.fn();
      const sets = [
        createMockSetLog({
          id: 'set-1',
          setNumber: 1,
          weightKg: 100,
          reps: 10,
          rpe: 7,
          quality: 'effective',
          feedback: { repsInTank: 3, form: 'clean' },
        }),
      ];

      render(<ExerciseCard {...defaultProps} sets={sets} isActive={true} onSetEdit={onSetEdit} />);

      await user.click(screen.getByText(/Set 1 · 100 kg × 10/));
      expect(screen.getByRole('button', { name: 'Set RIR to 3' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('button', { name: 'Set RIR to 2' })).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('button', { name: 'Set RIR to 4+' })).toHaveAttribute('aria-pressed', 'false');

      // Tapping a different chip changes the value; tapping the same chip re-selects it
      await user.click(screen.getByRole('button', { name: 'Set RIR to 1' }));
      await user.click(screen.getByRole('button', { name: 'Set RIR to 3' }));
      await user.click(screen.getByRole('button', { name: 'Save set edit' }));

      expect(onSetEdit).toHaveBeenCalledWith('set-1', { weightKg: 100, reps: 10, rpe: 7 });
    });
  });

  describe('Plateau badge (plateauDetector)', () => {
    it('shows the plateau pill when detectPlateau fires and opens the sheet', async () => {
      const user = userEvent.setup();
      const onRepRangeChange = jest.fn();
      const onExerciseSwap = jest.fn();

      render(
        <ExerciseCard
          {...defaultProps}
          performanceSnapshots={plateauedSnapshots}
          onRepRangeChange={onRepRangeChange}
          onExerciseSwap={onExerciseSwap}
        />
      );

      const pill = screen.getByRole('button', { name: 'Plateau' });
      await user.click(pill);

      expect(screen.getByText('Plateau detected')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Swap exercise' })).toBeInTheDocument();

      // One-tap rep-range action parsed from the suggestions
      await user.click(screen.getByRole('button', { name: /Try 5–6 reps/ }));
      expect(onRepRangeChange).toHaveBeenCalledWith([5, 6]);
    });

    it('reseeds the untouched logger prefill when the one-tap rep range is applied', async () => {
      const user = userEvent.setup();
      const onRepRangeChange = jest.fn();

      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          performanceSnapshots={plateauedSnapshots}
          onRepRangeChange={onRepRangeChange}
          previousSets={[{ weightKg: 100, reps: 10 }]}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      // Seeded from the previous session: 100 kg × 10 (inside the 8-12 target)
      expect(screen.getByRole('button', { name: /Weight: 100 kg/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reps: 10/ })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Plateau' }));
      await user.click(screen.getByRole('button', { name: /Try 5–6 reps/ }));

      expect(onRepRangeChange).toHaveBeenCalledWith([5, 6]);
      // With no completed sets the reseed effects never fire, so the button
      // itself must reprice the prefill: 100×10 @ 2 RIR → E1RM 140 kg, and
      // 140 / (1 + (6+2)/30) ≈ 110.5 → 110 at the 2.5 kg increment. A bump
      // seeds reps at the NEW range's floor (5), not the curve answer.
      expect(screen.getByRole('button', { name: /Weight: 110 kg/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reps: 5/ })).toBeInTheDocument();
    });

    it('reprices from the logged RPE when the previous set has one', async () => {
      const user = userEvent.setup();

      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          performanceSnapshots={plateauedSnapshots}
          onRepRangeChange={jest.fn()}
          previousSets={[{ weightKg: 100, reps: 10, rpe: 10 }]}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Plateau' }));
      await user.click(screen.getByRole('button', { name: /Try 5–6 reps/ }));

      // 10 reps is an unambiguous overshoot of the new 5-6 range, which wins
      // over the near-failure RIR reading: the switch reprices UP off the
      // logged E1RM. 100×10 at RPE 10 (0 RIR) → E1RM 133.3 kg, not the 140 the
      // target-RIR fallback would assume: 133.3 / (1 + (6+2)/30) ≈ 105.3 → 105.
      // A bump seeds reps at the NEW range's floor (5), not the curve answer.
      expect(screen.getByRole('button', { name: /Weight: 105 kg/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reps: 5/ })).toBeInTheDocument();
    });

    it('keeps a zero-load seed at zero when repriced into the new range', async () => {
      const user = userEvent.setup();

      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          performanceSnapshots={plateauedSnapshots}
          onRepRangeChange={jest.fn()}
          previousSets={[{ weightKg: 0, reps: 10 }]}
          onSetComplete={jest.fn().mockResolvedValue('id')}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Plateau' }));
      await user.click(screen.getByRole('button', { name: /Try 5–6 reps/ }));

      // Zero-load history must not be floored up to the 2.5 kg increment, and
      // with no weight lever the reps must follow the switched range instead
      // of repeating the out-of-range 10.
      expect(screen.getByRole('button', { name: /Weight: 0 kg/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Reps: 6/ })).toBeInTheDocument();
    });

    it('hides the one-tap rep-range button when the block already uses that range', async () => {
      const user = userEvent.setup();

      render(
        <ExerciseCard
          {...defaultProps}
          block={createMockBlock({ targetRepRange: [5, 6] as [number, number] })}
          performanceSnapshots={plateauedSnapshots}
          onRepRangeChange={jest.fn()}
          onExerciseSwap={jest.fn()}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Plateau' }));

      expect(screen.getByText('Plateau detected')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Try 5–6 reps/ })).not.toBeInTheDocument();
      // Swap remains available as the actionable follow-up
      expect(screen.getByRole('button', { name: 'Swap exercise' })).toBeInTheDocument();
    });

    it('does not show the plateau pill without enough history', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          performanceSnapshots={plateauedSnapshots.slice(0, 2)}
        />
      );

      expect(screen.queryByRole('button', { name: 'Plateau' })).not.toBeInTheDocument();
    });
  });

  describe('Progression pace pill', () => {
    /** Five weekly sessions gaining ~1% E1RM/week — well ahead of the
     *  intermediate expectation (0.3%/wk) used when no user is in the store. */
    const progressingSnapshots: ExercisePerformanceSnapshot[] = [0, 1, 2, 3, 4].map((i) =>
      createSnapshot({
        id: `p${i}`,
        sessionDate: weeksAgo(4 - i),
        estimatedE1RM: Math.round(120 * Math.pow(1.01, i) * 10) / 10,
        topSetWeightKg: 100 + i * 2.5,
      })
    );

    it('shows the trend-ahead pill for a lift progressing faster than expected', () => {
      render(
        <ExerciseCard {...defaultProps} performanceSnapshots={progressingSnapshots} />
      );
      // Phase 4 relabel: the pill is a TREND statement, not a prescription one.
      expect(screen.getByText(/Trend: ahead/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Plateau' })).not.toBeInTheDocument();
    });

    it('never shows "Trend: ahead" next to a stall pill — the stall wins', () => {
      const stalled = (date: string) => ({
        date,
        sets: [10, 10, 10].map((r) => ({ weightKg: 100, reps: r, rir: 2 })),
      });
      render(
        <ExerciseCard
          {...defaultProps}
          performanceSnapshots={progressingSnapshots}
          progressionHealthSessions={[stalled(weeksAgo(3)), stalled(weeksAgo(2)), stalled(weeksAgo(1)), stalled(weeksAgo(0))]}
        />
      );
      expect(screen.getByTestId('progression-stall-pill')).toBeInTheDocument();
      expect(screen.queryByText(/Trend: ahead/)).not.toBeInTheDocument();
    });

    it('suppresses the pace pill when the plateau badge is showing', () => {
      render(
        <ExerciseCard {...defaultProps} performanceSnapshots={plateauedSnapshots} />
      );
      expect(screen.getByRole('button', { name: 'Plateau' })).toBeInTheDocument();
      expect(screen.queryByText(/Trend: ahead/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Trend: on pace/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Trend: behind/)).not.toBeInTheDocument();
    });

    it('shows no pace pill without enough history', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          performanceSnapshots={progressingSnapshots.slice(0, 2)}
        />
      );
      expect(screen.queryByText(/Trend: ahead/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Trend: on pace/)).not.toBeInTheDocument();
    });
  });

  describe('Rest Timer Integration', () => {
    it('leaves the live countdown to the floating rest card (no second timer in the card)', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          showRestTimer={true}
          timerSeconds={120}
          timerInitialSeconds={180}
          timerIsRunning={true}
        />
      );

      expect(screen.queryByTestId('inline-rest-timer')).not.toBeInTheDocument();
    });

    it('keeps "Rested for" in the card after a skipped rest', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          isActive={true}
          showRestTimer={false}
          timerIsSkipped={true}
          timerRestedSeconds={84}
          timerSeconds={0}
          timerInitialSeconds={180}
          timerIsRunning={false}
        />
      );

      expect(screen.getByTestId('inline-rest-timer')).toBeInTheDocument();
    });
  });

  describe('Exercise Swap', () => {
    it('shows swap modal when triggered with showSwapOnMount', () => {
      const availableExercises = [
        createMockExercise({ id: 'ex-2', name: 'Incline Bench Press' }),
        createMockExercise({ id: 'ex-3', name: 'Dumbbell Press' }),
      ];

      render(
        <ExerciseCard
          {...defaultProps}
          availableExercises={availableExercises}
          showSwapOnMount={true}
        />
      );

      expect(screen.getByText(/swap exercise/i)).toBeInTheDocument();
    });
  });

  describe('Warmup fallback for uncalibrated working weight', () => {
    // "Find working weight" state: no stored target, no estimate, so the page
    // passes workingWeight 0 alongside the degenerate protocol it generated
    // for weight 0 (a single light-activation set).
    const uncalibratedProps = {
      ...defaultProps,
      block: createMockBlock({ targetWeightKg: 0 }),
      isActive: true,
      listIndex: 0,
      workingWeight: 0,
      warmupSets: [
        {
          setNumber: 1,
          percentOfWorking: 50,
          targetReps: 10,
          purpose: 'Light activation',
          restSeconds: 30,
        },
      ],
    };

    const typeWeight = async (user: ReturnType<typeof userEvent.setup>, value: string) => {
      await user.click(screen.getByRole('button', { name: /^Weight:/ }));
      const weightInput = screen.getByRole('spinbutton', { name: 'Weight' });
      await user.clear(weightInput);
      await user.type(weightInput, value);
    };

    it('hides the warmup protocol while no weight is known or entered', () => {
      render(<ExerciseCard {...uncalibratedProps} />);
      expect(screen.queryByText('Warmup protocol')).not.toBeInTheDocument();
    });

    it('surfaces a full protocol computed from the weight typed into the set input', async () => {
      const user = userEvent.setup();
      render(<ExerciseCard {...uncalibratedProps} />);

      await typeWeight(user, '100');

      expect(screen.getByText('Warmup protocol')).toBeInTheDocument();

      // Expand the table and check the protocol was regenerated for 100 kg
      // (multi-set barbell ramp), not the single-set weight-0 protocol.
      await user.click(screen.getByText('Warmup protocol'));
      expect(screen.getByText('W1')).toBeInTheDocument();
      expect(screen.getByText('W3')).toBeInTheDocument();
    });

    it('keeps the page-provided protocol when a working weight is already known', async () => {
      const user = userEvent.setup();
      render(<ExerciseCard {...uncalibratedProps} workingWeight={100} />);

      expect(screen.getByText('Warmup protocol')).toBeInTheDocument();
      await user.click(screen.getByText('Warmup protocol'));
      expect(screen.getByText('W1')).toBeInTheDocument();
      expect(screen.queryByText('W2')).not.toBeInTheDocument();
    });

    it('does not invent warmups when the page passed none (muscle already warm)', async () => {
      const user = userEvent.setup();
      render(<ExerciseCard {...uncalibratedProps} warmupSets={[]} />);

      await typeWeight(user, '100');

      expect(screen.queryByText('Warmup protocol')).not.toBeInTheDocument();
    });
  });

  describe('Warmup plate calculator (per-row trigger)', () => {
    const warmupPlateProps = {
      ...defaultProps,
      isActive: true,
      listIndex: 0,
      workingWeight: 100,
      warmupSets: [
        { setNumber: 1, percentOfWorking: 0, targetReps: 10, purpose: 'Bar warmup', restSeconds: 30 },
        { setNumber: 2, percentOfWorking: 50, targetReps: 5, purpose: 'Neuro prep', restSeconds: 45 },
      ],
    };

    const expandWarmups = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByText('Warmup protocol'));
    };

    it('opens the calculator pre-filled with the row load in kg', async () => {
      const user = userEvent.setup();
      const onPlateCalculatorOpen = jest.fn();
      render(
        <ExerciseCard {...warmupPlateProps} onPlateCalculatorOpen={onPlateCalculatorOpen} />
      );

      await expandWarmups(user);
      await user.click(
        screen.getByRole('button', { name: 'Open plate calculator for warmup set 2' })
      );

      // 50% of the 100 kg working weight
      expect(onPlateCalculatorOpen).toHaveBeenCalledWith(50);
    });

    it('offers no plates trigger on a zero-load row (empty bar)', async () => {
      const user = userEvent.setup();
      render(<ExerciseCard {...warmupPlateProps} onPlateCalculatorOpen={jest.fn()} />);

      await expandWarmups(user);

      expect(
        screen.queryByRole('button', { name: 'Open plate calculator for warmup set 1' })
      ).not.toBeInTheDocument();
    });

    it('renders no trigger when the page does not wire the calculator', async () => {
      const user = userEvent.setup();
      render(<ExerciseCard {...warmupPlateProps} />);

      await expandWarmups(user);

      expect(
        screen.queryByRole('button', { name: /Open plate calculator/ })
      ).not.toBeInTheDocument();
    });
  });
});

describe('rep_total progression path (ADD 2)', () => {
  const LB135_KG = 61.23496995;
  // Set 3 fell below the 12-rep floor → the increment is NOT earned:
  // the session repeats the load (held VERBATIM) and chases the total.
  const prevSets = [
    { weightKg: LB135_KG, reps: 20, rpe: 9 },
    { weightKg: LB135_KG, reps: 18, rpe: 9 },
    { weightKg: LB135_KG, reps: 10, rpe: 9 },
  ];
  const repTotalProps = {
    sets: [],
    unit: 'lb' as const,
    exercise: createMockExercise({
      id: 'seated-calf',
      name: 'Seated Calf Raise',
      progressionModel: 'rep_total' as const,
      repBoundary: 'drifting' as const,
      minWeightIncrementKg: 4.54,
    }),
    block: createMockBlock({
      exerciseId: 'seated-calf',
      targetRepRange: [12, 20] as [number, number],
      targetWeightKg: LB135_KG,
    }),
    previousSets: prevSets,
    exerciseHistory: {
      lastWorkoutDate: weeksAgo(1),
      lastWorkoutSets: prevSets,
      estimatedE1RM: 0, // all sets beyond the canonical domain
      personalRecord: null,
      totalSessions: 5,
      estimableSetCount: 0,
      inestimableSetCount: 9,
    },
    isActive: true,
    onSetComplete: jest.fn().mockResolvedValue('id'),
  };

  it('banner frames rep-total progression and holds the load verbatim', () => {
    render(<ExerciseCard {...repTotalProps} />);
    // 61.23496995 kg round-trips to exactly 135 lbs — no grid snapping.
    expect(screen.getByRole('button', { name: /Weight: 135 lbs/ })).toBeInTheDocument();
    expect(screen.getByText(/rep-total/)).toBeInTheDocument();
    // Increment not earned (set 3 below the floor) → chase-the-total copy.
    expect(screen.getByText(/beat last session's 48 total reps/)).toBeInTheDocument();
  });

  it('shows no estimated 1RM and no trend pill', () => {
    render(<ExerciseCard {...repTotalProps} performanceSnapshots={[]} />);
    expect(screen.queryByText(/Estimated 1RM/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Trend:/)).not.toBeInTheDocument();
  });

  it('auto-classifies from history when no explicit model is set', () => {
    render(
      <ExerciseCard
        {...repTotalProps}
        exercise={createMockExercise({
          id: 'seated-calf',
          name: 'Seated Calf Raise',
          progressionModel: null,
          minWeightIncrementKg: 4.54,
        })}
      />
    );
    expect(screen.getByText(/rep-total/)).toBeInTheDocument();
  });
});

describe('lb lifter suggestions land on loadable weights (kg-native history)', () => {
  // Synthetic-panel defect (2026-11-22): history stored in round kg (70 kg,
  // 27.5 kg) prefilled "154.3 lbs" / "60.6 lbs", and the stepper walked
  // 154.3 → 159.3 → 164.3. Display + prefill snap to the loadable grid.
  const prevSets = [
    { weightKg: 70, reps: 15, rpe: 9 },
    { weightKg: 70, reps: 15, rpe: 9 },
    { weightKg: 70, reps: 10, rpe: 9 },
  ];
  const props = {
    sets: [],
    unit: 'lb' as const,
    exercise: createMockExercise({
      id: 'row',
      name: 'Barbell Row',
      equipmentRequired: ['barbell'],
      progressionModel: 'rep_total' as const,
      minWeightIncrementKg: 2.27,
    }),
    block: createMockBlock({
      exerciseId: 'row',
      targetRepRange: [12, 20] as [number, number],
      targetWeightKg: 70,
    }),
    previousSets: prevSets,
    exerciseHistory: {
      lastWorkoutDate: weeksAgo(1),
      lastWorkoutSets: prevSets,
      estimatedE1RM: 0,
      personalRecord: null,
      totalSessions: 5,
    },
    isActive: true,
    onSetComplete: jest.fn().mockResolvedValue('id'),
  };

  it('prefills and suggests 155 lbs, not the 154.3 conversion artifact', () => {
    render(<ExerciseCard {...props} />);
    expect(screen.getByRole('button', { name: /Weight: 155 lbs/ })).toBeInTheDocument();
    // Pending set lines repeat the suggestion; the logged-history line keeps
    // the exact stored value (it is a record, not a suggestion).
    expect(screen.getAllByText(/155 lbs × 12–20 target/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/154\.3 lbs × 12–20 target/)).not.toBeInTheDocument();
  });

  it('the + stepper moves onto the 5 lb grid', async () => {
    const user = userEvent.setup();
    render(<ExerciseCard {...props} />);
    await user.click(screen.getByRole('button', { name: 'Increase weight' }));
    expect(screen.getByRole('button', { name: /Weight: 160 lbs/ })).toBeInTheDocument();
  });

  it('re-grids a mounted card when the plate calculator changes the smallest plate', async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    render(<ExerciseCard {...props} />);
    // 5 lb plates on a 45 lb bar: loadable loads are 145 / 155 / 165.
    act(() => storeSmallestPlate('lb', 5));
    await user.click(screen.getByRole('button', { name: 'Increase weight' }));
    expect(screen.getByRole('button', { name: /Weight: 165 lbs/ })).toBeInTheDocument();
    window.localStorage.clear();
  });

  it('a kg lifter sees the same history on the kg grid', () => {
    render(<ExerciseCard {...props} unit="kg" />);
    expect(screen.getByRole('button', { name: /Weight: 70 kg/ })).toBeInTheDocument();
  });
});

describe('warmup decision rendering (warmup engine)', () => {
  const decisionProps = {
    exercise: createMockExercise({
      id: 'arnold',
      name: 'Arnold Press',
      primaryMuscle: 'front_delts',
      minWeightIncrementKg: 2.5,
    }),
    block: createMockBlock({ exerciseId: 'arnold', targetWeightKg: 20.4 }),
    sets: [],
    unit: 'lb' as const,
    isActive: true,
    workingWeight: 20.4,
    onSetComplete: jest.fn().mockResolvedValue('id'),
    onWarmupComplete: jest.fn(),
  };

  const rampDecision = {
    kind: 'targeted_ramp' as const,
    reason:
      'Muscle is warm (7 prior sets overlap the target muscle), but rotation not yet loaded today — one targeted ramp set, full ROM.',
    sets: [
      {
        setNumber: 1,
        percentOfWorking: 60,
        targetReps: 10,
        purpose: 'Groove rotation',
        restSeconds: 45,
        reason: 'rotation not yet loaded today',
      },
    ],
  };

  it('renders the null decision WITH its reason — never silent empty space', () => {
    render(
      <ExerciseCard
        {...decisionProps}
        warmupDecision={{
          kind: 'none',
          reason: 'No warmup needed — 7 prior sets warmed the target muscle, load is modest.',
          sets: [],
        }}
      />
    );
    expect(screen.getByTestId('warmup-decision-none')).toHaveTextContent(
      /No warmup needed — 7 prior sets/
    );
    expect(screen.queryByText('Warmup protocol')).not.toBeInTheDocument();
  });

  it('renders a targeted ramp set with its stated reason', async () => {
    const user = userEvent.setup();
    render(<ExerciseCard {...decisionProps} warmupDecision={rampDecision} />);

    // Header names the decision kind, not a generic protocol
    expect(screen.getByText('Ramp set')).toBeInTheDocument();
    await user.click(screen.getByText('Ramp set'));

    // Decision reason + per-set reason are visible
    expect(screen.getByTestId('warmup-decision-reason')).toHaveTextContent(/rotation not yet loaded today/);
    expect(screen.getByText('Groove rotation')).toBeInTheDocument();
    expect(screen.getByText('rotation not yet loaded today')).toBeInTheDocument();
    expect(screen.getByText('W1')).toBeInTheDocument();
  });

  it('completing a ramp set never logs it as a set row (set_type stays out of the anchor pool)', async () => {
    const user = userEvent.setup();
    const onSetComplete = jest.fn().mockResolvedValue('id');
    const onWarmupComplete = jest.fn();
    render(
      <ExerciseCard
        {...decisionProps}
        onSetComplete={onSetComplete}
        onWarmupComplete={onWarmupComplete}
        warmupDecision={rampDecision}
      />
    );

    await user.click(screen.getByText('Ramp set'));
    // The completion toggle is the last cell's button in the W1 row
    const rampRow = screen.getByText('W1').closest('tr')!;
    const toggle = Array.from(rampRow.querySelectorAll('button')).pop()!;
    await user.click(toggle);

    // Rest timer fires; no set_logs write path is ever invoked
    expect(onWarmupComplete).toHaveBeenCalledWith(45);
    expect(onSetComplete).not.toHaveBeenCalled();
  });

  it('a decision with sets supersedes the legacy warmupSets prop', () => {
    render(
      <ExerciseCard
        {...decisionProps}
        warmupSets={[
          { setNumber: 1, percentOfWorking: 50, targetReps: 10, purpose: 'Legacy set' },
          { setNumber: 2, percentOfWorking: 75, targetReps: 5, purpose: 'Legacy set 2' },
        ]}
        warmupDecision={rampDecision}
      />
    );
    expect(screen.getByText('Ramp set')).toBeInTheDocument();
    expect(screen.getByText(/\(0\/1\)/)).toBeInTheDocument();
  });
});

describe('warmup decision with unknown working weight (Codex review fix)', () => {
  // A cold-start decision computed with workingWeightKg = 0 was step-shaped
  // for the engine's 60 kg placeholder. Typing the real first-set weight
  // must rebuild the ladder for THAT load, not just rescale percentages.
  const unknownLoadProps = {
    exercise: createMockExercise({ equipmentRequired: ['dumbbells'] }),
    block: createMockBlock({ targetWeightKg: 0 }),
    sets: [],
    unit: 'kg' as const,
    isActive: true,
    workingWeight: 0,
    onSetComplete: jest.fn().mockResolvedValue('id'),
  };
  // The 60 kg placeholder shape: three steps (40/60/80)
  const placeholderDecision = {
    kind: 'full_protocol' as const,
    reason: 'Cold start — no prior sets this session overlap the target muscle. Full ramp protocol.',
    sets: [
      { setNumber: 1, percentOfWorking: 40, targetReps: 8, purpose: 'Movement groove', restSeconds: 30 },
      { setNumber: 2, percentOfWorking: 60, targetReps: 5, purpose: 'Neuro prep', restSeconds: 60 },
      { setNumber: 3, percentOfWorking: 80, targetReps: 3, purpose: 'CNS activation', restSeconds: 75 },
    ],
  };

  const typeWeight = async (user: ReturnType<typeof userEvent.setup>, value: string) => {
    await user.click(screen.getByRole('button', { name: /^Weight:/ }));
    const weightInput = screen.getByRole('spinbutton', { name: 'Weight' });
    await user.clear(weightInput);
    await user.type(weightInput, value);
  };

  it('rebuilds the step ladder from the typed weight instead of keeping the 60 kg shape', async () => {
    const user = userEvent.setup();
    render(<ExerciseCard {...unknownLoadProps} warmupDecision={placeholderDecision} />);

    // 30 kg belongs in the two-step 50/75 ladder, not the 60 kg three-step one
    await typeWeight(user, '30');
    await user.click(screen.getByText('Warmup protocol'));

    expect(screen.getByText('W1')).toBeInTheDocument();
    expect(screen.getByText('W2')).toBeInTheDocument();
    expect(screen.queryByText('W3')).not.toBeInTheDocument();
  });

  it('keeps the decision sets verbatim when the working weight was known', () => {
    render(
      <ExerciseCard {...unknownLoadProps} workingWeight={60} warmupDecision={placeholderDecision} />
    );
    expect(screen.getByText(/\(0\/3\)/)).toBeInTheDocument();
  });
});

describe('bodyweight warmup loads (added weight, not effective load)', () => {
  // Reported defect: a 98 kg lifter on a bodyweight Back Extension saw a ramp
  // set of "51 kg" — 60% of the effective load, a weight nobody can set up —
  // and no way to see what they had added last session.
  const bwProps = {
    exercise: createMockExercise({
      id: 'back-ext',
      name: 'Back Extension',
      primaryMuscle: 'glutes',
      equipmentRequired: ['bodyweight'],
      minWeightIncrementKg: 2.5,
    }),
    block: createMockBlock({ exerciseId: 'back-ext', targetWeightKg: 85 }),
    sets: [],
    unit: 'kg' as const,
    isActive: true,
    userBodyweightKg: 98,
    workingWeight: 85,
    onSetComplete: jest.fn().mockResolvedValue('id'),
    onWarmupComplete: jest.fn(),
  };

  const rampDecision = {
    kind: 'targeted_ramp' as const,
    reason: 'Muscle is warm, but first hip hinging of the session — one targeted ramp set, full ROM.',
    sets: [
      {
        setNumber: 1,
        percentOfWorking: 60,
        targetReps: 10,
        purpose: 'Groove hip hinging',
        restSeconds: 45,
      },
    ],
  };

  const historyWithAddedWeight = (bw?: { modification: 'none' | 'weighted' | 'assisted'; addedWeightKg?: number }) => ({
    lastWorkoutDate: '2026-08-02',
    lastWorkoutSets: [{ weightKg: 118, reps: 13, rpe: 7.5, ...(bw ? { bw } : {}) }],
    estimatedE1RM: 0,
    personalRecord: null,
    totalSessions: 10,
  });

  it('prescribes the ramp as bodyweight when the percentage falls below bodyweight', async () => {
    const user = userEvent.setup();
    render(<ExerciseCard {...bwProps} warmupDecision={rampDecision} />);

    await user.click(screen.getByText('Ramp set'));
    const rampRow = screen.getByText('W1').closest('tr')!;

    // The old behaviour printed 60% of the page's target weight (51 kg).
    expect(rampRow).toHaveTextContent('BW');
    expect(rampRow).not.toHaveTextContent('51');
    expect(screen.getByTestId('warmup-bodyweight-floor-note')).toHaveTextContent(
      /bodyweight is the lightest this movement goes/i
    );
  });

  it('ramps the ADDED weight when the working set carries added weight', async () => {
    const user = userEvent.setup();
    render(
      <ExerciseCard
        {...bwProps}
        warmupDecision={rampDecision}
        exerciseHistory={historyWithAddedWeight({ modification: 'weighted', addedWeightKg: 20 })}
      />
    );

    // Last session was BW+20 → the card opens in Weighted mode with 20 seeded,
    // so the working set is 118 kg and 60% of that is 70.8 kg — below the
    // lifter's 98 kg, so the ramp is bodyweight, with the belt for the top set.
    await user.click(screen.getByText('Ramp set'));
    expect(screen.getByText('W1').closest('tr')).toHaveTextContent('BW');

    // A 95% step, by contrast, IS loadable: BW + 14 kg.
    const heavyRamp = {
      ...rampDecision,
      sets: [{ ...rampDecision.sets[0], percentOfWorking: 95 }],
    };
    render(
      <ExerciseCard
        {...bwProps}
        warmupDecision={heavyRamp}
        exerciseHistory={historyWithAddedWeight({ modification: 'weighted', addedWeightKg: 20 })}
      />
    );
    expect(screen.getAllByText(/BW \+\d/).length).toBeGreaterThan(0);
  });

  it('seeds the added weight from last session instead of prescribing BW+0', () => {
    render(
      <ExerciseCard
        {...bwProps}
        exerciseHistory={historyWithAddedWeight({ modification: 'weighted', addedWeightKg: 20 })}
      />
    );
    // Mode control follows last session, and the banner carries the load.
    expect(screen.getByRole('button', { name: 'Weighted' })).toHaveAttribute('data-selected', 'true');
    expect(screen.getByText(/BW \+20 kg/)).toBeInTheDocument();
  });

  it('derives the composition for legacy sets that stored only the effective load', () => {
    render(<ExerciseCard {...bwProps} exerciseHistory={historyWithAddedWeight()} />);
    // 118 kg effective − 98 kg bodyweight ≈ BW+20, marked approximate because
    // the bodyweight of that day was never recorded.
    expect(screen.getByText(/last session ~BW\+20 kg × 13/)).toBeInTheDocument();
  });

  it('seeds from the heaviest set of an ascending session, not set 1', () => {
    // lastWorkoutSets is ordered by set_number, so an ascending session puts
    // the LIGHTEST set at index 0. Seeding from it would prescribe BW+10 for
    // a session whose top sets were BW+20.
    render(
      <ExerciseCard
        {...bwProps}
        exerciseHistory={{
          lastWorkoutDate: '2026-08-02',
          lastWorkoutSets: [
            { weightKg: 108, reps: 12, rpe: 7, bw: { modification: 'weighted' as const, addedWeightKg: 10 } },
            { weightKg: 113, reps: 10, rpe: 8, bw: { modification: 'weighted' as const, addedWeightKg: 15 } },
            { weightKg: 118, reps: 8, rpe: 9, bw: { modification: 'weighted' as const, addedWeightKg: 20 } },
          ],
          estimatedE1RM: 0,
          personalRecord: null,
          totalSessions: 10,
        }}
      />
    );
    expect(screen.getByText(/BW \+20 kg/)).toBeInTheDocument();
  });

  it('a manual mode change outranks the last-session default', async () => {
    const user = userEvent.setup();
    render(
      <ExerciseCard
        {...bwProps}
        exerciseHistory={historyWithAddedWeight({ modification: 'weighted', addedWeightKg: 20 })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Bodyweight' }));
    expect(screen.getByRole('button', { name: 'Bodyweight' })).toHaveAttribute('data-selected', 'true');
  });
});

describe('timed holds are bodyweight, not zero-load lifts', () => {
  // Reported defect: a Dead Hang rendered a weight stepper sitting at 0 and
  // "Log set" was disabled — the exercise row's is_bodyweight flag was false
  // (the column is NOT NULL DEFAULT false and was never backfilled for
  // station movements), so the card asked for an external load the movement
  // does not have. A hang IS loaded — by the lifter.
  const deadHangProps = {
    exercise: createMockExercise({
      id: 'dead-hang',
      name: 'Dead Hang',
      primaryMuscle: 'forearms',
      secondaryMuscles: ['lats'],
      mechanic: 'isolation' as const,
      defaultRepRange: [20, 60] as [number, number],
      equipmentRequired: ['pull-up bar'],
      exerciseType: 'duration_based' as const,
      isBodyweight: false,
      minWeightIncrementKg: 0,
    }),
    block: createMockBlock({
      exerciseId: 'dead-hang',
      targetRepRange: [20, 60] as [number, number],
      targetWeightKg: 0,
    }),
    sets: [],
    unit: 'kg' as const,
    isActive: true,
    userBodyweightKg: 80,
    onSetComplete: jest.fn().mockResolvedValue('id'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders BW instead of a weight stepper even with the flag unset', () => {
    render(<ExerciseCard {...deadHangProps} />);

    expect(screen.getByText('BW')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Increase weight' })).not.toBeInTheDocument();
  });

  it('logs the hold at bodyweight as the effective load', async () => {
    const user = userEvent.setup();
    const onSetComplete = jest.fn().mockResolvedValue('id');
    render(<ExerciseCard {...deadHangProps} onSetComplete={onSetComplete} />);

    const logButton = screen.getByRole('button', { name: /Log set/i });
    expect(logButton).toBeEnabled();
    await user.click(logButton);

    expect(onSetComplete).toHaveBeenCalledTimes(1);
    const logged = onSetComplete.mock.calls[0][0];
    expect(logged.weightKg).toBe(80);
    expect(logged.bodyweightData).toMatchObject({
      userBodyweightKg: 80,
      modification: 'none',
      effectiveLoadKg: 80,
    });
  });

  it('still asks for a load on a timed hold that names its implement', () => {
    render(
      <ExerciseCard
        {...deadHangProps}
        exercise={createMockExercise({
          id: 'pinch-hold',
          name: 'Plate Pinch Hold',
          primaryMuscle: 'forearms',
          equipmentRequired: ['weight plates'],
          exerciseType: 'duration_based' as const,
          isBodyweight: false,
        })}
      />
    );

    expect(screen.getByRole('button', { name: 'Increase weight' })).toBeInTheDocument();
  });
});

describe('swipe-to-delete requires tap to confirm', () => {
  const swipeProps = () => ({
    exercise: createMockExercise(),
    block: createMockBlock(),
    sets: [createMockSetLog({ id: 'set-1', setNumber: 1 })],
    unit: 'kg' as const,
    isActive: true,
    onSetDelete: jest.fn(),
  });

  /** The completed set line that carries the touch handlers */
  const getRow = () => screen.getByText(/Set 1 ·/).parentElement as HTMLElement;

  const swipeLeft = (row: HTMLElement, distance: number) => {
    fireEvent.touchStart(row, { touches: [{ clientX: 300 }] });
    fireEvent.touchMove(row, { touches: [{ clientX: 300 - distance }] });
    fireEvent.touchEnd(row);
  };

  it('does not delete on swipe alone — it reveals a Delete button', () => {
    const props = swipeProps();
    render(<ExerciseCard {...props} />);

    swipeLeft(getRow(), 120);

    expect(props.onSetDelete).not.toHaveBeenCalled();
    expect(screen.getByTestId('confirm-delete-set-1')).toBeInTheDocument();
  });

  it('deletes only when the revealed Delete button is tapped', () => {
    const props = swipeProps();
    render(<ExerciseCard {...props} />);

    swipeLeft(getRow(), 120);
    fireEvent.click(screen.getByTestId('confirm-delete-set-1'));

    expect(props.onSetDelete).toHaveBeenCalledTimes(1);
    expect(props.onSetDelete).toHaveBeenCalledWith('set-1');
  });

  it('tapping the row dismisses the Delete button without deleting', () => {
    const props = swipeProps();
    render(<ExerciseCard {...props} />);

    swipeLeft(getRow(), 120);
    expect(screen.getByTestId('confirm-delete-set-1')).toBeInTheDocument();

    // A real tap = touchstart + touchend (no move) followed by click
    const row = getRow();
    fireEvent.touchStart(row, { touches: [{ clientX: 300 }] });
    fireEvent.touchEnd(row);
    fireEvent.click(row);

    expect(screen.queryByTestId('confirm-delete-set-1')).not.toBeInTheDocument();
    expect(props.onSetDelete).not.toHaveBeenCalled();
  });

  it('a short swipe neither deletes nor reveals the Delete button', () => {
    const props = swipeProps();
    render(<ExerciseCard {...props} />);

    swipeLeft(getRow(), 50);

    expect(props.onSetDelete).not.toHaveBeenCalled();
    expect(screen.queryByTestId('confirm-delete-set-1')).not.toBeInTheDocument();
  });
});

describe('warmup checkmark persistence (~15 min warmth window)', () => {
  const warmupProps = () => ({
    exercise: createMockExercise(),
    block: createMockBlock(),
    sets: [],
    unit: 'kg' as const,
    isActive: true,
    listIndex: 0,
    workingWeight: 100,
    warmupSets: [
      { setNumber: 1, percentOfWorking: 0, targetReps: 10, purpose: 'General warmup', restSeconds: 30 },
      { setNumber: 2, percentOfWorking: 50, targetReps: 5, purpose: 'Neuro prep', restSeconds: 45 },
    ],
  });

  const expandWarmups = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByText('Warmup protocol'));
  };

  it('keeps checkmarks when switching to another exercise and back', async () => {
    const user = userEvent.setup();
    const props = warmupProps();
    const { rerender } = render(<ExerciseCard {...props} />);

    await expandWarmups(user);
    await user.click(screen.getByRole('button', { name: 'Complete warmup set 1' }));

    // Switch away (another exercise becomes active) and back
    rerender(<ExerciseCard {...props} isActive={false} />);
    rerender(<ExerciseCard {...props} isActive={true} />);

    // Reactivation auto-expands the table; W1 is still checked, W2 is not
    expect(
      screen.getByRole('button', { name: 'Mark warmup set 1 incomplete' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Complete warmup set 2' })
    ).toBeInTheDocument();
  });

  it('keeps checkmarks across an unmount/remount (page reload) inside the window', async () => {
    const user = userEvent.setup();
    const props = warmupProps();
    const { unmount } = render(<ExerciseCard {...props} />);

    await expandWarmups(user);
    await user.click(screen.getByRole('button', { name: 'Complete warmup set 2' }));
    unmount();

    render(<ExerciseCard {...props} />);
    await expandWarmups(user);
    expect(
      screen.getByRole('button', { name: 'Mark warmup set 2 incomplete' })
    ).toBeInTheDocument();
  });

  it('resets checkmarks on reactivation once they are older than the window', async () => {
    const user = userEvent.setup();
    const props = warmupProps();
    const { rerender } = render(<ExerciseCard {...props} />);

    await expandWarmups(user);
    await user.click(screen.getByRole('button', { name: 'Complete warmup set 1' }));

    rerender(<ExerciseCard {...props} isActive={false} />);

    // Backdate the stored checkmark past the 15-minute window
    const staleIso = new Date(Date.now() - WARMUP_COMPLETION_TTL_MS - 60_000).toISOString();
    act(() => {
      useWorkoutStore.setState({
        warmupCompletions: { 'block-1:exercise-1': { 1: staleIso } },
      });
    });

    rerender(<ExerciseCard {...props} isActive={true} />);

    expect(
      screen.getByRole('button', { name: 'Complete warmup set 1' })
    ).toBeInTheDocument();
    expect(useWorkoutStore.getState().warmupCompletions['block-1:exercise-1']).toBeUndefined();
  });

  it('does not carry checkmarks onto a swapped-in exercise on the same block', async () => {
    const user = userEvent.setup();
    const props = warmupProps();
    const { rerender } = render(<ExerciseCard {...props} />);

    await expandWarmups(user);
    await user.click(screen.getByRole('button', { name: 'Complete warmup set 1' }));

    // Mid-workout swap: the page keeps the block id and replaces the exercise
    rerender(
      <ExerciseCard
        {...props}
        exercise={createMockExercise({ id: 'exercise-2', name: 'Incline Press' })}
      />
    );

    // The replacement's protocol starts unchecked; the old exercise's
    // checkmarks stay under their own key (and would restore on swap-back).
    expect(
      screen.getByRole('button', { name: 'Complete warmup set 1' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark warmup set 1 incomplete' })).toBeNull();
    expect(useWorkoutStore.getState().warmupCompletions['block-1:exercise-1'][1]).toBeDefined();
  });

  it('persists "Skip warmup (already warm)" across an exercise switch', async () => {
    const user = userEvent.setup();
    const props = warmupProps();
    const { rerender } = render(<ExerciseCard {...props} />);

    await expandWarmups(user);
    await user.click(screen.getByText('Skip warmup (already warm)'));

    rerender(<ExerciseCard {...props} isActive={false} />);
    rerender(<ExerciseCard {...props} isActive={true} />);

    // All sets stay checked, so the header shows the full count
    expect(screen.getByText('(2/2)')).toBeInTheDocument();
  });
});

describe('ExerciseCard — motion capture integration', () => {
  const base = {
    exercise: createMockExercise(),
    block: createMockBlock(),
    unit: 'kg' as const,
    isActive: true,
    onSetComplete: jest.fn().mockResolvedValue('id'),
  };
  const logged = [createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8 })];

  it('prefills an untouched rep field with the sensor count', async () => {
    const { rerender } = render(<ExerciseCard {...base} sets={logged} />);
    expect(screen.getByRole('button', { name: /^Reps: 9 reps/ })).toBeInTheDocument();
    rerender(<ExerciseCard {...base} sets={logged} motionRepPrefill={{ nonce: 1, reps: 11 }} />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Reps: 11 reps/ })).toBeInTheDocument()
    );
    expect(screen.queryByTestId('motion-rep-offer')).not.toBeInTheDocument();
  });

  it('offers instead of overwriting a rep count the lifter already set', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<ExerciseCard {...base} sets={logged} />);
    await user.click(screen.getByRole('button', { name: 'Increase reps' })); // 9 → 10, user-owned
    rerender(<ExerciseCard {...base} sets={logged} motionRepPrefill={{ nonce: 2, reps: 12 }} />);
    expect(await screen.findByTestId('motion-rep-offer')).toHaveTextContent(
      'Sensor counted 12. Use this?'
    );
    expect(screen.getByRole('button', { name: /^Reps: 10 reps/ })).toBeInTheDocument();
    await user.click(screen.getByTestId('motion-rep-offer-use'));
    expect(screen.getByRole('button', { name: /^Reps: 12 reps/ })).toBeInTheDocument();
  });

  it('renders the Start/Stop slot under the active logger row', () => {
    render(<ExerciseCard {...base} sets={logged} motionCaptureSlot={<button>Start capture</button>} />);
    expect(screen.getByRole('button', { name: 'Start capture' })).toBeInTheDocument();
  });

  it('merges the coach verdict into the banner — the one home of the next-set call', () => {
    render(
      <ExerciseCard
        {...base}
        sets={logged}
        motionLatest={{ setId: 'set-1', verdictShort: 'Steady set, more in the tank', effort: { zone: 'easy', disagreement: null } }}
      />
    );
    expect(screen.getByTestId('suggestion-verdict')).toHaveTextContent('Steady set, more in the tank → 100 kg × 9');
    // The old inline reasoning moved behind the ⓘ.
    expect(screen.queryByText(/matched .* target/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('motion-recommendation')).not.toBeInTheDocument();
  });

  it('without a capture the banner verdict is the logged-effort read', () => {
    render(<ExerciseCard {...base} sets={logged} />);
    expect(screen.getByTestId('suggestion-verdict')).toHaveTextContent(/^On target → 100 kg × 9/);
  });

  it('near-failure velocity at logged 4 RIR holds an engine "add" in the banner and the prefill', async () => {
    const easySet = [createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 6 })];
    const { rerender } = render(<ExerciseCard {...base} sets={easySet} />);
    // The load moved, so the strip's reason is the set-change line (it
    // carries the effort read; no separate logged-effort verdict).
    const engineWeight = screen.getByTestId('suggestion-source').textContent ?? '';
    expect(engineWeight).toMatch(/^Set 1 was 100 kg × 10 at 4\+ left \(easier than target\) → up to /);
    expect(screen.queryByTestId('suggestion-verdict')).not.toBeInTheDocument();
    // The engine adds load off a 4-RIR set.
    expect(Number(engineWeight.match(/up to ([\d.]+) kg/)?.[1])).toBeGreaterThan(100);
    rerender(
      <ExerciseCard
        {...base}
        sets={easySet}
        motionLatest={{ setId: 'set-1', verdictShort: 'Harder than logged', effort: { zone: 'near-failure', disagreement: 'harder_than_logged' } }}
      />
    );
    expect(screen.getByTestId('suggestion-verdict')).toHaveTextContent(/^Harder than logged → 100 kg × /);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Weight: 100 kg/ })).toBeInTheDocument()
    );
  });

  it('set row: sensor icon tinted by confidence, cue line only when given, sheet with the next-set call', async () => {
    const user = userEvent.setup();
    const renderMotionSheet = jest.fn(({ nextSetCall }: { nextSetCall: string | null }) => (
      <div data-testid="sheet">{nextSetCall}</div>
    ));
    render(
      <ExerciseCard
        {...base}
        sets={logged}
        motionSets={{ 'set-1': { tone: 'low', cue: 'Resting 1.7+ s at the bottom' } }}
        renderMotionSheet={renderMotionSheet}
      />
    );
    expect(screen.getByTestId('set-motion-icon-1')).toHaveAttribute('data-tone', 'low');
    expect(screen.getByTestId('set-motion-cue-1')).toHaveTextContent('Resting 1.7+ s at the bottom');
    await user.click(screen.getByTestId('set-motion-cue-1'));
    expect(screen.getByTestId('sheet')).toHaveTextContent(/^Next set: hold 100 kg × 9–12\.$/);
  });

  it('set row tint: velocity loss vs the target RIR (2 here); unclear captures are muted', () => {
    const renderMotionSheet = () => null;
    const row = (zone: 'easy' | 'hard' | 'near-failure' | null, tone: 'ok' | 'low' = 'ok') =>
      ({ 'set-1': { tone, cue: null, zone } });
    const { rerender } = render(
      <ExerciseCard {...base} sets={logged} motionSets={row('hard')} renderMotionSheet={renderMotionSheet} />
    );
    expect(screen.getByTestId('set-motion-icon-1')).toHaveAttribute('data-fit', 'on-target');
    expect(screen.getByTestId('set-motion-icon-1')).toHaveClass('text-status-ok');
    expect(screen.getByTestId('set-motion-fit-bar-1')).toHaveClass('bg-status-ok');
    expect(screen.getByTestId('set-motion-icon-1')).toHaveAccessibleName(
      'Coach feedback for set 1 (slowed about as much as the target)'
    );

    rerender(<ExerciseCard {...base} sets={logged} motionSets={row('easy')} renderMotionSheet={renderMotionSheet} />);
    expect(screen.getByTestId('set-motion-icon-1')).toHaveAttribute('data-fit', 'easier');
    expect(screen.queryByTestId('set-motion-fit-bar-1')).not.toBeInTheDocument();

    rerender(
      <ExerciseCard
        {...base}
        block={createMockBlock({ targetRir: 4 })}
        sets={logged}
        motionSets={row('near-failure')}
        renderMotionSheet={renderMotionSheet}
      />
    );
    expect(screen.getByTestId('set-motion-fit-bar-1')).toHaveClass('bg-status-warn');

    rerender(<ExerciseCard {...base} sets={logged} motionSets={row(null, 'low')} renderMotionSheet={renderMotionSheet} />);
    expect(screen.getByTestId('set-motion-icon-1')).not.toHaveAttribute('data-fit');
    expect(screen.getByTestId('set-motion-icon-1')).toHaveClass('text-ink-2');
    expect(screen.queryByTestId('set-motion-fit-bar-1')).not.toBeInTheDocument();
  });

  it('no capture → no icon, no cue line (one-line row)', () => {
    render(<ExerciseCard {...base} sets={logged} renderMotionSheet={() => null} />);
    expect(screen.queryByTestId('set-motion-icon-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('set-motion-cue-1')).not.toBeInTheDocument();
  });
});

describe('ExerciseCard round 10: AMRAP note, why-this-weight, beginner wording', () => {
  const JARGON = /\bRIR\b|e1RM|\bMEV\b|\bMRV\b|AMRAP/i;
  const history = {
    lastWorkoutDate: '2024-01-10',
    lastWorkoutSets: [
      { weightKg: 100, reps: 10, rpe: 8 },
      { weightKg: 100, reps: 9, rpe: 9 },
    ],
    estimatedE1RM: 125,
    personalRecord: { weightKg: 120, reps: 1, e1rm: 120, date: '2023-12-15' },
    totalSessions: 24,
  };
  const lastSetProps = {
    exercise: createMockExercise(),
    block: createMockBlock({ targetSets: 1 }),
    sets: [],
    unit: 'kg' as const,
    isActive: true,
    // Offered, not yet accepted: the last set keeps its normal target.
    isAmrapSuggested: false,
    amrapPrompt: true,
  };
  const asBeginner = () =>
    useUserStore.setState({
      user: {
        id: 'u1',
        experience: 'novice',
        preferences: { units: 'kg', beginnerMode: true },
        volumeLandmarks: {},
      } as unknown as import('@/types/schema').User,
    });
  afterEach(() => useUserStore.setState({ user: null }));

  it('offers the to-failure last set as an opt-in note with Try it / No thanks', async () => {
    const user = userEvent.setup();
    const onAmrapAccept = jest.fn();
    const onAmrapDismiss = jest.fn();
    render(
      <ExerciseCard {...lastSetProps} onAmrapAccept={onAmrapAccept} onAmrapDismiss={onAmrapDismiss} />
    );
    expect(screen.getByTestId('amrap-note')).toHaveTextContent(
      'Optional: take this last set to failure. It checks how well you judge reps left.'
    );
    expect(screen.getByTestId('amrap-note-ok')).toHaveTextContent('Try it');
    expect(screen.getByTestId('amrap-note-skip')).toHaveTextContent('No thanks');
    await user.click(screen.getByTestId('amrap-note-ok'));
    expect(onAmrapAccept).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('amrap-note-skip'));
    expect(onAmrapDismiss).toHaveBeenCalledTimes(1);
  });

  it('shows no AMRAP note unless the page asks for it', () => {
    render(<ExerciseCard {...lastSetProps} amrapPrompt={false} />);
    expect(screen.queryByTestId('amrap-note')).not.toBeInTheDocument();
  });

  it('hides the offer once the lifter has opted in', () => {
    render(<ExerciseCard {...lastSetProps} isAmrapSuggested={true} />);
    expect(screen.queryByTestId('amrap-note')).not.toBeInTheDocument();
  });

  it('beginner mode: the active card, its sheet and history carry no jargon', async () => {
    asBeginner();
    const user = userEvent.setup();
    const { container } = render(
      <ExerciseCard
        {...lastSetProps}
        exerciseHistory={history}
        onAmrapAccept={jest.fn()}
        onAmrapDismiss={jest.fn()}
      />
    );
    expect(screen.getByTestId('amrap-note')).toHaveTextContent(
      'Optional: do this last set for as many reps as you can with good form.'
    );
    // Expanded history: "Estimated max", not "Estimated 1RM".
    await user.click(screen.getByText(/last session/i));
    expect(container).toHaveTextContent('Estimated max');
    expect(container.textContent).not.toMatch(JARGON);

    await user.click(screen.getByRole('button', { name: 'How this suggestion works' }));
    const sheet = screen.getByRole('dialog');
    expect(sheet.textContent).not.toMatch(JARGON);
    expect(sheet.textContent).not.toMatch(/1RM/);
  });

  it('offers "Why this weight?" with a plain summary of the suggestion', async () => {
    const user = userEvent.setup();
    render(
      <ExerciseCard
        exercise={createMockExercise()}
        block={createMockBlock()}
        sets={[]}
        unit="kg"
        isActive={true}
        exerciseHistory={history}
      />
    );
    await user.click(screen.getByTestId('why-this-weight'));
    const summary = screen.getByTestId('why-this-weight-summary');
    expect(summary).toHaveTextContent(/^Based on your recent sets on this lift → \d+(\.\d+)? kg × 8–12\.$/);
  });

  it('within a session, "Why this weight?" names the last set and its logged effort', async () => {
    const user = userEvent.setup();
    render(
      <ExerciseCard
        exercise={createMockExercise()}
        block={createMockBlock()}
        sets={[createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8 })]}
        unit="kg"
        isActive={true}
      />
    );
    await user.click(screen.getByTestId('why-this-weight'));
    const summary = screen.getByTestId('why-this-weight-summary');
    expect(summary).toHaveTextContent(/^Your last set: 100 kg × 10, and you could have done 2 more reps\. /);
    expect(summary.textContent).not.toMatch(JARGON);
  });
});

describe('ExerciseCard round 11: the reason is on the strip, no tap', () => {
  afterEach(() => useUserStore.setState({ user: null }));

  it('a progression off last session shows "Last time … → step" on the strip', () => {
    render(
      <ExerciseCard
        exercise={createMockExercise()}
        block={createMockBlock()}
        sets={[]}
        unit="kg"
        isActive={true}
        previousSets={[{ weightKg: 100, reps: 10, rpe: 8 }]}
      />
    );
    expect(screen.getByTestId('suggestion-source')).toHaveTextContent(
      /^Last time 100 kg × 10 — you could have done 2 more reps, so (try 1 more rep today|one weight step up today|same weight today|a bit more weight today|a bit less weight today)/
    );
    // The link stays for the full sheet.
    expect(screen.getByTestId('why-this-weight')).toBeInTheDocument();
  });

  it('within a session the strip names the last set; beginner mode too, without jargon', () => {
    useUserStore.setState({
      user: {
        id: 'u1',
        experience: 'novice',
        preferences: { units: 'kg', beginnerMode: true },
        volumeLandmarks: {},
      } as unknown as import('@/types/schema').User,
    });
    render(
      <ExerciseCard
        exercise={createMockExercise()}
        block={createMockBlock()}
        sets={[createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 100, reps: 10, rpe: 8 })]}
        unit="kg"
        isActive={true}
      />
    );
    const line = screen.getByTestId('suggestion-source');
    expect(line).toHaveTextContent(/^Last (set|time) 100 kg × 10 — you could have done 2 more reps, so /);
    expect(line.textContent).not.toMatch(/\bRIR\b|e1RM|AMRAP/);
  });
});

describe('ExerciseCard round 18: every set says why, predict then score, form guide', () => {
  const LB = 2.20462;
  const defaultProps = { exercise: createMockExercise(), block: createMockBlock(), sets: [], unit: 'kg' as const, isActive: false };
  const prev = [0, 1, 2].map(() => ({ weightKg: 135 / LB, reps: 10, rpe: 8 }));
  const benchProps = {
    unit: 'lb' as const,
    exercise: createMockExercise({ name: 'Barbell Bench Press', minWeightIncrementKg: 5 / LB }),
    block: createMockBlock({ targetRepRange: [6, 10] as [number, number], targetWeightKg: 135 / LB }),
    previousSets: prev,
    exerciseHistory: { lastWorkoutDate: weeksAgo(1), lastWorkoutSets: prev, estimatedE1RM: 0, personalRecord: null, totalSessions: 4 },
    isActive: true,
  };

  afterEach(() => useUserStore.setState({ user: null }));

  it('set 2 after a harder-than-target set 1 names that set and the move', () => {
    render(
      <ExerciseCard
        {...defaultProps}
        {...benchProps}
        sets={[createMockSetLog({ id: 'set-1', setNumber: 1, weightKg: 140 / LB, reps: 9, rpe: 10 })]}
      />
    );
    const line = screen.getByTestId('suggestion-source').textContent ?? '';
    // Sam: "I couldn't see why 140 then 135 was suggested".
    // 140 was one step up from last time's 135; set 1 went to failure, so
    // the engine goes back to 135 — and now says so.
    expect(line).toBe('Set 1 was 140 lbs × 9 to failure (harder than target) → back to 135 lbs');
    // The headline numbers carry the same load the line names.
    expect(screen.getByTestId('suggestion-numbers')).toHaveTextContent(/^135 lbs × /);
    // The line already says how set 1 went; no separate logged-effort verdict.
    expect(screen.queryByTestId('suggestion-verdict')).not.toBeInTheDocument();
  });

  it('predicts the reps at the suggested load and stores the prediction on the logged set', async () => {
    const user = userEvent.setup();
    const onSetComplete = jest.fn().mockResolvedValue('id');
    render(<ExerciseCard {...defaultProps} {...benchProps} onSetComplete={onSetComplete} />);
    expect(screen.getByTestId('set-prediction-expect')).toHaveTextContent('Expect about 9 reps at 140 lbs');
    await user.click(screen.getByRole('button', { name: 'Log set' }));
    expect(onSetComplete).toHaveBeenCalledTimes(1);
    const prediction = onSetComplete.mock.calls[0][0].feedback.prediction;
    expect(prediction.repCount).toBe(9);
    expect(prediction.weightKg).toBeCloseTo(140 / LB, 1);
  });

  it('scores the logged set against its prediction, with a running tally', () => {
    render(
      <ExerciseCard
        {...defaultProps}
        {...benchProps}
        sets={[
          createMockSetLog({
            id: 'set-1',
            setNumber: 1,
            weightKg: 140 / LB,
            reps: 9,
            rpe: 8,
            feedback: { repsInTank: 2, form: 'clean', prediction: { repCount: 9, weightKg: 140 / LB } },
          }),
        ]}
      />
    );
    expect(screen.getByTestId('set-prediction-score')).toHaveTextContent(
      'Set 1: You did 9 ✓ · Predictions within 1 rep today: 1 of 1 set'
    );
  });

  it('previews what reaching the top of the range earns, from the engine’s own answer', () => {
    render(<ExerciseCard {...defaultProps} {...benchProps} />);
    expect(screen.getByTestId('set-next-time')).toHaveTextContent(/^Hit 140 lbs × 10 next time → 145 lbs$/);
  });

  it('a beginner’s empty-bar start says why, and the form guide is one tap away', async () => {
    useUserStore.setState({
      user: {
        id: 'u1',
        experience: 'novice',
        preferences: { units: 'lb', beginnerMode: true },
        volumeLandmarks: {},
      } as unknown as import('@/types/schema').User,
    });
    const user = userEvent.setup();
    const onHowToClick = jest.fn();
    render(
      <ExerciseCard
        {...defaultProps}
        unit="lb"
        exercise={createMockExercise({ name: 'Barbell Bench Press', equipmentClass: 'barbell' })}
        block={createMockBlock({ targetRepRange: [8, 12] as [number, number], targetWeightKg: 0 })}
        isActive={true}
        onHowToClick={onHowToClick}
        coldStartSuggestion={{ weightKg: 45 / LB, reason: 'starting point', explanation: 'Profile.' }}
      />
    );
    expect(screen.getByTestId('suggestion-source')).toHaveTextContent(
      'Empty bar — a safe start; add weight if 10 reps feel easy'
    );
    // The exercise's own cues open in place; the full guide is one more tap.
    await user.click(screen.getByTestId('exercise-how-to'));
    expect(screen.getByTestId('exercise-how-to-cues')).toHaveTextContent('Keep shoulder blades retracted');
    expect(screen.getByTestId('exercise-how-to-cues')).toHaveTextContent('Set up with eyes under the bar');
    expect(onHowToClick).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('exercise-how-to-full'));
    expect(onHowToClick).toHaveBeenCalledTimes(1);
    // The prefilled numbers show they can be typed over.
    expect(screen.getByTestId('logger-weight-edit-hint')).toBeInTheDocument();
    expect(screen.getByTestId('logger-reps-edit-hint')).toBeInTheDocument();
  });

  it('without form cues in the data, "How to do it" opens the guide instead of inventing any', async () => {
    const user = userEvent.setup();
    const onHowToClick = jest.fn();
    render(
      <ExerciseCard
        {...defaultProps}
        exercise={createMockExercise({ formCues: [], setupNote: '' })}
        isActive={true}
        previousSets={[]}
        onHowToClick={onHowToClick}
      />
    );
    await user.click(screen.getByTestId('exercise-how-to'));
    expect(onHowToClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('exercise-how-to-cues')).not.toBeInTheDocument();
  });

  // UX panel round 21 (Maya, Sam): "no explanation of where the suggested
  // weight comes from". A first-run beginner — no history at all — gets a
  // plain reason on the strip itself, not only behind "Why this weight?".
  describe('first-run beginner: a reason right under the numbers', () => {
    beforeEach(() => {
      useUserStore.setState({
        user: {
          id: 'u1',
          experience: 'novice',
          preferences: { units: 'kg', beginnerMode: true },
          volumeLandmarks: {},
        } as unknown as import('@/types/schema').User,
      });
    });

    it('names the basis of an estimated start', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          exercise={createMockExercise({ name: 'Leg Press' })}
          block={createMockBlock({ targetRepRange: [10, 15] as [number, number], targetWeightKg: 0 })}
          isActive={true}
          previousSets={[]}
          coldStartSuggestion={{ weightKg: 60, reason: 'starting point', explanation: 'Profile.' }}
        />
      );
      const strip = screen.getByTestId('suggestion-strip');
      expect(strip).toContainElement(screen.getByTestId('suggestion-source'));
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(/First time on this lift/);
    });

    it('says how to pick a weight when there is no number to explain', () => {
      render(
        <ExerciseCard
          {...defaultProps}
          exercise={createMockExercise({ name: 'Leg Press' })}
          block={createMockBlock({ targetRepRange: [10, 15] as [number, number], targetWeightKg: 0 })}
          isActive={true}
          previousSets={[]}
        />
      );
      expect(screen.getByTestId('suggestion-source')).toHaveTextContent(
        /No history yet — pick a weight you could lift ~\d+ times/
      );
    });
  });
});
