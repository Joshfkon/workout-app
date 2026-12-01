'use client';

/**
 * WorkoutVolumeStrip.tsx
 *
 * The compact "where am I on volume?" strip under the workout header. Each
 * card shows a muscle's rolling-7-day set total (history + sets logged so far
 * today) positioned in its MEV–MRV band, with a zone-colored mini bar, a
 * readiness status dot next to the name (green ready / amber part-recovered /
 * red just-trained) and a "Ready" / "~Nh" recovery ETA in the band row.
 *
 * The bar also carries the WEEK PROJECTION, kept deliberately quiet on the
 * chips themselves: today's remaining planned sets render as a hatched,
 * lighter segment on top of the week-to-date fill — no extra text per card.
 * The numbers live in ONE line under the strip ("After today's plan: …"), a
 * digest of where each of this session's muscle groups lands if the plan is
 * finished; tapping it expands a per-muscle projection list (completed,
 * +planned, projected vs band, status). Warning states: amber when a
 * PROJECTED total overshoots MRV, red when a projected deficit is locked in
 * (below the band minimum even with today's plan, and recovery says no more
 * quality sets fit this week — see services/plannedVolumeProjection).
 * Everything recomputes live as sets are logged or exercises skipped, so a
 * skip shows its volume consequence immediately.
 *
 * By default only the muscles THIS session trains render; a trailing
 * "Show all (+N)" card appends the remaining groups (session muscles stay
 * first). The whole card row is also collapsible via the header chevron.
 * Both choices persist across sessions. Tapping any muscle chip opens the
 * full "What to train" sheet for the per-muscle breakdown + recovery.
 *
 * Purely presentational — all data comes from useWorkoutMuscleVolume, which
 * shares the readiness sheet's cached history query and volume model so the
 * numbers here can never disagree with the sheet.
 */

import { useState } from 'react';
import { IconChevronDown, IconInfoCircle } from '@tabler/icons-react';
import {
  groupZoneBandLabel,
  rowBarClass,
  rowTextClass,
} from '@/app/(dashboard)/dashboard/_lib/weeklyVolume';
import {
  READINESS_AMBER_THRESHOLD,
  READINESS_READY_THRESHOLD,
} from '@/app/(dashboard)/dashboard/workout/[id]/_lib/readiness';
import type { WorkoutMuscleVolumeRow } from '@/hooks/useWorkoutMuscleVolume';
import { formatEffectiveVolume } from '@/services/effectiveVolume';
import type { DeficitSuggestion } from '@/services/volumeDeficitSuggestions';
import type { CoarseMuscle } from '@/services/volumeBands';

interface WorkoutVolumeStripProps {
  rows: WorkoutMuscleVolumeRow[];
  /** Cold-start: history still resolving, so weekly totals aren't final yet. */
  isLoading: boolean;
  /** Opens the full volume + recovery sheet ("What to train"). */
  onOpenDetail: () => void;
  /**
   * One remedy per under-min (not locked) muscle — the smallest action today
   * that clears the band minimum (services/volumeDeficitSuggestions). Renders
   * inside the expanded projection panel; locked-in deficits never get one.
   */
  suggestions?: DeficitSuggestion[];
  /** Applies an add_sets suggestion: bump the block's target sets. */
  onAddSetsToBlock?: (blockId: string, addSets: number) => void;
  /** Applies an add_exercise suggestion: open the picker filtered to the muscle. */
  onAddExerciseForMuscle?: (muscle: CoarseMuscle) => void;
}

/** Persisted collapse preference (a lasting UI choice, not per-day state). */
const COLLAPSED_STORAGE_KEY = 'workout-volume-strip-collapsed';
/** Persisted "show all muscle groups" preference. */
const SHOW_ALL_STORAGE_KEY = 'workout-volume-strip-show-all';

function readFlag(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Storage unavailable — the toggle still works for this mount.
  }
}

/** Fill fraction of the MRV scale — full bar at the band's high end. This bar
 *  has no MRV tick (unlike BarTrack), so headroom past MRV would just read as
 *  "not done" at the target; overrun past MRV is signaled by color instead. */
function barFillPct(sets: number, mrv: number): number {
  if (mrv <= 0) return 0;
  return Math.min(100, Math.max(0, (sets / mrv) * 100));
}

/** Status-dot colour for a readiness score (green / amber / red). */
function readinessDotClass(readiness: number): string {
  if (readiness >= READINESS_READY_THRESHOLD) return 'bg-status-ok';
  if (readiness >= READINESS_AMBER_THRESHOLD) return 'bg-status-warn';
  return 'bg-status-bad';
}

/** The two projection warning states (spec'd colors): red for a locked-in
 *  deficit, amber for a projected MRV overshoot. Null = no warning. */
function projectionWarning(row: WorkoutMuscleVolumeRow): 'locked' | 'over' | null {
  if (row.deficitLockedIn) return 'locked';
  if (row.projectedZone === 'over_mrv') return 'over';
  return null;
}

/** Card border tint for a projection warning. */
function chipBorderClass(row: WorkoutMuscleVolumeRow): string {
  const warning = projectionWarning(row);
  if (warning === 'locked') return 'border-status-bad/50';
  if (warning === 'over') return 'border-status-warn/50';
  return 'border-sep';
}

/** Fill for the hatched planned segment (lighter than the week-to-date fill;
 *  tinted by the projection warning). */
function plannedSegmentClass(row: WorkoutMuscleVolumeRow): string {
  const warning = projectionWarning(row);
  if (warning === 'locked') return 'bg-status-bad/50';
  if (warning === 'over') return 'bg-status-warn/60';
  return 'bg-ink-3/50';
}

/** Text colour for the "+N → M" projection microline. */
function projectionTextClass(row: WorkoutMuscleVolumeRow): string {
  const warning = projectionWarning(row);
  if (warning === 'locked') return 'text-status-bad';
  if (warning === 'over') return 'text-status-warn';
  return 'text-ink-2';
}

/** Diagonal hatch so the planned segment reads "not done yet" at a glance. */
const PLANNED_HATCH_STYLE = {
  backgroundImage:
    'repeating-linear-gradient(135deg, rgba(255,255,255,0.28) 0 2px, transparent 2px 4px)',
} as const;

/** Human label for where the projected total lands in the band. */
function projectionLabel(row: WorkoutMuscleVolumeRow): string {
  if (row.deficitLockedIn) return 'Locked in';
  if (row.projectedZone === 'over_mrv') return 'Over max';
  if (row.projectedZone === 'below_mev') return 'Under min';
  return 'In range';
}

/** "~{N}h" hours label for the not-ready microcopy (never "~0h"). */
function readyInLabel(readyInHours: number): string {
  return `~${Math.max(1, Math.ceil(readyInHours))}h`;
}

export function WorkoutVolumeStrip({
  rows,
  isLoading,
  onOpenDetail,
  suggestions = [],
  onAddSetsToBlock,
  onAddExerciseForMuscle,
}: WorkoutVolumeStripProps) {
  const [collapsed, setCollapsed] = useState(() => readFlag(COLLAPSED_STORAGE_KEY));
  const [showAll, setShowAll] = useState(() => readFlag(SHOW_ALL_STORAGE_KEY));
  // Whether the projection digest is expanded into the per-muscle list
  // (per-mount UI state, not persisted).
  const [projectionOpen, setProjectionOpen] = useState(false);
  // Unit legend ("eff", "unrated", the band) — on demand via the (i).
  const [legendOpen, setLegendOpen] = useState(false);

  if (rows.length === 0) return null;

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      writeFlag(COLLAPSED_STORAGE_KEY, !prev);
      return !prev;
    });
  };
  const toggleShowAll = () => {
    setShowAll((prev) => {
      writeFlag(SHOW_ALL_STORAGE_KEY, !prev);
      return !prev;
    });
  };

  // Session muscles first (their frozen order preserved), the rest behind the
  // expander — appended in the same frozen order so expanding never reshuffles
  // the cards already on screen. A session with no tagged muscles (edge case)
  // just shows everything.
  const sessionRows = rows.filter((r) => r.trainedThisSession);
  const restRows = rows.filter((r) => !r.trainedThisSession);
  const showEverything = showAll || sessionRows.length === 0;
  const visibleRows = showEverything ? [...sessionRows, ...restRows] : sessionRows;
  const expanderVisible = sessionRows.length > 0 && restRows.length > 0;

  // The projection digest covers exactly the muscle groups in TODAY'S planned
  // workout (session-trained rows, in the strip's frozen order).
  const projectionRows = sessionRows;
  const lockedCount = projectionRows.filter((r) => r.deficitLockedIn).length;
  const underCount = projectionRows.filter(
    (r) => r.projectedZone === 'below_mev' && !r.deficitLockedIn
  ).length;
  const overCount = projectionRows.filter((r) => r.projectedZone === 'over_mrv').length;
  const inRangeCount = projectionRows.length - lockedCount - underCount - overCount;

  return (
    <div className="-mt-1" data-testid="workout-volume-strip">
      <div className="flex items-center justify-between px-0.5 mb-1.5">
        <button
          onClick={toggleCollapsed}
          className="flex items-center gap-1 text-caption text-ink-3 hover:text-ink-2"
          data-testid="workout-volume-strip-toggle"
          aria-expanded={!collapsed}
          aria-controls="workout-volume-strip-cards"
        >
          Sets this week vs your target range
          <IconChevronDown
            size={14}
            className={`transition-transform ${collapsed ? '-rotate-90' : ''}`}
            aria-hidden
          />
        </button>
        <span className="flex items-center gap-1">
          {!collapsed && (
            // The legend is reference material, not something a lifter needs
            // on every set — it opens on demand instead of taking three lines
            // above the first exercise.
            <button
              onClick={() => setLegendOpen((prev) => !prev)}
              className="min-h-[32px] min-w-[32px] -my-2 flex items-center justify-center text-ink-3 hover:text-ink-2"
              data-testid="workout-volume-strip-legend-toggle"
              aria-expanded={legendOpen}
              aria-controls="workout-volume-strip-legend"
              aria-label="What these numbers mean"
            >
              <IconInfoCircle size={14} aria-hidden />
            </button>
          )}
          <button
            onClick={onOpenDetail}
            className="text-caption font-medium text-action"
            data-testid="workout-volume-strip-details"
          >
            Details
          </button>
        </span>
      </div>

      {!collapsed && (
        <>
        {/* The cards are terse to fit; the (i) spells the units out. */}
        {legendOpen && (
          <p
            id="workout-volume-strip-legend"
            className="px-0.5 mb-1.5 text-caption text-ink-3"
            data-testid="workout-volume-strip-legend"
          >
            counted = sets that count toward growth, weighted by how hard they were · unrated = sets
            logged without an effort rating (imports, for example), shown but not counted ·
            low–high = useful weekly sets, from the minimum that grows muscle (MEV) to the most you
            recover from (MRV)
          </p>
        )}
        <div
          id="workout-volume-strip-cards"
          className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 snap-x"
        >
          {visibleRows.map((row) => (
            <button
              key={row.key}
              onClick={onOpenDetail}
              className={`flex-shrink-0 snap-start w-[104px] text-left rounded-lg border ${chipBorderClass(row)} bg-card/60 px-2.5 py-2 hover:border-sep transition-colors`}
              data-testid={`workout-volume-chip-${row.muscle}`}
              aria-label={`${row.displayName}: ${formatEffectiveVolume(row.effectiveSets)} effective of ${row.sets} weekly sets${
                row.unratedSets > 0 ? `, ${formatEffectiveVolume(row.unratedSets)} unrated` : ''
              }${
                row.plannedSets > 0
                  ? `, ${row.plannedSets} planned today, projected ${row.projectedSets}`
                  : ''
              }, ${groupZoneBandLabel(row.band)}, ${
                row.readyInHours <= 0 ? 'ready' : `ready in ${readyInLabel(row.readyInHours)}`
              }${row.deficitLockedIn ? ', deficit locked in' : ''}`}
            >
              {/* Name gets the full card width — the set count lives on its own
                  line below so wide values ("16.6 eff") can never crush the
                  name down to its first letter. */}
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`h-[9px] w-[9px] flex-shrink-0 rounded-full ${
                    isLoading ? 'bg-sep' : readinessDotClass(row.readiness)
                  }`}
                  data-testid={`workout-volume-readiness-dot-${row.muscle}`}
                  aria-hidden
                />
                <span className="text-caption font-medium text-ink truncate">{row.displayName}</span>
              </div>
              <div className="mt-0.5">
                {isLoading ? (
                  <span className="inline-block h-4 w-8 rounded bg-sep animate-pulse" aria-hidden />
                ) : (
                  row.unratedSets > 0 ? (
                    // Some sets carry no effort rating (imports, or logged
                    // without the chips). They are excluded from "counted"
                    // (services/effectiveVolume), so leading with that number
                    // read "0 counted" for a user whose whole history came from
                    // Hevy. Lead with the sets actually done instead, and say
                    // how many are unrated — both halves stay visible.
                    <>
                      <span
                        className={`text-subhead font-semibold tabular-nums ${rowTextClass(row)}`}
                        data-testid={`workout-volume-sets-${row.muscle}`}
                      >
                        {row.sets}
                        <span className="text-caption font-normal text-ink-3"> sets</span>
                      </span>
                      <span className="block text-caption tabular-nums text-ink-3">
                        {row.unratedSets >= row.sets
                          ? 'no effort ratings'
                          : `${formatEffectiveVolume(row.effectiveSets)} counted · ${formatEffectiveVolume(row.unratedSets)} unrated`}
                      </span>
                    </>
                  ) : (
                  <>
                    <span
                      className={`text-subhead font-semibold tabular-nums ${rowTextClass(row)}`}
                      data-testid={`workout-volume-sets-${row.muscle}`}
                    >
                      {/* Effective (RIR-weighted) primary; the raw count rides
                          below with its unit — never "16.6/17", which reads as
                          current/target. */}
                      {formatEffectiveVolume(row.effectiveSets)}
                      <span className="text-caption font-normal text-ink-3"> counted</span>
                    </span>
                    <span className="block text-caption tabular-nums text-ink-3">
                      of {row.sets} sets
                    </span>
                  </>
                  )
                )}
              </div>
              <div className="mt-1.5 relative h-1.5 rounded-full bg-fill overflow-visible">
                {!isLoading && (
                  <>
                    {/* Optimal zone markers (MEV and MRV) - vertical ticks showing the target band */}
                    <div
                      className="absolute -top-px -bottom-px w-px bg-ink-3"
                      style={{ left: `${(row.band.mev / row.band.mrv) * 100}%` }}
                      data-testid={`workout-volume-mev-marker-${row.muscle}`}
                      aria-label={`MEV marker at ${row.band.mev} sets`}
                      title={`Minimum that grows muscle (MEV): ${row.band.mev} sets`}
                    />
                    <div
                      className="absolute -top-px -bottom-px w-px bg-ink-3"
                      style={{ left: '100%' }}
                      data-testid={`workout-volume-mrv-marker-${row.muscle}`}
                      aria-label={`MRV marker at ${row.band.mrv} sets`}
                      title={`Most you can recover from (MRV): ${row.band.mrv} sets`}
                    />
                    {/* Progress fills */}
                    <div className="h-full rounded-full overflow-hidden flex">
                      <div
                        className={`h-full ${rowBarClass(row)}`}
                        style={{ width: `${barFillPct(row.sets, row.band.mrv)}%` }}
                        data-testid={`workout-volume-bar-${row.muscle}`}
                      />
                      {row.plannedSets > 0 && (
                        <div
                          className={`h-full ${plannedSegmentClass(row)}`}
                          style={{
                            // Today's still-planned contribution: the slice of the
                            // MRV scale between week-to-date and projected.
                            width: `${
                              barFillPct(row.projectedSets, row.band.mrv) -
                              barFillPct(row.sets, row.band.mrv)
                            }%`,
                            ...PLANNED_HATCH_STYLE,
                          }}
                          data-testid={`workout-volume-planned-bar-${row.muscle}`}
                          aria-hidden
                        />
                      )}
                    </div>
                  </>
                )}
              </div>
              <p className="mt-1 flex items-baseline justify-between gap-1 text-caption tabular-nums">
                <span className="text-ink-3">
                  {row.band.mev}–{row.band.mrv}
                </span>
                {!isLoading &&
                  (row.readyInHours <= 0 ? (
                    <span
                      className="font-semibold text-status-ok"
                      data-testid={`workout-volume-readiness-${row.muscle}`}
                    >
                      Ready
                    </span>
                  ) : (
                    <span
                      className="text-ink-3"
                      data-testid={`workout-volume-readiness-${row.muscle}`}
                    >
                      {readyInLabel(row.readyInHours)}
                    </span>
                  ))}
              </p>
            </button>
          ))}
          {expanderVisible && (
            <button
              onClick={toggleShowAll}
              className="flex-shrink-0 snap-start w-[104px] rounded-lg border border-dashed border-sep px-2.5 py-2 text-caption font-medium text-ink-2 hover:border-sep hover:text-ink-2 transition-colors"
              data-testid="workout-volume-strip-show-all"
              aria-expanded={showAll}
            >
              {showAll ? 'Show less' : `Show all (+${restRows.length})`}
            </button>
          )}
        </div>

        {/* ONE quiet line for the projection numbers: where each of today's
            muscle groups lands if the plan is finished. Expands into the
            per-muscle list; the chips above stay text-free about it. */}
        {!isLoading && projectionRows.length > 0 && (
          <div className="mt-1">
            <button
              onClick={() => setProjectionOpen((prev) => !prev)}
              className="flex w-full items-center gap-1 px-0.5 text-caption text-ink-3 hover:text-ink-2"
              data-testid="workout-volume-projection-summary"
              aria-expanded={projectionOpen}
              aria-controls="workout-volume-projection-list"
            >
              <span className="text-ink-3">After today’s plan:</span>
              <span className="flex items-baseline gap-1 tabular-nums">
                {inRangeCount > 0 && (
                  <span className="text-ink-2">{inRangeCount} on target</span>
                )}
                {underCount > 0 && (
                  <span className="text-ink-2">
                    {inRangeCount > 0 && '· '}
                    {underCount} below target
                  </span>
                )}
                {overCount > 0 && (
                  <span className="text-status-warn">
                    {(inRangeCount > 0 || underCount > 0) && '· '}
                    {overCount} over max
                  </span>
                )}
                {lockedCount > 0 && (
                  <span className="text-status-bad">
                    {(inRangeCount > 0 || underCount > 0 || overCount > 0) && '· '}
                    {lockedCount} short this week
                  </span>
                )}
              </span>
              <IconChevronDown
                size={12}
                className={`ml-auto flex-shrink-0 transition-transform ${projectionOpen ? '' : '-rotate-90'}`}
                aria-hidden
              />
            </button>

            {projectionOpen && (
              <div
                id="workout-volume-projection-list"
                className="mt-1 rounded-lg border border-sep bg-card/60 px-3 py-2"
                data-testid="workout-volume-projection-list"
              >
                {projectionRows.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-baseline gap-x-3 py-0.5 text-caption tabular-nums"
                    data-testid={`workout-volume-projection-row-${row.muscle}`}
                  >
                    <span className="truncate text-ink-2">{row.displayName}</span>
                    <span className="text-right text-ink">
                      {row.plannedSets > 0
                        ? `${row.sets} +${row.plannedSets} → ${row.projectedSets}`
                        : `${row.sets}`}
                    </span>
                    <span className="text-right text-ink-3">
                      {row.band.mev}–{row.band.mrv}
                    </span>
                    <span className={`text-right font-medium ${projectionTextClass(row)}`}>
                      {projectionLabel(row)}
                    </span>
                  </div>
                ))}
                {/* One remedy per under-min muscle, right under the numbers it
                    fixes. Locked-in deficits deliberately get none — the red
                    note below owns those. */}
                {suggestions.map((s) => {
                  const action = s.action;
                  return (
                    <div
                      key={s.muscle}
                      className="mt-1 flex items-center gap-2 border-t border-sep pt-1.5 text-caption"
                      data-testid={`volume-deficit-suggestion-${s.muscle}`}
                    >
                      <span className="min-w-0 flex-1 text-ink-2">
                        {action.kind === 'add_sets' ? (
                          <>
                            {s.displayName}: +{action.addSets} set
                            {action.addSets === 1 ? '' : 's'} of {action.exerciseName} clears
                            the minimum
                          </>
                        ) : (
                          <>
                            {s.displayName}: needs {s.setsNeeded} more direct set
                            {s.setsNeeded === 1 ? '' : 's'} — add an exercise for it
                          </>
                        )}
                      </span>
                      {action.kind === 'add_sets'
                        ? onAddSetsToBlock && (
                            <button
                              onClick={() => onAddSetsToBlock(action.blockId, action.addSets)}
                              className="flex-shrink-0 rounded-md border border-action/40 px-2 py-0.5 font-medium text-action hover:bg-action/10"
                              data-testid={`volume-deficit-add-sets-${s.muscle}`}
                            >
                              +{action.addSets} set{action.addSets === 1 ? '' : 's'}
                            </button>
                          )
                        : onAddExerciseForMuscle && (
                            <button
                              onClick={() => onAddExerciseForMuscle(s.muscle)}
                              className="flex-shrink-0 rounded-md border border-action/40 px-2 py-0.5 font-medium text-action hover:bg-action/10"
                              data-testid={`volume-deficit-add-exercise-${s.muscle}`}
                            >
                              Add exercise
                            </button>
                          )}
                    </div>
                  );
                })}
                {lockedCount > 0 && (
                  <p className="mt-1 text-caption text-status-bad">
                    Locked in: recovery won’t allow more quality sets before this
                    week’s window closes.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
        </>
      )}
    </div>
  );
}

export default WorkoutVolumeStrip;
