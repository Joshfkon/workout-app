'use client';

import { Button, Modal } from '@/components/ui';
import { ABANDONED_SESSION_THRESHOLD_MINUTES } from '@/lib/workout/constants';

export interface IdleWorkoutPromptProps {
  elapsedTime: string;
  onDismiss: () => void;
  onIncludeBreak: () => void;
  onFinish: () => void;
}

export function IdleWorkoutPrompt({
  elapsedTime, onDismiss, onIncludeBreak, onFinish,
}: IdleWorkoutPromptProps) {
  return (
    <Modal isOpen onClose={onDismiss} title="Workout paused" size="sm">
      <div className="space-y-4" data-testid="idle-workout-prompt">
        <p className="text-subhead text-ink-2">
          After {ABANDONED_SESSION_THRESHOLD_MINUTES} minutes without a set, we paused
          the clock and left the break out of your workout time. Your sets are saved.
        </p>
        <p className="text-title font-semibold tabular-nums text-ink">
          {elapsedTime} <span className="text-subhead text-ink-2">active time</span>
        </p>
        <div className="grid gap-2">
          <Button onClick={onDismiss} variant="primary" data-testid="idle-prompt-keep-going">
            Resume workout
          </Button>
          <Button onClick={onFinish} variant="secondary" data-testid="idle-prompt-finish">
            Finish workout
          </Button>
          <button type="button" onClick={onIncludeBreak} className="py-3 text-subhead text-action">
            Include the break and resume
          </button>
        </div>
      </div>
    </Modal>
  );
}
