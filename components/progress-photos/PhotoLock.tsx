'use client';
import { useEffect, useState } from 'react';
import { getPlatform, isNativePlatform } from '@/lib/integrations/capacitor-stub';

import { getPlugin } from '@/lib/integrations/liveActivity';
function plugin() {
  const bridge = getPlugin();
  if (!bridge) throw new Error('Native plugin unavailable');
  return bridge;
}
type LockState = 'checking' | 'unsupported' | 'off' | 'locked' | 'open' | 'error';
export function usePhotoLock() {
  const [state, setState] = useState<LockState>('checking');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reload, retry] = useState(0);
  useEffect(() => {
    if (!isNativePlatform() || getPlatform() !== 'ios') {
      setState('unsupported');
      return;
    }
    let live = true;
    async function read() {
      try {
        const result = await plugin().photoLockStatus();
        if (live) setState(result.enabled ? 'locked' : 'off');
      } catch (e) {
        // Previously released shells have no lock preference or bridge methods.
        if (live) setState((e as { code?: string })?.code === 'UNIMPLEMENTED' ? 'unsupported' : 'error');
      }
    }
    void read();
    function lock() {
      setState((s) => (s === 'open' ? 'locked' : s));
    }
    function changed() {
      if (document.hidden) lock();
    }
    document.addEventListener('visibilitychange', changed);
    window.addEventListener('pagehide', lock);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', changed);
      window.removeEventListener('pagehide', lock);
    };
  }, [reload]);
  async function authenticate(enabled?: boolean) {
    setFailed(false);
    setBusy(true);
    try {
      const result = await plugin().authenticatePhotos(enabled === undefined ? {} : { enabled });
      setState(result.enabled ? (document.hidden ? 'locked' : 'open') : 'off');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const visible = state === 'off' || state === 'unsupported' || state === 'open';
  return {
    state,
    visible,
    failed,
    busy,
    authenticate,
    retry: () => retry((n) => n + 1),
    lock: () => setState('locked'),
  };
}
export function PhotoLock({
  gate,
  settings = false,
}: {
  gate: ReturnType<typeof usePhotoLock>;
  settings?: boolean;
}) {
  if (gate.state === 'checking' || gate.state === 'unsupported' || (!settings && gate.visible)) return null;
  return (
    <div className="bg-card rounded-xl p-3 text-subhead">
      {gate.state === 'error' ? (
        <button className="min-h-[44px] text-action" onClick={gate.retry}>
          Could not check photo lock. Retry
        </button>
      ) : (
        <>
          {gate.state === 'locked' ? (
            <button
              disabled={gate.busy}
              className="min-h-[44px] text-action font-semibold"
              onClick={() => void gate.authenticate()}
            >
              Unlock progress photos
            </button>
          ) : (
            <>
              {gate.state === 'open' && (
                <button className="text-action mr-4 min-h-[44px]" onClick={gate.lock}>
                  Lock now
                </button>
              )}
              <button
                disabled={gate.busy}
                className="min-h-[44px] text-action font-semibold"
                onClick={() => void gate.authenticate(gate.state === 'off')}
              >
                {gate.state === 'off' ? 'Enable photo lock' : 'Disable photo lock'}
              </button>
            </>
          )}
          <p className="text-caption text-ink-2">
            Use Face ID, Touch ID or the device passcode to view photos in this app on this device. Web
            access and exported files are separate.
          </p>
          {gate.failed && <p role="status">Authentication cancelled or unavailable. Try again.</p>}
        </>
      )}
    </div>
  );
}
