'use client';

/**
 * What a lifter can do about "No steps synced yet today" on the Eat screen.
 * The line used to offer only "Change" (step-adjustment settings), which can't
 * sync anything: the only sync control lived on Home's Health card, and only
 * on the iPhone with Apple Health connected (user report).
 *
 *  - iPhone, Apple Health connected → "Sync now" or a separate Continue action
 *  - iPhone, nothing connected     → "Apple Health"
 *  - web / other                   → "Enter steps" (and "Connect a wearable")
 *
 * After a sync or a manual entry the step-adjusted target is refetched, so
 * the line updates on its own.
 */
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Modal } from '@/components/ui/Modal';
import { WearableConnectionsScreen } from '@/components/wearables/WearableConnectionsScreen';
import { StepTracking } from '@/components/nutrition/StepTracking';
import { HEALTH_GLANCE_QUERY_KEY, useHealthGlance } from '@/components/dashboard/home/HealthGlanceCard';
import { STEP_ADJUSTMENT_KEY } from '@/hooks/useStepCalorieAdjustment';
import { isHealthKitAvailable } from '@/lib/integrations';

/** What to tell the lifter after Sync now, from the sync's own outcome. Pure. */
export function syncOutcomeMessage(outcome: { status: 'synced' | 'skipped'; reason?: string } | null | undefined): string {
  if (outcome?.status === 'synced') return 'Synced available data. You can also enter steps manually.';
  switch (outcome?.reason) {
    case 'needs_authorization':
      return "Apple Health sharing is optional. You can enter steps manually.";
    case 'not_connected':
      return "Apple Health isn't connected. You can enter steps manually.";
    case 'not_available':
      return "Apple Health isn't available on this device. Enter steps instead.";
    case 'throttled':
      return 'Synced a moment ago. Try again in a minute.';
    default:
      return "Couldn't reach Apple Health. Try again, or enter steps.";
  }
}

export function StepSyncActions({ date, userWeightKg }: { date: string; userWeightKg: number }) {
  const queryClient = useQueryClient();
  const { data: health } = useHealthGlance();
  const [healthKitCapable, setHealthKitCapable] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [showConnect, setShowConnect] = useState(false);
  const [showManual, setShowManual] = useState(false);

  useEffect(() => {
    let cancelled = false;
    isHealthKitAvailable()
      .then((ok) => !cancelled && setHealthKitCapable(ok))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSteps = () => {
    void queryClient.invalidateQueries({ queryKey: STEP_ADJUSTMENT_KEY });
    void queryClient.invalidateQueries({ queryKey: HEALTH_GLANCE_QUERY_KEY });
  };

  const usesAppleHealth = healthKitCapable && health?.source === 'apple_healthkit';
  const connected = !!health?.sourceName;

  const [needsChoice, setNeedsChoice] = useState(false);
  const syncNow = async (continueToHealth = false) => {
    if (syncing) return;
    setSyncing(true);
    setStatus(null);
    try {
      const sync = await import('@/lib/integrations/healthkit-sync');
      const { healthKitNeedsAuthorizationRequest } = await import('@/lib/integrations/healthkit');
      // Report what actually happened: both helpers resolve (not throw) on a
      // failed sync or a missing permission (Codex review on #872).
      if (!continueToHealth && await healthKitNeedsAuthorizationRequest()) {
        setNeedsChoice(true);
        return;
      }
      setNeedsChoice(false);
      const outcome = continueToHealth
        ? await sync.authorizeHealthKitAndSync()
        : await sync.runHealthKitSync({ force: true });
      setStatus(syncOutcomeMessage(outcome));
    } catch {
      setStatus("Couldn't reach Apple Health. Try again, or enter steps.");
    } finally {
      setSyncing(false);
      refreshSteps();
    }
  };

  const link = 'font-semibold text-action disabled:opacity-60';
  return (
    <>
      <span className="inline-flex flex-wrap gap-x-3" data-testid="step-sync-actions">
        {usesAppleHealth && needsChoice ? (
          <>
            <span>Apple Health sharing is optional. Choose which activity, sleep and heart data to share.</span>
            <button type="button" className={link} onClick={() => void syncNow(true)} disabled={syncing}>
              Continue
            </button>
          </>
        ) : usesAppleHealth ? (
          <button type="button" className={link} onClick={() => void syncNow()} disabled={syncing} data-testid="step-sync-now">
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        ) : !connected ? (
          <button type="button" className={link} onClick={() => setShowConnect(true)} data-testid="step-sync-connect">
            {healthKitCapable ? 'Apple Health' : 'Connect a wearable'}
          </button>
        ) : null}
        <button type="button" className={link} onClick={() => setShowManual(true)} data-testid="step-sync-manual">
          Enter steps
        </button>
      </span>
      {status && (
        <span className="block text-caption text-ink-2" role="status">
          {status}
        </span>
      )}

      <Modal
        isOpen={showConnect}
        onClose={() => {
          setShowConnect(false);
          refreshSteps();
        }}
        title="Wearables"
        size="lg"
      >
        <WearableConnectionsScreen onConnectionsChange={refreshSteps} />
      </Modal>
      <Modal
        isOpen={showManual}
        onClose={() => {
          setShowManual(false);
          refreshSteps();
        }}
        title="Today's steps"
      >
        <StepTracking date={date} userWeightKg={userWeightKg} />
      </Modal>
    </>
  );
}
