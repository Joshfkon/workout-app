'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui';
import { getLocalDateString } from '@/lib/utils';
import { useSleepLog, SLEEP_LOG_QUERY_KEY_PREFIX } from '@/hooks/useSleepLog';
import { isNativePlatform, getPlatform } from '@/lib/integrations/capacitor-stub';
import { SLEEP_QUALITIES, type SleepQuality } from '@/types/schema';
import { SLEEP_QUALITY_LABELS } from '@/lib/sleep/formatSleep';

/** One-time "Auto-fill from Apple Health" offer — dismissed forever once acted on. */
const HEALTH_OFFER_DISMISSED_KEY = 'hypertrack:healthkit-sleep-offer-dismissed';

function readHealthOfferDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(HEALTH_OFFER_DISMISSED_KEY) === '1';
  } catch {
    return true;
  }
}

function persistHealthOfferDismissed(): void {
  try {
    window.localStorage.setItem(HEALTH_OFFER_DISMISSED_KEY, '1');
  } catch {
    // Storage unavailable — the offer just shows again next time.
  }
}

/**
 * SleepQuickLog — the two-field inline sheet behind the home Sleep card (and
 * the same fields the daily check-in embeds): hours slept (0.5-step stepper,
 * defaulting to the last entry) + poor/ok/good quality chips. Saving upserts
 * today's sleep_log row — one entry per local day, a second save edits it.
 */

const MIN_HOURS = 0;
const MAX_HOURS = 16;
const STEP = 0.5;
const FALLBACK_HOURS = 8;

// Canonical home is lib/sleep/formatSleep (imported by surfaces that must not
// pull a dashboard component into their bundle); re-exported here so existing
// callers keep working.
export { SLEEP_QUALITY_LABELS };

/** Chip dot colors shared with the Sleep card's quality dot. */
export const SLEEP_QUALITY_DOT_CLASS: Record<SleepQuality, string> = {
  poor: 'bg-status-warn',
  ok: 'bg-ink-3',
  good: 'bg-status-ok',
};

export function clampSleepHours(value: number): number {
  const snapped = Math.round(value / STEP) * STEP;
  return Math.min(MAX_HOURS, Math.max(MIN_HOURS, snapped));
}

/** The bare stepper + chips pair, reused inside the daily check-in flow. */
export function SleepFields({
  hours,
  quality,
  onHoursChange,
  onQualityChange,
}: {
  hours: number;
  quality: SleepQuality;
  onHoursChange: (hours: number) => void;
  onQualityChange: (quality: SleepQuality) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-caption text-ink-3 mb-2">Hours slept</p>
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            aria-label="Decrease hours"
            onClick={() => onHoursChange(clampSleepHours(hours - STEP))}
            className="w-11 h-11 rounded-full bg-fill text-ink text-headline font-medium hover:bg-sep transition-colors"
          >
            −
          </button>
          <span
            data-testid="sleep-hours-value"
            className="text-title font-bold text-ink min-w-[4.5rem] text-center tabular-nums"
          >
            {hours}h
          </span>
          <button
            type="button"
            aria-label="Increase hours"
            onClick={() => onHoursChange(clampSleepHours(hours + STEP))}
            className="w-11 h-11 rounded-full bg-fill text-ink text-headline font-medium hover:bg-sep transition-colors"
          >
            +
          </button>
        </div>
      </div>

      <div>
        <p className="text-caption text-ink-3 mb-2">Quality</p>
        <div className="flex gap-2">
          {SLEEP_QUALITIES.map((q) => (
            <button
              key={q}
              type="button"
              data-testid={`sleep-quality-${q}`}
              onClick={() => onQualityChange(q)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-subhead font-medium transition-colors ${
                quality === q
                  ? 'bg-action text-on-action'
                  : 'bg-fill text-ink-2 hover:bg-sep'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  quality === q ? 'bg-white/80' : SLEEP_QUALITY_DOT_CLASS[q]
                }`}
                aria-hidden="true"
              />
              {SLEEP_QUALITY_LABELS[q]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface SleepQuickLogProps {
  onSaved?: () => void;
}

export function SleepQuickLog({ onSaved }: SleepQuickLogProps) {
  const { entries, lastEntry, isLoading, logSleep } = useSleepLog();
  const queryClient = useQueryClient();
  const [hours, setHours] = useState<number>(FALLBACK_HOURS);
  const [quality, setQuality] = useState<SleepQuality>('ok');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Only seed defaults until the user touches a field — a slow fetch must
  // never stomp an in-progress edit.
  const touchedRef = useRef(false);

  // Apple Health inline offer (iOS native app only; hidden everywhere else).
  const [isIOSNative, setIsIOSNative] = useState(false);
  const [healthKitConnected, setHealthKitConnected] = useState<boolean | null>(null);
  const [healthOfferDismissed, setHealthOfferDismissed] = useState(true);
  const [isConnectingHealth, setIsConnectingHealth] = useState(false);

  const todayStr = getLocalDateString();
  const todaysEntry = entries.find((e) => e.localDay === todayStr) ?? null;

  useEffect(() => {
    if (!isNativePlatform() || getPlatform() !== 'ios') return;
    setIsIOSNative(true);
    setHealthOfferDismissed(readHealthOfferDismissed());
    import('@/lib/actions/healthkit')
      .then((m) => m.getHealthKitSyncContext())
      .then((ctx) => setHealthKitConnected(ctx.connected))
      .catch(() => setHealthKitConnected(false));
  }, []);

  const handleDismissHealthOffer = () => {
    setHealthOfferDismissed(true);
    persistHealthOfferDismissed();
  };

  const handleConnectAppleHealth = async () => {
    setIsConnectingHealth(true);
    try {
      const healthkit = await import('@/lib/integrations/healthkit');
      const result = await healthkit.requestHealthKitPermissions();
      if (!result.granted) return;

      const { upsertWearableConnection } = await import('@/lib/actions/wearable');
      const saved = await upsertWearableConnection({
        source: 'apple_healthkit',
        permissions: ['steps', 'active_energy', 'sleep', 'heart_rate'],
        deviceName: 'Apple Health',
      });
      // A failed save must not look connected: the next visit would offer
      // Apple Health again and no sync would ever run.
      if (!saved?.success) return;
      setHealthKitConnected(true);

      const sync = await import('@/lib/integrations/healthkit-sync');
      await sync.runHealthKitSync({ force: true });

      // The import writes sleep_log server-side — refetch so the freshly
      // imported night lands in the sheet and the tile.
      await queryClient.invalidateQueries({ queryKey: [SLEEP_LOG_QUERY_KEY_PREFIX] });
    } catch (err) {
      console.warn('Apple Health connect failed:', err);
    } finally {
      setIsConnectingHealth(false);
      handleDismissHealthOffer();
    }
  };

  useEffect(() => {
    if (touchedRef.current || isLoading) return;
    // Editing today's entry wins; otherwise default hours to the LAST entry.
    const seed = todaysEntry ?? lastEntry;
    if (seed) {
      setHours(clampSleepHours(seed.hours));
      setQuality(todaysEntry ? todaysEntry.quality : seed.quality);
    }
  }, [isLoading, todaysEntry, lastEntry]);

  const handleSave = async () => {
    setIsSaving(true);
    setError(null);
    try {
      await logSleep({ localDay: todayStr, hours, quality });
      onSaved?.();
    } catch (err) {
      console.error('Failed to save sleep entry:', err);
      setError('Could not save — try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <SleepFields
        hours={hours}
        quality={quality}
        onHoursChange={(h) => {
          touchedRef.current = true;
          setHours(h);
        }}
        onQualityChange={(q) => {
          touchedRef.current = true;
          setQuality(q);
        }}
      />
      {/* Auto-filled from Apple Health — an untouched import keeps its tag;
          saving here stamps the day manual (manual entries always win). */}
      {todaysEntry?.source === 'healthkit' && !touchedRef.current && (
        <p className="text-caption text-ink-3 text-center" data-testid="sleep-healthkit-tag">
          ⌚ from Apple Health — adjust if it looks off
        </p>
      )}

      {/* One-time inline offer (iOS native, not yet connected) */}
      {isIOSNative && healthKitConnected === false && !healthOfferDismissed && (
        <div
          className="flex items-center justify-between gap-2 p-2 bg-fill rounded-lg"
          data-testid="sleep-healthkit-offer"
        >
          <span className="flex-1 text-caption text-ink-2">Apple Health sharing is optional. Choose which sleep, activity and heart data to share.</span>
          <button
            onClick={handleConnectAppleHealth}
            disabled={isConnectingHealth}
            className="min-h-[44px] text-subhead font-semibold text-action disabled:opacity-50"
          >
            {isConnectingHealth
              ? 'Opening…'
              : 'Continue'}
          </button>
          <button
            onClick={handleDismissHealthOffer}
            aria-label="Dismiss Apple Health offer"
            className="text-ink-3 hover:text-ink-2 text-caption px-1"
          >
            ✕
          </button>
        </div>
      )}

      {error && <p className="text-caption text-status-bad">{error}</p>}
      <Button onClick={handleSave} isLoading={isSaving} className="w-full" data-testid="sleep-save">
        {todaysEntry ? 'Update sleep' : 'Save sleep'}
      </Button>
    </div>
  );
}
