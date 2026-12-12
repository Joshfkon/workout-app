'use client';

/**
 * Wearable Connections Screen
 *
 * Allows users to connect their wearable devices (Apple Watch, Fitbit, etc.)
 * for step tracking and enhanced TDEE calculations.
 */

import { useState, useEffect } from 'react';
import { IconAlertTriangle, IconDeviceWatch, IconInfoCircle } from '@tabler/icons-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import type { WearableSource, WearableConnection } from '@/types/wearable';
import {
  getWearableConnections,
  upsertWearableConnection,
  disconnectWearable,
} from '@/lib/actions/wearable';

// Dynamic imports for native platform integrations to avoid build errors
// These modules depend on Capacitor plugins that may not be installed
async function getHealthKitModule() {
  try {
    return await import('@/lib/integrations/healthkit');
  } catch (error) {
    console.debug('[WearableConnections] HealthKit module not available:', error);
    return null;
  }
}

async function getGoogleFitModule() {
  try {
    return await import('@/lib/integrations/google-fit');
  } catch (error) {
    console.debug('[WearableConnections] Google Fit module not available:', error);
    return null;
  }
}

async function getFitbitModule() {
  try {
    return await import('@/lib/integrations/fitbit');
  } catch (error) {
    console.debug('[WearableConnections] Fitbit module not available:', error);
    return null;
  }
}

interface WearableOption {
  source: WearableSource;
  name: string;
  description: string;
  platforms: ('ios' | 'android' | 'web')[];
}

const WEARABLE_OPTIONS: WearableOption[] = [
  {
    source: 'apple_healthkit',
    name: 'Apple Health',
    description: 'Optional. Choose which sleep, activity and heart data to share for recovery and calorie estimates.',
    platforms: ['ios'],
  },
  {
    source: 'google_fit',
    name: 'Google Fit',
    description: 'Connect your Android device',
    platforms: ['android'],
  },
  {
    source: 'fitbit',
    name: 'Fitbit',
    description: 'Connect your Fitbit account',
    platforms: ['ios', 'android', 'web'],
  },
  {
    source: 'garmin',
    name: 'Garmin',
    description: 'Connect via Garmin Connect',
    platforms: ['ios', 'android', 'web'],
  },
];

interface WearableConnectionsScreenProps {
  /**
   * Called after a connect or disconnect finishes and the list has been
   * reloaded, so a parent showing connection state (the dashboard
   * ActivityCard) can refresh instead of waiting for a remount.
   */
  onConnectionsChange?: (connections: WearableConnection[]) => void;
}

export function WearableConnectionsScreen({ onConnectionsChange }: WearableConnectionsScreenProps = {}) {
  const [connections, setConnections] = useState<WearableConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState<WearableSource | null>(null);
  const [healthKitDenied, setHealthKitDenied] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [availability, setAvailability] = useState<Record<WearableSource, boolean>>({
    apple_healthkit: false,
    google_fit: false,
    // Not offered until they work end to end: the Fitbit OAuth redirect has
    // no callback page (consent ends in a 404) and Garmin was a "coming
    // soon" placeholder. An existing connection row still lists (and can be
    // disconnected) under Connected Devices.
    fitbit: false,
    samsung_health: false,
    garmin: false,
    manual: true,
  });

  useEffect(() => {
    loadConnections();
    checkAvailability();
  }, []);

  async function loadConnections(): Promise<WearableConnection[] | null> {
    try {
      const data = await getWearableConnections();
      setConnections(data);
      return data;
    } catch (error) {
      console.error('Failed to load connections:', error);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function reloadAndNotify() {
    const data = await loadConnections();
    if (data) onConnectionsChange?.(data);
  }

  async function checkAvailability() {
    const [healthKitModule, googleFitModule] = await Promise.all([
      getHealthKitModule(),
      getGoogleFitModule(),
    ]);

    const healthKit = healthKitModule ? await healthKitModule.isHealthKitAvailable() : false;
    const googleFit = googleFitModule ? await googleFitModule.isGoogleFitAvailable() : false;

    setAvailability((prev) => ({
      ...prev,
      apple_healthkit: healthKit,
      google_fit: googleFit,
    }));
  }

  function getConnection(source: WearableSource): WearableConnection | undefined {
    return connections.find((c) => c.source === source);
  }

  async function openAppSettings() {
    // Only works on native platforms
    const { Capacitor } = await import('@/lib/integrations/capacitor-stub');
    if (!Capacitor.isNativePlatform()) return;

    // iOS: Navigate to app-settings: URL scheme, which Capacitor's iOS webview
    // navigation handler forwards to UIApplication.open. Browser.open would
    // crash because SFSafariViewController only accepts http/https URLs.
    if (Capacitor.getPlatform() === 'ios') {
      try {
        window.location.href = 'app-settings:';
      } catch (error) {
        console.warn('Failed to open Settings:', error);
      }
    }
  }

  async function handleConnect(source: WearableSource) {
    setConnecting(source);
    setHealthKitDenied(false); // Reset denial state on retry
    setConnectError(null);

    try {
      switch (source) {
        case 'apple_healthkit': {
          const healthKitModule = await getHealthKitModule();
          if (!healthKitModule) {
            console.warn('HealthKit not available');
            break;
          }
          const result = await healthKitModule.requestHealthKitPermissions([
            'steps',
            'active_energy',
            'sleep',
            'heart_rate',
          ]);
          if (result.granted) {
            const saved = await upsertWearableConnection({
              source,
              permissions: result.permissions || ['steps', 'active_energy', 'sleep', 'heart_rate'],
              deviceName: 'Apple Health',
            });
            if (!saved.success) {
              // The connection lives on the account. If it didn't save, the
              // sync sees "not connected" forever and Apple Health is offered
              // again on every visit — say so instead of failing silently.
              console.error('Failed to save Apple Health connection:', saved.error);
              setConnectError(
                "The Apple Health connection couldn't be saved. Check your internet connection and try again."
              );
              break;
            }
            // Kick off the first anchored pull right away so sleep/steps show
            // up without waiting for the next app foreground.
            try {
              const sync = await import('@/lib/integrations/healthkit-sync');
              await sync.runHealthKitSync({ force: true });
            } catch (error) {
              console.debug('[WearableConnections] initial HealthKit sync skipped:', error);
            }
          } else {
            // Permission denied or failed - show helpful state
            setHealthKitDenied(true);
          }
          break;
        }

        case 'google_fit': {
          const googleFitModule = await getGoogleFitModule();
          if (!googleFitModule) {
            console.warn('Google Fit not available');
            break;
          }
          const result = await googleFitModule.requestGoogleFitPermissions();
          if (result.granted) {
            await upsertWearableConnection({
              source,
              permissions: result.permissions || ['steps', 'active_energy'],
              deviceName: 'Android Device',
            });
          }
          break;
        }

        case 'fitbit': {
          const fitbitModule = await getFitbitModule();
          if (!fitbitModule) {
            console.warn('Fitbit module not available');
            break;
          }
          // OAuth flow - redirects to Fitbit
          fitbitModule.initiateFitbitOAuth();
          return; // Don't reload - page will redirect
        }

        case 'garmin': {
          // Not implemented; never offered (see `availability`).
          break;
        }
      }

      await reloadAndNotify();
    } catch (error) {
      console.error('Connection failed:', error);
    } finally {
      setConnecting(null);
    }
  }

  async function handleDisconnect(source: WearableSource) {
    if (!confirm('Are you sure you want to disconnect this device?')) return;

    try {
      // For Fitbit, revoke access tokens at Fitbit BEFORE clearing local credentials
      if (source === 'fitbit') {
        const fitbitModule = await getFitbitModule();
        if (fitbitModule) {
          const revoked = await fitbitModule.revokeFitbitAccess();
          if (!revoked) {
            // Revocation failed - show error and keep connection
            alert('Failed to disconnect from Fitbit. Please try again.');
            return;
          }
        }
      }

      await disconnectWearable(source);
      await reloadAndNotify();
    } catch (error) {
      console.error('Disconnect failed:', error);
      alert('Failed to disconnect. Please try again.');
    }
  }

  function formatLastSync(date: Date | null): string {
    if (!date) return 'Never synced';

    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins} minute${diffMins === 1 ? '' : 's'} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
    return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-action" />
      </div>
    );
  }

  const connectedDevices = connections.filter((c) => c.isConnected);
  const availableOptions = WEARABLE_OPTIONS.filter(
    (opt) =>
      availability[opt.source] && !connectedDevices.some((c) => c.source === opt.source)
  );

  return (
    <div className="space-y-6">
      {/* Connected Devices */}
      {connectedDevices.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Connected devices</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {connectedDevices.map((connection) => {
              const option = WEARABLE_OPTIONS.find((o) => o.source === connection.source);
              return (
                <div
                  key={connection.id}
                  className="flex items-center justify-between p-4 bg-fill rounded-lg"
                >
                  <div className="flex items-center gap-4">
                    <IconDeviceWatch className="h-8 w-8 text-ink-2" stroke={1.75} aria-hidden="true" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">
                          {connection.deviceName || option?.name || connection.source}
                        </span>
                        <span className="w-2 h-2 rounded-full bg-status-ok" />
                      </div>
                      <div className="text-subhead text-ink-3">
                        Last sync: {formatLastSync(connection.lastSyncAt)}
                      </div>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDisconnect(connection.source)}
                  >
                    Disconnect
                  </Button>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Available Connections */}
      {availableOptions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Available connections</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {availableOptions.map((option) => (
              <div
                key={option.source}
                className="flex items-center justify-between gap-3 p-4 bg-card rounded-lg shadow-card"
              >
                <div className="flex items-center gap-4">
                  <IconDeviceWatch className="h-8 w-8 text-ink-3" stroke={1.75} aria-hidden="true" />
                  <div>
                    <div className="font-medium">{option.name}</div>
                    <div className="text-subhead text-ink-3">{option.description}</div>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleConnect(option.source)}
                  disabled={connecting === option.source}
                >
                  {option.source === 'apple_healthkit'
                    ? (connecting === option.source ? 'Opening…' : 'Continue')
                    : (connecting === option.source ? 'Connecting...' : 'Connect')}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {connectError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-status-bad/10 border border-status-bad/20 text-subhead text-status-bad"
        >
          {connectError}
        </div>
      )}

      {/* Apple Health Permission Denied State */}
      {healthKitDenied && availability.apple_healthkit && (
        <Card>
          <CardContent className="p-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 shrink-0 rounded-xl bg-status-bad/15 flex items-center justify-center">
                <IconAlertTriangle size={24} className="text-status-bad" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-ink mb-2">
                  Apple Health is optional
                </h3>
                <p className="text-subhead text-ink-2 mb-4">
                  You can log sleep and steps manually. You can change sharing later in Apple Health.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={openAppSettings}
                  >
                    Open settings
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setHealthKitDenied(false)}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* No Available Connections */}
      {availableOptions.length === 0 && connectedDevices.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center text-ink-3">
            <p>No wearable integrations available on this device.</p>
            <p className="text-subhead mt-2">
              Apple Health connects from the HyperTrack iPhone app. You can still enter
              steps manually.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Info Card */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-start gap-3">
            <IconInfoCircle className="h-5 w-5 flex-shrink-0 text-action" stroke={1.75} aria-hidden="true" />
            <div className="text-subhead text-ink-2">
              <p className="font-medium mb-1">About wearable connections</p>
              <p>
                Apple Health syncs automatically in the iOS app: sleep auto-fills your
                daily check-in, HRV and resting heart rate quietly tune recovery, and
                steps sharpen your calorie estimate. Data is read-only and pulled when
                you open the app. Other providers aren&apos;t wired for automatic sync
                yet — you can still enter steps manually, which feeds your TDEE
                estimate the same way.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
