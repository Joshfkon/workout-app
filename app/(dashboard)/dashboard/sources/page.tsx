'use client';

import { sources, SourceSection, type HealthTopic } from '@/components/learn/HealthSources';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

export default function SourcesPage() {
  useDocumentTitle('Health and nutrition sources');
  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-6">
      <h1 className="text-large-title text-ink">Health and nutrition sources</h1>
      <p className="text-body text-ink-2">
        These references explain the research behind the app. HyperTrack combines research with
        its own estimates and your logs. AI suggestions can be wrong. Ask a healthcare professional
        before making medical decisions.
      </p>
      {(Object.keys(sources) as HealthTopic[]).map(topic => <SourceSection key={topic} topic={topic} />)}
    </div>
  );
}
