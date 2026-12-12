'use client';
import { useState, useEffect } from 'react';
import { Modal, Button } from '@/components/ui';
import { setupKey } from '@/lib/training/personalSession';

export function GymTools({
  user,
  gym,
  gymName,
  exercise,
  name,
  canDefer,
  onDefer,
  onSwap,
  showBusy,
}: {
  user: string;
  gym: string | null;
  gymName: string | null;
  exercise: string;
  name: string;
  canDefer: boolean;
  showBusy: boolean;
  onDefer: () => void;
  onSwap: () => void;
}) {
  const key = setupKey(user, gym, exercise);
  const [editor, setEditor] = useState<'setup' | 'busy' | null>(null);
  const [saved, setSaved] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    try {
      setSaved(localStorage.getItem(key) ?? '');
    } catch {
      setError(true);
    }
  }, [key]);
  function save() {
    try {
      const value = note.trim();
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      setSaved(value);
      setEditor(null);
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <div className="rounded-xl bg-fill px-3 py-1 mb-2">
      <div className="flex items-center gap-2">
        <button
          className="min-h-[44px] text-left flex-1 min-w-0"
          onClick={() => {
            setNote(saved);
            setEditor('setup');
          }}
        >
          <span className="block text-action font-semibold text-subhead truncate">
            {saved ? 'Setup' : 'Save setup'} · {name}
          </span>
          {saved && <span className="text-caption text-ink-2 block break-words">{saved}</span>}
        </button>
        {showBusy && (
          <button
            className="min-h-[44px] text-subhead font-semibold text-action"
            onClick={() => setEditor('busy')}
          >
            Machine taken?
          </button>
        )}
      </div>
      {editor && (
        <Modal isOpen onClose={() => setEditor(null)} title={name} size="sm">
          {editor === 'setup' ? (
            <div className="space-y-3">
              <label className="text-subhead font-semibold block">
                Setup · {gymName || 'No gym selected'}
                <textarea
                  maxLength={240}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="block w-full bg-fill p-3 mt-2 rounded-xl"
                  rows={3}
                  placeholder="Seat 4 · incline 30° · neutral grip"
                />
              </label>
              <p className="text-caption text-ink-2">
                Saved on this device for this exercise and gym. Clear the text to remove it.
              </p>
              {error && <p role="alert">Device storage unavailable.</p>}
              <Button className="w-full" onClick={save}>
                {saved && !note.trim() ? 'Remove setup' : 'Save setup'}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-subhead">Change this workout only. Your program stays the same.</p>
              {canDefer ? (
                <Button
                  className="w-full"
                  onClick={() => {
                    setEditor(null);
                    onDefer();
                  }}
                >
                  Do this last
                </Button>
              ) : (
                <p className="text-caption text-ink-2">
                  Only unstarted, unpaired exercises with work left after them can move.
                </p>
              )}
              <Button
                className="w-full"
                variant="secondary"
                onClick={() => {
                  setEditor(null);
                  onSwap();
                }}
              >
                Swap for today
              </Button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
