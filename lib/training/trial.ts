import { shiftDay } from '@/services/trainingReview';

export type Trial = {
  group: string;
  change: number;
  start: string;
  weekly: number;
  applied: Record<string, string>;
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
