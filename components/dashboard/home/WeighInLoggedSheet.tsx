'use client';

/**
 * Shown on Home right after a weigh-in is saved: the number in context —
 * change since the previous weigh-in plus the weight trend chart — so a
 * morning weigh-in doesn't vanish into a closed sheet.
 */

import Link from 'next/link';
import { BottomSheet } from '@/components/workout/BottomSheet';
import { WeightGraph } from '@/components/analytics/WeightGraph';
import { formatDate } from '@/lib/utils';
import { weighInChange, type WeighInHistoryEntry } from './weighInChange';

interface WeighInLoggedSheetProps {
  isOpen: boolean;
  onClose: () => void;
  /** Date (YYYY-MM-DD) of the weigh-in just saved. */
  savedDate: string;
  /** Weight history INCLUDING the saved entry. */
  weightHistory: WeighInHistoryEntry[];
  preferredUnit: 'lb' | 'kg';
}

function changeText(delta: number, unit: string, since: string): string {
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
  return `${sign}${Math.abs(delta).toFixed(1)} ${unit} since ${formatDate(since, { year: undefined })}`;
}

export function WeighInLoggedSheet({
  isOpen,
  onClose,
  savedDate,
  weightHistory,
  preferredUnit,
}: WeighInLoggedSheetProps) {
  const change = weighInChange(weightHistory, savedDate, preferredUnit);

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title="Weight logged">
      <div className="space-y-4">
        {change && (
          <div>
            <p className="text-title2 font-semibold text-ink" data-testid="weigh-in-logged-weight">
              {change.weight.toFixed(1)} {preferredUnit}
            </p>
            <p className="text-subhead text-ink-2" data-testid="weigh-in-logged-change">
              {change.previous && change.delta != null
                ? changeText(change.delta, preferredUnit, change.previous.date)
                : 'No earlier weigh-in in the last 90 days to compare with.'}
            </p>
          </div>
        )}

        <WeightGraph weightHistory={weightHistory} preferredUnit={preferredUnit} />

        <div className="flex gap-2">
          <Link
            href="/dashboard/analytics?tab=body"
            className="flex-1 py-2.5 rounded-lg bg-fill border border-sep text-ink text-subhead font-medium text-center"
          >
            Body trends
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-lg bg-action text-on-action text-subhead font-medium"
          >
            Done
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
