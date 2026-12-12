'use client';
import { HealthSources } from '@/components/learn/HealthSources';

import { IconHeart, IconInfoCircle } from '@tabler/icons-react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card, CardContent } from '@/components/ui/Card';
import { WearableConnectionsScreen } from '@/components/wearables/WearableConnectionsScreen';

/**
 * Apple Health (HealthKit) in one place: what HyperTrack reads, what it writes,
 * how to change access, and the connect button. App Review guideline 2.5.1
 * asks that HealthKit use be clearly identified in the app's UI; this page is
 * that identification, reachable from More → You → Apple Health.
 */
const READS = [
  { label: 'Sleep', use: 'fills in your daily recovery check-in' },
  { label: 'Steps and active energy', use: 'sharpen your daily calorie estimate' },
  { label: 'Heart rate, resting heart rate and HRV', use: 'tune recovery and training readiness' },
];

export default function AppleHealthPage() {
  useDocumentTitle('Apple Health');

  return (
    <div className="max-w-2xl mx-auto space-y-5 pb-8">
      <header className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-xl bg-[#ff2d55]/15 flex items-center justify-center shrink-0">
          <IconHeart size={26} className="text-[#ff2d55]" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-title font-bold text-ink">Apple Health</h1>
          <p className="text-subhead text-ink-2">HyperTrack works with Apple Health (HealthKit).</p>
        </div>
      </header>

      <Card>
        <CardContent className="p-5 space-y-4">
          <section>
            <h2 className="text-headline font-semibold text-ink mb-2">What HyperTrack reads</h2>
            <ul className="space-y-2">
              {READS.map((r) => (
                <li key={r.label} className="text-subhead text-ink-2">
                  <span className="text-ink font-medium">{r.label}</span>: {r.use}.
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="text-headline font-semibold text-ink mb-2">What HyperTrack writes</h2>
            <p className="text-subhead text-ink-2">
              Strength workouts you log on the HyperTrack Apple Watch app are saved to Apple Health
              so they count toward your Activity rings. The iPhone and iPad app only reads data.
            </p>
          </section>
          <section className="flex items-start gap-2 text-subhead text-ink-2">
            <IconInfoCircle size={18} className="text-action shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Sharing is optional. You choose what to share in Apple Health. To change it later, open the Health app,
              tap your profile, then Apps → HyperTrack. HyperTrack never sells Health data or uses it
              for advertising.
            </p>
          </section>
        </CardContent>
      </Card>

      <WearableConnectionsScreen />
      <HealthSources topics={['recovery','nutrition']} />
    </div>
  );
}
