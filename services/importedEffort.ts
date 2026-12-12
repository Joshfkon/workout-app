/** Preserve provenance even when the legacy rpe column requires a default.
 * Do not populate repsInTank or form with guesses on imported sets. */
export function importedEffort(source: 'hevy' | 'strong', rpe?: number, failure = false) {
  const supplied = typeof rpe === 'number' && Number.isFinite(rpe) && rpe >= 1 && rpe <= 10;
  return {
    importedEffort: {
      source,
      rpe: supplied ? rpe : null,
      kind: supplied ? 'reported' : failure ? 'failure' : 'missing',
    },
  };
}

export function readImportedEffort(value: unknown) {
  const stored = (value as ReturnType<typeof importedEffort> | null)?.importedEffort;
  if (!stored || !['strong', 'hevy'].includes(stored.source)) return null;
  const r = stored.rpe;
  return {
    source: stored.source,
    reported: stored.kind === 'reported' ? r : null,
    rir: stored.kind === 'reported' && typeof r === 'number' && r >= 6 && r <= 10 ? 10 - r : null,
  };
}

export function exportEffort(feedback: unknown, fallback: number | undefined) {
  const imported = readImportedEffort(feedback);
  return imported ? (imported.reported ?? undefined) : fallback;
}
