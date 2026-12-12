import { shiftDay } from '@/services/trainingReview';

export type Trial = {
  group: string;
  change: number;
  start: string;
  weekly: number;
  applied: Record<string, string>;
  targets?: Record<string, { block: string; before: number; sets: number }>;
  reason?: string;
};
const key = (user: string) => 'hypertrack.trial.v1.' + user;
export function readTrial(user: string): Trial | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(user)) ?? 'null');
    if (
      typeof value?.group === 'string' &&
      [-1, 1].includes(value.change) &&
      value.applied &&
      Number.isFinite(value.weekly) &&
      /^\d{4}-\d{2}-\d{2}$/.test(value.start)
    )
      return value;
  } catch {
    /* storage unavailable */
  }
  return null;
}
export function saveTrial(user: string, trial: Trial | null) {
  if (trial) localStorage.setItem(key(user), JSON.stringify(trial));
  else localStorage.removeItem(key(user));
}
export function trialWeek(trial: Trial, day: string) {
  for (let week = 0; week < 4; week++)
    if (day >= shiftDay(trial.start, week * 7) && day < shiftDay(trial.start, week * 7 + 7)) return week;
  return -1;
}

/** The review, home card and optional AI draft should describe the same next action. */
export function trialStatus(trial: Trial, day: string) {
  const week = trialWeek(trial, day);
  if (week < 0)
    return trial.start > day
      ? 'Your trial starts on ' + trial.start + '.'
      : 'Four weeks complete. Review your results before changing volume again.';
  const target = trial.change > 0 ? 'one extra set' : 'one fewer set';
  return (
    'Week ' +
    (week + 1) +
    ' of 4 · ' +
    trial.group +
    ' · ' +
    (trial.applied[week]
      ? 'Target accepted. Check completed sets in your review.'
      : 'Try ' + target + ' in one matching workout this week, or skip the change.')
  );
}
