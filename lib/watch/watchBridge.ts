/**
 * JS side of the native WatchConnectivity bridge (`WatchBridgePlugin.swift`
 * in the iOS app target, registered as "WatchBridge").
 *
 * Web-bundle safety: reached through `registerPlugin` by name only, and the
 * proxy is NEVER awaited or returned from an async function — Capacitor's
 * proxy answers every property including `then`, so awaiting it hangs (see
 * lib/integrations/healthkit.ts). On the web, or in an app build that predates
 * the plugin, every call is a quiet no-op.
 */
import { registerPlugin } from '@capacitor/core';
import { Capacitor } from '@/lib/integrations/capacitor-stub';
import type { WatchWorkoutState } from './protocol';

export const WATCH_BRIDGE_PLUGIN_NAME = 'WatchBridge';
export const WATCH_MESSAGE_EVENT = 'watchMessage';
/** Live heart-rate readings: a separate, non-persisted channel (see WatchHeartRateMessage). */
export const WATCH_HEART_RATE_EVENT = 'watchHeartRate';

interface PluginListenerHandle {
  remove: () => Promise<void> | void;
}

interface WatchBridgePlugin {
  sendState(options: { state: WatchWorkoutState }): Promise<void>;
  /** Watch messages persisted natively and not yet acknowledged, oldest first. */
  getPendingMessages(): Promise<{ messages: unknown[] }>;
  ackMessage(options: { id: string }): Promise<void>;
  addListener(
    eventName: typeof WATCH_MESSAGE_EVENT | typeof WATCH_HEART_RATE_EVENT,
    listener: (event: { message: unknown }) => void
  ): Promise<PluginListenerHandle> | PluginListenerHandle;
}

let plugin: WatchBridgePlugin | null = null;

/** Synchronous on purpose — see the file header. */
function getPlugin(): WatchBridgePlugin | null {
  if (plugin) return plugin;
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'ios') return null;
  try {
    plugin = registerPlugin<WatchBridgePlugin>(WATCH_BRIDGE_PLUGIN_NAME);
    return plugin;
  } catch {
    return null;
  }
}

export function isWatchBridgeAvailable(): boolean {
  return getPlugin() !== null;
}

/** Push the latest workout snapshot to the watch. Never throws. */
export function sendWatchState(state: WatchWorkoutState): Promise<void> {
  const p = getPlugin();
  if (!p) return Promise.resolve();
  try {
    return Promise.resolve(p.sendState({ state })).then(
      () => undefined,
      () => undefined // older app build without the plugin, or no paired watch
    );
  } catch {
    return Promise.resolve();
  }
}

/**
 * Tell the native side a message was handled (logged, or refused as stale) so
 * it stops persisting it. Unhandled messages are replayed by
 * `getPendingWatchMessages` the next time the workout page listens.
 */
export function ackWatchMessage(id: string): Promise<void> {
  const p = getPlugin();
  if (!p) return Promise.resolve();
  try {
    return Promise.resolve(p.ackMessage({ id })).then(
      () => undefined,
      () => undefined
    );
  } catch {
    return Promise.resolve();
  }
}

/** The persisted backlog (e.g. wrist logs received while the webview was gone). */
export function getPendingWatchMessages(): Promise<unknown[]> {
  const p = getPlugin();
  if (!p) return Promise.resolve([]);
  try {
    return Promise.resolve(p.getPendingMessages()).then(
      (r) => (Array.isArray(r?.messages) ? r.messages : []),
      () => []
    );
  } catch {
    return Promise.resolve([]);
  }
}

function addListenerFor(
  eventName: typeof WATCH_MESSAGE_EVENT | typeof WATCH_HEART_RATE_EVENT,
  listener: (message: unknown) => void
): () => void {
  const p = getPlugin();
  if (!p) return () => {};
  let handle: PluginListenerHandle | null = null;
  let removed = false;
  try {
    const result = p.addListener(eventName, (event) => listener(event?.message));
    // Capacitor 8 returns a Promise<handle>; resolve without awaiting the proxy itself.
    Promise.resolve(result).then(
      (h) => {
        if (removed) void h?.remove();
        else handle = h;
      },
      () => {}
    );
  } catch {
    return () => {};
  }
  return () => {
    removed = true;
    void handle?.remove();
  };
}

/**
 * Subscribe to raw messages from the watch. Returns an unsubscribe function.
 * Messages are untrusted input: run them through `parseWatchCommand`.
 */
export function addWatchMessageListener(listener: (message: unknown) => void): () => void {
  return addListenerFor(WATCH_MESSAGE_EVENT, listener);
}

/**
 * Subscribe to live heart-rate readings from the watch's workout session.
 * Untrusted input: run them through `parseWatchHeartRate`.
 */
export function addWatchHeartRateListener(listener: (message: unknown) => void): () => void {
  return addListenerFor(WATCH_HEART_RATE_EVENT, listener);
}
