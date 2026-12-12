'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { IconChartLine, IconChevronRight } from '@tabler/icons-react';
import { useTrainingReview } from '@/hooks/useTrainingReview';
import { useExperiment } from '@/hooks/useExperiment';
import { trialStatus } from '@/lib/training/trial';
import { reviewTraining, signed } from '@/services/trainingReview';
import { getLocalDateString } from '@/lib/utils';

export function ReviewNudge({ user }: { user: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref}>
      {visible && <Insight user={user} />}
      <Link
        href="/dashboard/insights"
        className="flex items-center gap-3 rounded-card bg-card p-4 text-subhead font-semibold text-action"
      >
        <IconChartLine size={20} /> Training review & monthly report{' '}
        <IconChevronRight className="ml-auto" size={17} />
      </Link>
    </div>
  );
}
function Insight({ user }: { user: string }) {
  const { data } = useTrainingReview(user, 56);
  const { trial } = useExperiment(user);
  if (!data) return null;
  const r = reviewTraining(data, getLocalDateString());
  const m = r.lead?.caution ? r.lead : (r.muscles.find((row) => row.group === trial?.group) ?? r.lead);
  if (trial && !m?.caution)
    return (
      <Link href="/dashboard/insights" className="block rounded-card bg-card p-4 mb-1">
        <span className="text-caption font-semibold text-action">YOUR TRAINING TRIAL</span>
        <p className="text-subhead">{trialStatus(trial, getLocalDateString())}</p>
      </Link>
    );
  if (!m) return null;
  return (
    <Link href="/dashboard/insights" className="block rounded-card bg-card p-4 mb-1">
      <span className="text-caption font-semibold text-action">COACH · LAST 4 WEEKS</span>
      <p className="font-semibold text-ink capitalize">
        {m.group} · {m.observedWeekly} sets/week {m.weeks < 4 ? '· ' + m.weeks + ' wk logged' : ''}
      </p>
      <p className="text-subhead text-ink-2">
        {m.delta != null && signed(m.delta) + ' reps on matched lifts. '}
        {m.advice}
      </p>
    </Link>
  );
}
