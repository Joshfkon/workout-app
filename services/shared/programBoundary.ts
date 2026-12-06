/**
 * Sessions on or after the program start that count as "the new program":
 * when snapshots know their program membership (`fromProgram` set), only
 * the program's own sessions; otherwise every session from the start date.
 * Shared by liftTrends and progressionInsights so both gates agree. Pure.
 */
export function sessionsSinceProgramStart(
  snapshots: Array<{ sessionDate: string; fromProgram?: boolean }>,
  programStart: string
): number {
  const after = snapshots.filter((s) => s.sessionDate >= programStart);
  const known = snapshots.some((s) => s.fromProgram !== undefined);
  return known ? after.filter((s) => s.fromProgram).length : after.length;
}
