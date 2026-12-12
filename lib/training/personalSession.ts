import { shiftDay } from '@/services/trainingReview';

export function deferBlock<T extends { id: string; supersetGroupId?: string | null }>(
  blocks: T[],
  index: number,
) {
  const current = blocks[index];
  if (!current || current.supersetGroupId || index === blocks.length - 1) return null;
  return [...blocks.slice(0, index), ...blocks.slice(index + 1), current];
}
export function setupKey(user: string, gym: string | null, exercise: string) {
  return 'hypertrack.setup.v1.' + JSON.stringify([user, gym, exercise]);
}
type PastWorkout = {
  duration_seconds: number | null;
  exercise_blocks: { set_logs: { is_warmup: boolean; set_type: string | null }[] }[];
};
export function typicalPace(history: PastWorkout[]) {
  const seconds = history
    .flatMap((row) => {
      const n = row.exercise_blocks.reduce(
        (sum, b) => sum + b.set_logs.filter((s) => !s.is_warmup && s.set_type !== 'warmup').length,
        0,
      );
      const per = (row.duration_seconds ?? 0) / n;
      return n >= 3 && per >= 30 && per <= 480 ? [per] : [];
    })
    .sort((a, b) => a - b);
  const i = Math.floor(seconds.length / 2);
  return seconds.length < 3 ? null : Math.round((seconds[i] + seconds[seconds.length - 1 - i]) / 2);
}
export function remainingMinutes(plannedSeconds: number, sets: number, pace: number | null) {
  if (!sets) return 0;
  const estimate = pace ? 0.5 * plannedSeconds + 0.5 * sets * pace : plannedSeconds;
  return Math.max(1, Math.round(estimate / 60));
}
/** Mon–Sun calendar week. Only fill dates the lifter actually has available. */
export function weekPlan(today: string, days: number, completed: string[], blocked: string[]) {
  const start = shiftDay(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const done = completed.filter((d) => d >= start && d <= today);
  const goal = Math.max(0, days - done.length);
  const available = Array.from({ length: 7 }, (_, i) => shiftDay(start, i)).filter(
    (d) => d >= today && !done.includes(d) && !blocked.includes(d),
  );
  const count = Math.min(goal, available.length);
  const dates = Array.from(
    { length: count },
    (_, i) => available[count === 1 ? 0 : Math.round((i * (available.length - 1)) / (count - 1))],
  );
  return { start, goal, dates, remaining: goal - count };
}
