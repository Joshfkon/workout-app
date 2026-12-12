import { shiftDay, signed, reviewTraining, type ReviewData } from '@/services/trainingReview';
import { trialWeek, type Trial } from '@/lib/training/trial';
import { adherence } from '@/lib/training/adherence';
import type { useExperiment } from '@/hooks/useExperiment';
import { Button } from '@/components/ui';

export function ExperimentCard({
  data,
  today,
  journal,
  notify,
}: {
  data: ReviewData;
  today: string;
  journal: ReturnType<typeof useExperiment>;
  notify: (m: string) => void;
}) {
  const { trial, history, ready, local, error, refresh, save } = journal;
  if (error)
    return (
      <button className="text-action min-h-[44px]" onClick={() => void refresh()}>
        Could not load experiments. Retry
      </button>
    );
  if (!trial && !history.length) return null;
  const end = trial ? shiftDay(trial.start, 27) : today;
  const week = trial ? trialWeek(trial, today) : -1;
  const finished = !!trial && end < today;
  const outcome =
    trial && finished ? reviewTraining(data, end).muscles.find((m) => m.group === trial.group) : null;
  const counts = trial ? adherence(trial, data.sessions) : null;
  const summary = counts
    ? counts.completed +
      ' of ' +
      counts.accepted +
      ' accepted targets completed as planned. ' +
      counts.changed +
      ' changed. ' +
      counts.unknown +
      ' pending or unverified.'
    : '';
  const observation = outcome
    ? 'Average ' +
      outcome.weekly +
      ' sets/week · ' +
      (outcome.delta == null ? 'No matching reps' : signed(outcome.delta) + ' reps at matched effort') +
      ' · ' +
      outcome.stressed +
      ' recovery flags.'
    : '';
  async function closeTrial(value: Trial, again: boolean) {
    notify('');
    try {
      const continuation = again ? { ...value, start: today, applied: {}, targets: {} } : null;
      await save(continuation, {
        trial: value,
        start: value.start,
        end: finished ? end : today,
        group: value.group,
        decision: again ? 'Repeat' : finished ? 'Reviewed' : 'Stopped',
        summary: summary + ' ' + observation,
      });
    } catch {
      notify('Could not save. Check for a change on another device and retry.');
    }
  }
  return (
    <>
      {trial && (
        <section className="rounded-card ring-1 ring-action p-4 space-y-2">
          <h2 className="text-headline font-semibold capitalize">
            {trial.group} trial ·{' '}
            {week >= 0 ? 'Week ' + (week + 1) + '/4' : finished ? 'Review' : 'Upcoming'}
          </h2>
          <p>
            {trial.start} – {end} · {signed(trial.change)} set/week from {trial.weekly}
          </p>
          {trial.reason && <p className="text-caption text-ink-2">Starting rationale · {trial.reason}</p>}
          <p className="text-subhead">{summary}</p>
          <p className="text-subhead">
            {finished
              ? observation || 'No completed training for this muscle in the trial window.'
              : 'Confirm one target per week in a matching workout. You can skip any change.'}
          </p>
          {finished && (
            <p className="text-caption text-ink-2">
              {!counts || counts.completed < 3 || outcome?.delta == null
                ? 'Too little comparable follow-through to judge the change.'
                : 'This is an observation. Other factors may explain the result.'}
            </p>
          )}
          <p className="text-caption text-ink-2">
            {local ? 'Saved on this device only. ' : ''}Ending stops future offers and leaves completed work
            and accepted targets intact.
          </p>
          <div className="flex gap-3 flex-wrap items-center">
            <Button disabled={!ready} size="sm" onClick={() => void closeTrial(trial, false)}>
              {finished ? 'Finish review' : 'Stop trial'}
            </Button>
            {finished && outcome && !outcome.caution && outcome.change === trial.change && (
              <button
                disabled={!ready}
                className="text-action min-h-[44px]"
                onClick={() => void closeTrial(trial, true)}
              >
                Repeat for four weeks
              </button>
            )}
          </div>
        </section>
      )}
      {history.length > 0 && (
        <details className="text-subhead rounded-card bg-card p-4">
          <summary className="cursor-pointer font-semibold">Past experiments · {history.length}</summary>
          {history.map((h, i) => (
            <div key={i} className="pt-3">
              <strong className="capitalize">
                {h.group} · {h.decision}
              </strong>
              <p>
                {h.start} – {h.end} · {signed(h.trial.change)} set/week
              </p>
              <p className="text-ink-2">{h.summary}</p>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
