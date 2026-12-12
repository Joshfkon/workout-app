'use client';

import { IconExternalLink, IconBook } from '@tabler/icons-react';
import { isNativePlatform, openExternalUrl } from '@/lib/integrations/capacitor-stub';

const paper = (id: number) => 'https://pubmed.ncbi.nlm.nih.gov/' + id + '/';

export const sources = {
  training: {
    title: 'Training, volume and rest',
    note: 'Weekly set ranges are starting points. More work tends to have diminishing returns. Indirect set credit, effort weights, exercise rankings and suggested loads are HyperTrack estimates. Adjust them to your actual performance.',
    links: [
      ['ACSM · Resistance training for strength and muscle growth', paper(41843416)],
      ['Pelland et al. · Weekly volume, frequency and indirect sets', paper(41343037)],
      ['Robinson et al. · Reps in reserve and muscle growth', paper(38970765)],
      ['Singer et al. · Rest between sets', paper(39205815)],
    ],
  },
  nutrition: {
    title: 'Calories, protein and hydration',
    note: 'Calorie needs are estimates. The app can use a resting energy equation and adjust for activity, logged intake and weight trends. Macro splits, step adjustments and water targets are planning estimates. Individual needs vary.',
    links: [
      ['Mifflin et al. · Estimating resting energy expenditure', paper(2305711)],
      ['Morton et al. · Protein intake and resistance training', paper(28698222)],
      ['ISSN · Diets and body composition', paper(28630601)],
      ['ACSM · Exercise and fluid replacement', paper(17277604)],
      ['IOC · Low energy availability in sport', paper(37752011)],
      ['NIH Office of Dietary Supplements · Exercise and performance', 'https://ods.od.nih.gov/factsheets/ExerciseAndAthleticPerformance-HealthProfessional/'],
    ],
  },
  recovery: {
    title: 'Sleep and recovery',
    note: 'Sleep, effort and heart rate trends provide context. Readiness scores, calorie burn and suggested lighter weeks are estimates. A single reading cannot establish how well you have recovered.',
    links: [
      ['CDC · Sleep duration by age', 'https://www.cdc.gov/sleep/about/'],
      ['Saw et al. · Self-reported recovery and training load', paper(26423706)],
      ['Sports medicine review · Heart rate variability and recovery', paper(41516438)],
    ],
  },
  pressure: {
    title: 'Blood pressure',
    note: 'Color bands are based on adult American Heart Association ranges. HyperTrack flags readings at 180 systolic or 120 diastolic as very high, including the boundary. A clinician can interpret repeated readings. For emergency symptoms, contact local emergency services immediately.',
    links: [
      ['American Heart Association · Blood pressure categories and urgent symptoms', 'https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings'],
    ],
  },
  body: {
    title: 'Body composition and weight management',
    note: 'Body composition depends on the measurement method. Photo estimates and fat-free mass index cannot establish a personal muscle limit. Discuss weight loss, medication and dietary changes with a qualified clinician.',
    links: [
      ['Review · Methods for assessing body composition in athletes', paper(34065984)],
      ['Kouri et al. · Fat-free mass index in a sample of male athletes', paper(7496846)],
      ['Joint advisory · Nutrition during GLP-1 therapy for obesity', paper(40673264)],
    ],
  },
} as const;

export type HealthTopic = keyof typeof sources;

export function SourceSection({ topic }: { topic: HealthTopic }) {
  const section = sources[topic];
  return (
    <section className="space-y-2 rounded-card bg-card p-4 shadow-card">
      <h2 className="text-headline font-semibold text-ink">{section.title}</h2>
      <p className="text-subhead text-ink-2">{section.note}</p>
      <ul className="divide-y divide-sep">
        {section.links.map(([label, url]) => (
          <li key={url}>
            <a className="flex min-h-[44px] items-center justify-between gap-3 py-2 text-subhead font-medium text-action"
              href={url} target="_blank" rel="noopener noreferrer"
              onClick={event => {
                if (!isNativePlatform()) return;
                event.preventDefault();
                void openExternalUrl(url).catch(() => window.open(url, '_blank', 'noopener,noreferrer'));
              }}>
              {label}
              <IconExternalLink size={16} className="shrink-0" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function HealthSources({ topics }: { topics: HealthTopic[] }) {
  return (
    <details className="text-ink">
      <summary className="flex min-h-[40px] w-fit cursor-pointer items-center gap-1.5 text-subhead font-medium text-action">
        <IconBook size={17} aria-hidden="true" /> Sources and methods
      </summary>
      <div className="space-y-3 pb-3">
        {topics.map(topic => <SourceSection key={topic} topic={topic} />)}
      </div>
    </details>
  );
}
