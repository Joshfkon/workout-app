'use client';

import { IconCopy } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { Button, Modal, ModalFooter, SegmentedControl, Toggle } from '@/components/ui';
import { useTextShare } from '@/hooks/useTextShare';
import {
  formatWorkoutShareText,
  type WorkoutShareTextInput,
} from '@/services/workoutShareText';

const FORMAT_KEY = 'hypertrack:workoutShareFormat';
type Format = 'exercises' | 'muscles' | 'musclesIndirect';

interface ShareWorkoutTextProps {
  input: Omit<WorkoutShareTextInput, 'cryptic' | 'groupByMuscle' | 'includeIndirect'>;
}

/**
 * Share the finished workout as a Wordle-style plain-text grid.
 * Native builds get the OS share sheet (Capacitor Share plugin), web gets
 * navigator.share where available, otherwise clipboard + "Copied!".
 */
export function ShareWorkoutText({ input }: ShareWorkoutTextProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [cryptic, setCryptic] = useState(false);
  const [format, setFormat] = useState<Format>('exercises');
  const groupByMuscle = format !== 'exercises';
  const includeIndirect = format === 'musclesIndirect';
  const { share, copied } = useTextShare();

  const open = () => {
    try {
      const value = localStorage.getItem(FORMAT_KEY);
      if (value === 'exercises' || value === 'muscles' || value === 'musclesIndirect') setFormat(value);
    } catch {
      // Sharing still works when device storage is unavailable.
    }
    setIsOpen(true);
  };

  const selectFormat = (next: Format) => {
    setFormat(next);
    try {
      localStorage.setItem(FORMAT_KEY, next);
    } catch {
      // Keep the in-memory selection.
    }
  };

  const shareText = useMemo(
    () => formatWorkoutShareText({ ...input, cryptic, groupByMuscle, includeIndirect }),
    [input, cryptic, groupByMuscle, includeIndirect]
  );

  const handleShare = () => share(shareText);

  return (
    <>
      <Button variant="outline" onClick={open}>
        <IconCopy size={16} className="mr-1.5" aria-hidden="true" />
        Copy summary
      </Button>

      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title="Share workout" size="sm">
        <div className="space-y-4">
          <SegmentedControl<'exercises' | 'muscles'>
            label="Group workout by"
            options={[
              { value: 'exercises', label: 'Exercises' },
              { value: 'muscles', label: 'Muscle groups' },
            ]}
            value={groupByMuscle ? 'muscles' : 'exercises'}
            onChange={(next) => selectFormat(next === 'muscles' && includeIndirect ? 'musclesIndirect' : next)}
          />
          <pre className="whitespace-pre-wrap break-words rounded-lg bg-card p-4 font-mono text-subhead text-ink select-all shadow-card">
            {shareText}
          </pre>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-subhead font-medium text-ink">
                {groupByMuscle ? 'Include indirect sets' : 'Cryptic mode'}
              </p>
              <p className="text-caption text-ink-3">
                {groupByMuscle
                  ? 'Give secondary muscles partial credit. The workout total counts each set once.'
                  : 'Hide exercise names — just flex the grid'}
              </p>
            </div>
            {groupByMuscle ? (
              <Toggle
                label="Include indirect sets"
                checked={includeIndirect}
                onChange={(enabled) => selectFormat(enabled ? 'musclesIndirect' : 'muscles')}
              />
            ) : (
              <Toggle label="Cryptic mode" checked={cryptic} onChange={setCryptic} />
            )}
          </div>
        </div>

        <ModalFooter>
          <Button variant="ghost" onClick={() => setIsOpen(false)}>
            Close
          </Button>
          <Button onClick={handleShare}>{copied ? '✓ Copied!' : 'Share'}</Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
