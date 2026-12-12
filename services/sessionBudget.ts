export interface BudgetBlock {
  id: string;
  name: string;
  group: string;
  target: number;
  done: number;
  rest: number;
  linked: boolean;
  index: number;
  work: number;
}

/** Keep the first outstanding exercise, ongoing work and linked pairs.
 * Drop later repeats before unique movements. Never borrow rest time. */
export function fitSession(rows: BudgetBlock[], minutes: number, priority: string) {
  const active = rows.filter((b) => b.target > b.done);
  const plan = active.map((b, i) => ({
    ...b,
    keep: b.target,
    floor: b.linked ? b.target : Math.max(b.done, i === 0 || b.group === priority ? 1 : 0),
    rank:
      (b.group === priority ? 100 : 0) +
      (i === 0 ? 60 : 0) +
      (b.done ? 30 : 0) +
      (active.slice(0, i).some((a) => a.group === b.group) ? 0 : 15) -
      i / 100,
  }));
  const seconds = () =>
    plan.reduce(
      (sum, b) => sum + (b.keep > b.done ? (b.done ? 0 : 60) + (b.keep - b.done) * (b.work + b.rest) : 0),
      0,
    );
  const original = seconds();
  while (seconds() > minutes * 60) {
    const next = plan
      .filter((b) => b.keep > b.floor)
      .sort((a, b) => a.rank - (a.keep - a.done) * 3 - (b.rank - (b.keep - b.done) * 3))[0];
    if (!next) break;
    next.keep--;
  }
  const pair = plan.find((b, i) => {
    const next = plan[i + 1];
    return (
      next &&
      !b.linked &&
      !next.linked &&
      b.group !== next.group &&
      b.keep > b.done &&
      next.keep > next.done &&
      b.index + 1 === next.index &&
      [
        ['chest', 'back'],
        ['biceps', 'triceps'],
        ['quads', 'hamstrings'],
        ['calves', 'shoulders'],
      ].some((g) => g.includes(b.group) && g.includes(next.group))
    );
  });
  return {
    original,
    seconds: seconds(),
    plan,
    changes: plan.filter((b) => b.target !== b.keep),
    pair: pair ? [pair, plan[plan.indexOf(pair) + 1]] : null,
  };
}
