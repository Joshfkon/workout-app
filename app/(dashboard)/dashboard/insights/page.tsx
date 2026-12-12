'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { IconCamera, IconPhoto, IconChevronRight } from '@tabler/icons-react';
import { Button } from '@/components/ui';
import { HealthSources } from '@/components/learn/HealthSources';
import { MonthlyReport } from '@/components/insights/MonthlyReport';
import { LongView } from '@/components/insights/LongView';
import { useTrainingReview } from '@/hooks/useTrainingReview';
import { useUserPreferences } from '@/hooks/useUserPreferences';
import { useAuthUser } from '@/hooks/useAuthUser';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { getLocalDateString } from '@/lib/utils';
import { responseHistory, reviewTraining, signed, type ReviewData } from '@/services/trainingReview';
import { useExperiment } from '@/hooks/useExperiment';
import { ExperimentCard } from '@/components/insights/ExperimentCard';
import { FoodCoverage } from '@/components/insights/FoodCoverage';
import { trialStatus, type Trial } from '@/lib/training/trial';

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
const tabs = ['Coach', 'My lifts', 'Monthly', '12 weeks'];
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
  const journal = useExperiment(data.user);
  const { trial } = journal;
  const [preview, setPreview] = useState<Muscle | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const today = getLocalDateString();
  const r = useMemo(() => reviewTraining(data, today), [data, today]);
  const update = async (value: Trial) => {
    try {
      await journal.save(value);
      setPreview(null);
      setError('');
    } catch {
      setError('Could not start this experiment. Refresh the review and try again.');
    }
  };
  const history = useMemo(() => responseHistory(data, today), [data, today]);
  const lead = r.lead?.caution ? r.lead : (r.muscles.find((row) => row.group === trial?.group) ?? r.lead);
  const guidance = trial && !lead?.caution ? trialStatus(trial, today) : lead?.advice;
  const lift = lead ? r.ranks.find((l) => l.group === lead.group && l.milestone) : undefined;
  const showWeight = (kg: number) => Number((kg * (unit === 'lb' ? 2.20462 : 1)).toFixed(1)) + ' ' + unit;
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
      <nav className="grid grid-cols-4 p-1 rounded-xl bg-fill gap-1">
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
                ? lead.group[0].toUpperCase() +
                  lead.group.slice(1) +
                  ' · ' +
                  lead.observedWeekly +
                  ' sets/week'
                : 'Build your baseline'}
            </h2>
            <p>
              {guidance ??
                'Repeat a lift at the same gym and log how many reps you had left. Comparisons need two matched sessions in each four-week window.'}
            </p>
            {lead && r.weeks < 4 && (
              <p className="text-subhead text-teal-100">
                Based on {r.weeks} {r.weeks === 1 ? 'week' : 'weeks'} of logged training. The full 28-day
                average is {lead.weekly} sets/week.
              </p>
            )}
            {lift?.milestone && !lead?.caution && (
              <p className="rounded-xl bg-white/10 p-3 text-subhead">
                <strong>
                  {lift.name} · +{lift.milestone.percent}% load
                </strong>
                <br />
                {showWeight(lift.milestone.from)} → {showWeight(lift.milestone.to)} for{' '}
                {lift.milestone.count} reps at {lift.milestone.effort} RIR. This is a load milestone,
                separate from the rep trend.
              </p>
            )}
            {lead && r.weeks === 4 && (
              <p className="text-subhead text-teal-100">
                Previously {lead.previous} sets/week
                {lead.delta === 0
                  ? ' · Reps steady at matched effort'
                  : lead.delta != null
                    ? ' · ' + signed(lead.delta) + ' reps at matched effort'
                    : ''}
              </p>
            )}
            {r.current.phase && (
              <p className="text-caption text-teal-100">
                Phase · {r.current.phase}
                {r.current.weightDelta != null
                  ? ' · Weight change ' + showWeight(r.current.weightDelta)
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
            <FoodCoverage
              user={data.user}
              stats={r.current}
              unavailable={data.missing.includes('food day reviews')}
            />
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
                          ' The training review says “' +
                          guidance +
                          '” My current phase is ' +
                          (r.current.phase ?? 'unspecified') +
                          '. What should I check before adjusting my next week?',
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
          <ExperimentCard journal={journal} data={data} today={today} notify={setError} />
          <h2 className="text-title font-semibold">Muscle response</h2>
          {!r.muscles.length && (
            <Link href="/dashboard/train" className="block text-action">
              Log a workout to get started →
            </Link>
          )}
          <p className="text-caption text-ink-2">
            Performance alone cannot establish muscle gain. Muscle totals compare two full 28-day windows,
            including indirect sets. Missing weeks lower these averages. Changes apply only to workouts you
            confirm.
          </p>
          {r.muscles.map((m) => (
            <section
              key={m.group}
              id={'review-' + m.group}
              className="rounded-card bg-card p-4 space-y-2 scroll-mt-20"
            >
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
              <p className="text-subhead">
                {trial && m.change && !m.caution ? 'Reassess after the current trial.' : m.advice}
              </p>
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
                {!!m.change && !trial && journal.ready && (
                  <button
                    className="min-h-[44px] font-semibold text-action"
                    onClick={() => setPreview(preview === m ? null : m)}
                  >
                    Preview adjustment
                  </button>
                )}
              </div>
              {preview === m && !trial && (
                <div className="rounded-xl bg-fill p-3 space-y-3">
                  <p>
                    Try {Math.round((m.weekly + m.change) * 10) / 10} sets/week for four weeks. Confirm one
                    change per week during training. Keep other variables steady. Saving this trial replaces
                    no planned workouts.
                  </p>
                  {journal.local && (
                    <p className="text-caption">
                      Account sync unavailable. This trial stays on this device.
                    </p>
                  )}
                  <Button
                    disabled={!journal.ready}
                    onClick={() =>
                      void update({
                        reason: m.advice,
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
                      : l.gap}
                  </p>
                  <p className="text-caption text-ink-2">
                    {l.imported ? 'Includes imported history. Only supplied ratings in range count. ' : ''}
                    {l.flags} discomfort logs · {l.recoveryFlags} muscle recovery flags
                  </p>
                </div>
              </div>
            ))}
        </>
      )}
      {tab === 2 && <MonthlyReport data={data} unit={unit} />}
      {tab === 3 && (
        <LongView
          data={data}
          today={today}
          format={showWeight}
          trial={!!trial}
          review={(group) => {
            setPreview(r.muscles.find((m) => m.group === group) ?? null);
            setTab(0);
            requestAnimationFrame(() =>
              document.getElementById('review-' + group)?.scrollIntoView({ block: 'start' }),
            );
          }}
        />
      )}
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
