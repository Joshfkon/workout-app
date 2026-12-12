'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { IconCamera, IconPhoto, IconChevronRight } from '@tabler/icons-react';
import { Button } from '@/components/ui';
import { HealthSources } from '@/components/learn/HealthSources';
import { MonthlyReport } from '@/components/insights/MonthlyReport';
import { useTrainingReview } from '@/hooks/useTrainingReview';
import { useUserPreferences } from '@/hooks/useUserPreferences';
import { useAuthUser } from '@/hooks/useAuthUser';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { getLocalDateString } from '@/lib/utils';
import {
  responseHistory,
  reviewTraining,
  shiftDay,
  signed,
  type ReviewData,
} from '@/services/trainingReview';
import { readTrial, saveTrial, trialWeek, type Trial } from '@/lib/training/trial';

export default function Insights() {
  useDocumentTitle('Training review');
  const { user, isLoading } = useAuthUser();
  const q = useTrainingReview(user?.id);
  if (q.isError || (!isLoading && !user))
    return (
      <div className="p-6">
        Could not load your history.{' '}
        <button onClick={() => void q.refetch()} className="text-action">
          Retry
        </button>
      </div>
    );
  if (!q.data)
    return (
      <p role="status" className="p-6">
        Reading your training log…
      </p>
    );
  return <Report key={q.data.user} data={q.data} />;
}
const tabs = ['Coach', 'My lifts', 'Monthly'];
type Muscle = ReturnType<typeof reviewTraining>['muscles'][number];

function History({ rows }: { rows?: ReturnType<typeof responseHistory>[number] }) {
  if (!rows?.past.length) return null;
  return (
    <details className="text-subhead">
      <summary className="text-action cursor-pointer py-2">Previous training blocks</summary>
      {rows.best && (
        <p className="mb-2">
          Your matched lifts improved in {rows.best[1]} four-week periods at {rows.best[0]} to under{' '}
          {rows.best[0] + 2} weekly sets without high strain reports. This pattern may have other causes.
        </p>
      )}
      {rows.past.map((m) => (
        <div key={m.end} className="grid grid-cols-3 py-1 border-t border-sep text-caption">
          <span>To {m.end}</span>
          <span>{m.weekly} sets/wk</span>
          <span>{m.delta != null ? signed(m.delta) + ' reps' : 'Unmatched'}</span>
        </div>
      ))}
    </details>
  );
}
function Report({ data }: { data: ReviewData }) {
  const { preferences } = useUserPreferences();
  const unit = preferences.units;
  const [tab, setTab] = useState(0);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [preview, setPreview] = useState<Muscle | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const today = getLocalDateString();
  const r = useMemo(() => reviewTraining(data, today), [data, today]);
  useEffect(() => {
    setTrial(readTrial(data.user));
  }, [data.user]);
  const update = (value: Trial | null) => {
    try {
      saveTrial(data.user, value);
      setTrial(value);
      setPreview(null);
      setError('');
    } catch {
      setError('Device storage is unavailable. Your plan has not changed.');
    }
  };
  const week = trial ? trialWeek(trial, today) : -1;
  const end = trial ? shiftDay(trial.start, 27) : today;
  const outcome =
    trial && week < 0 ? reviewTraining(data, end).muscles.find((m) => m.group === trial.group) : null;
  const history = useMemo(() => responseHistory(data, today), [data, today]);
  const lead = r.muscles.find((m) => m.caution || m.paired);
  const sleep =
    r.current.hours != null && r.before.hours != null && r.current.nights >= 7 && r.before.nights >= 7
      ? Math.round((r.current.hours - r.before.hours) * 60)
      : null;
  return (
    <main className="max-w-2xl mx-auto space-y-5 pb-12">
      <header>
        <p className="text-caption font-semibold uppercase tracking-widest text-action">HyperTrack</p>
        <h1 className="text-large-title font-bold tracking-tight">Training review</h1>
      </header>
      <nav className="grid grid-cols-3 p-1 rounded-xl bg-fill gap-1">
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
            className={
              'min-h-[44px] rounded-lg text-subhead font-semibold ' +
              (i === tab ? 'bg-card shadow-sm text-ink' : 'text-ink-2')
            }
          >
            {t}
          </button>
        ))}
      </nav>
      {data.missing.length > 0 && (
        <p role="status" className="text-caption text-status-warn">
          Unavailable · {data.missing.join(', ')}
        </p>
      )}
      {tab === 0 && (
        <>
          <section className="p-5 rounded-card bg-gradient-to-br from-slate-950 to-teal-900 text-white space-y-3">
            <p className="text-caption font-semibold uppercase tracking-widest text-teal-200">
              Last 28 days · {r.start} – {r.end}
            </p>
            <h2 className="text-title font-bold">
              {lead
                ? lead.group[0].toUpperCase() + lead.group.slice(1) + ' · ' + lead.weekly + ' sets/week'
                : 'Build your baseline'}
            </h2>
            <p>
              {lead?.advice ??
                'Repeat a lift at the same gym and log how many reps you had left. Comparisons need two matched sessions in each four-week window.'}
            </p>
            {lead && (
              <p className="text-subhead text-teal-100">
                Previously {lead.previous} sets/week
                {lead.delta === 0
                  ? ' · Reps steady at matched effort'
                  : lead.delta != null
                    ? ' · ' + signed(lead.delta) + ' reps at matched effort'
                    : ''}
              </p>
            )}
            {sleep != null && (
              <p className="text-subhead">
                Sleep changed by {signed(sleep)} min/night across {r.before.nights} and {r.current.nights}{' '}
                logged nights.
              </p>
            )}
            {r.current.foodDays > 0 && (
              <p className="text-caption">
                Logged daily average · {Math.round(r.current.calories!)} kcal ·{' '}
                {Math.round(r.current.protein!)} g protein over {r.current.foodDays} days
              </p>
            )}
            {lead && (
              <Link
                className="inline-flex items-center gap-2 text-teal-100 text-subhead font-semibold min-h-[44px]"
                href="/dashboard/ai-coach?review=1"
                onClick={() => {
                  try {
                    sessionStorage.setItem(
                      'review-draft.' + data.user,
                      JSON.stringify({
                        at: Date.now(),
                        text:
                          'Help me interpret my last four weeks for ' +
                          lead.group +
                          '. Weekly sets changed from ' +
                          lead.previous +
                          ' to ' +
                          lead.weekly +
                          '. ' +
                          (lead.delta == null
                            ? 'No matched lifts.'
                            : signed(lead.delta) + ' reps on ' + lead.paired + ' matched lifts.') +
                          ' I logged ' +
                          lead.stressed +
                          ' recovery flags from ' +
                          lead.feedbackCount +
                          ' reports.' +
                          (lead.caution ? ' I also logged discomfort.' : '') +
                          (sleep != null
                            ? ' Sleep changed by ' + signed(sleep) + ' minutes per night.'
                            : '') +
                          ' What should I check before adjusting my next week?',
                      }),
                    );
                  } catch {
                    /* Private browsing may disable session storage. */
                  }
                }}
              >
                Discuss with AI coach →
              </Link>
            )}
            {r.current.measures.length > 0 && (
              <p className="text-caption">
                Recent measurements ·{' '}
                {r.current.measures
                  .map(
                    (m) =>
                      m.label + ' ' + m.cm + ' cm' + (m.delta != null ? ' (' + signed(m.delta) + ')' : ''),
                  )
                  .join(' · ')}
              </p>
            )}
          </section>
          {trial && (
            <section className="rounded-card ring-1 ring-action p-4 space-y-2">
              <h2 className="text-headline font-semibold capitalize">
                {trial.group} trial · {week >= 0 ? 'Week ' + (week + 1) + '/4' : 'Review'}
              </h2>
              <p>
                {trial.start} – {end} · {signed(trial.change)} set/week from {trial.weekly} ·{' '}
                {Object.keys(trial.applied).length} weekly changes accepted
              </p>
              <p className="text-subhead text-ink-2">
                {week >= 0
                  ? 'Open a matching workout to confirm the change. This trial stays on this device.'
                  : outcome
                    ? 'Actual average ' +
                      outcome.weekly +
                      ' sets/week. ' +
                      (outcome.delta != null
                        ? signed(outcome.delta) + ' reps on comparable lifts. '
                        : 'Insufficient matched sets. ') +
                      outcome.stressed +
                      ' recovery flags. ' +
                      outcome.advice
                    : 'No comparable records for this trial.'}
              </p>
              <button className="text-action min-h-[44px]" onClick={() => update(null)}>
                {week >= 0 ? 'Stop trial' : 'Clear trial'}
              </button>
            </section>
          )}
          <h2 className="text-title font-semibold">Muscle response</h2>
          <p className="text-subhead text-ink-2">
            Weekly sets include fractional credit for indirect work. Compare your last four weeks with the
            four before. Performance is a proxy and cannot establish muscle gain.
          </p>
          {!r.muscles.length && (
            <Link className="block text-action" href="/dashboard/train">
              Log a workout to get started →
            </Link>
          )}
          {r.muscles.map((m) => (
            <section key={m.group} className="rounded-card bg-card p-4 space-y-2">
              <div className="flex justify-between gap-2 items-center">
                <h3 className="capitalize text-headline font-semibold">{m.group}</h3>
                <span className="text-caption text-ink-2">{m.confidence} confidence</span>
              </div>
              <div className="flex gap-3 text-subhead font-medium">
                <span>
                  {m.previous} → {m.weekly} sets/week
                </span>
                <span className="text-action">
                  {m.delta === 0 ? 'Reps steady' : m.delta != null ? signed(m.delta) + ' reps' : 'No match'}
                </span>
              </div>
              <div className="space-y-1">
                {[m.previous, m.weekly].map((v, i) => (
                  <div
                    key={i}
                    className={'h-1.5 rounded-full ' + (i ? 'bg-action' : 'bg-ink-3')}
                    style={{ width: (100 * v) / Math.max(m.previous, m.weekly, 1) + '%' }}
                  />
                ))}
              </div>
              <p className="text-subhead">{m.advice}</p>
              <p className="text-caption text-ink-2">
                {m.paired} matched {m.paired === 1 ? 'lift' : 'lifts'} · {m.feedbackCount} recovery reports
                · {m.stressed} high soreness or workload
              </p>
              <History rows={history.find((h) => h.group === m.group)} />
              <div className="flex gap-4 flex-wrap">
                <button
                  className="min-h-[44px] text-action"
                  onClick={() => {
                    setFilter(m.group);
                    setTab(1);
                    window.scrollTo(0, 0);
                  }}
                >
                  View lifts
                </button>
                {!!m.change && !trial && (
                  <button
                    className="min-h-[44px] font-semibold text-action"
                    onClick={() => setPreview(preview === m ? null : m)}
                  >
                    Preview adjustment
                  </button>
                )}
              </div>
              {preview === m && (
                <div className="rounded-xl bg-fill p-3 space-y-3">
                  <p>
                    Try {Math.round((m.weekly + m.change) * 10) / 10} sets/week for four weeks. Confirm one
                    change per week during training. Keep other variables steady. Saving this trial replaces
                    no planned workouts.
                  </p>
                  <Button
                    onClick={() =>
                      update({
                        start: today,
                        weekly: m.weekly,
                        change: m.change,
                        group: m.group,
                        applied: {},
                      })
                    }
                  >
                    Start trial
                  </Button>
                  <button className="ml-4 text-action" onClick={() => setPreview(null)}>
                    Keep plan
                  </button>
                </div>
              )}
            </section>
          ))}
          {error && <p role="alert">{error}</p>}
        </>
      )}
      {tab === 1 && (
        <>
          <h2 className="text-title font-semibold">Personal rankings</h2>
          <select
            className="w-full rounded-lg p-3 bg-fill"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Filter muscle"
          >
            <option value="">All muscles</option>
            {r.muscles.map((m) => (
              <option value={m.group} key={m.group}>
                {m.group}
              </option>
            ))}
          </select>
          <p className="text-subhead text-ink-2">
            We compare your best reps per session at the same weight, gym and rated effort. A means
            improving, B steady and C declining. Reported discomfort and repeated muscle recovery flags each
            lower the grade. A dash means there is too little evidence.
          </p>
          {!r.ranks.some((l) => !filter || l.group === filter) && (
            <p>No loaded rep sets here. Timed sets, bodyweight and deloads are excluded.</p>
          )}
          {r.ranks
            .filter((l) => !filter || l.group === filter)
            .map((l) => (
              <div key={l.key} className="flex gap-3 p-4 rounded-card bg-card">
                <span className="bg-fill w-11 h-11 flex-none grid place-items-center rounded-xl text-title font-semibold text-action">
                  {l.grade}
                </span>
                <div>
                  <h3 className="font-semibold">{l.name}</h3>
                  <p className="text-caption text-ink-2">
                    {l.gym} · {l.group}
                  </p>
                  <p className="text-subhead my-1">
                    {l.matched
                      ? signed(l.matched.delta) +
                        ' reps at ' +
                        Number((l.matched.kg * (unit === 'lb' ? 2.20462 : 1)).toFixed(1)) +
                        ' ' +
                        unit +
                        ' · ' +
                        l.matched.rir +
                        ' RIR'
                      : 'Need two matched sessions per window'}
                  </p>
                  <p className="text-caption text-ink-2">
                    {l.flags} discomfort logs · {l.recoveryFlags} muscle recovery flags
                  </p>
                </div>
              </div>
            ))}
        </>
      )}
      {tab === 2 && <MonthlyReport data={data} unit={unit} />}
      <div className="rounded-card divide-y divide-sep bg-card px-4">
        <Link href="/dashboard/form-review" className="flex items-center gap-3 py-4 font-medium">
          <IconCamera /> Video form review <IconChevronRight className="ml-auto" />
        </Link>
        <Link href="/dashboard/progress-photos" className="flex items-center gap-3 py-4 font-medium">
          <IconPhoto /> Physique time machine <IconChevronRight className="ml-auto" />
        </Link>
      </div>
      <HealthSources topics={['training', 'nutrition', 'recovery', 'body']} />
    </main>
  );
}
