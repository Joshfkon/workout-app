import { readImportedEffort } from './importedEffort';
import { weeksCovered } from '@/lib/import/importedVolume';
import { perSetGroupCredits } from './shared/volumeCredit';
import { getSetReps } from './shared/setModality';
import { rirFromFeedback } from './effectiveVolume';
import type { ExerciseType, SetFeedback } from '@/types/schema';

/**
 * Set feedback as an object. The logger stores it with JSON.stringify into a
 * jsonb column, so live sets arrive as a JSON STRING; imports arrive as
 * objects. Reading only objects made every logged set look unrated here.
 */
function feedbackOf(raw: unknown): SetFeedback | null {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === 'object' ? (v as SetFeedback) : null;
}

export interface ReviewSession {
  id: string;
  day: string;
  is_deload: boolean;
  duration_seconds: number | null;
  exercise_blocks: {
    id?: string;
    target_sets?: number;
    exercises: {
      id: string;
      name: string;
      exercise_type: ExerciseType;
      primary_muscle: string;
      secondary_muscles: string[] | null;
      is_bodyweight: boolean;
    } | null;
    set_logs: {
      is_warmup: boolean;
      set_type: string | null;
      weight_kg: number;
      reps: number;
      location_id: string | null;
      feedback: SetFeedback | null;
    }[];
  }[];
}
export interface ReviewData {
  user: string;
  since: string;
  missing: string[];
  sessions: ReviewSession[];
  feedback: {
    session_id: string;
    muscle_group: string;
    soreness_before: number | null;
    workload: number | null;
  }[];
  foodCoverage?: { day: string; status: 'complete' | 'partial' }[];
  food: { logged_at: string; calories: number; protein: number }[];
  sleep: { local_day: string; hours: number }[];
  weights: { logged_at: string; weight: number; unit: string }[];
  measures: {
    logged_at: string;
    waist: number;
    chest: number;
    left_bicep: number;
    right_bicep: number;
    left_thigh: number;
    right_thigh: number;
  }[];
  phases: { start_day: string; end_day: string | null; phase_type: string }[];
  gyms: { id: string; name: string }[];
}

export function shiftDay(day: string, by: number) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
export function monthRange(month: string) {
  const first = month + '-01';
  const next = new Date(first + 'T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth() + 1);
  return [first, shiftDay(next.toISOString().slice(0, 10), -1)];
}
const avg = (ns: number[]) => (ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : null);
const round = (n: number) => Math.round(n * 10) / 10;
export const signed = (n: number) => (n > 0 ? '+' : '') + round(n);
const between = (s: string, start: string, end: string) => s >= start && s <= end;
type Sample = {
  session: string;
  day: string;
  kg: number;
  count: number;
  effort: number | null;
  uncomfortable: boolean;
  imported: boolean;
};
type Lift = { exercise: string; key: string; name: string; group: string; gym: string; samples: Sample[] };
export function collect(data: ReviewData, from: string, to: string) {
  const sessions = data.sessions.filter((s) => between(s.day, from, to));
  const lifts = new Map<string, Lift>();
  const volume = new Map<string, number>();
  let sets = 0;
  for (const session of sessions)
    for (const block of session.exercise_blocks) {
      const ex = block.exercises;
      if (!ex) continue;
      const groups = perSetGroupCredits(ex.primary_muscle, ex.secondary_muscles ?? []);
      const group = perSetGroupCredits(ex.primary_muscle, [])[0]?.group ?? ex.primary_muscle;
      for (const set of block.set_logs) {
        if (set.is_warmup || set.set_type === 'warmup') continue;
        sets++;
        for (const g of groups) volume.set(g.group, (volume.get(g.group) ?? 0) + g.credit);
        const count = getSetReps(set, { exerciseType: ex.exercise_type });
        if (
          session.is_deload ||
          ex.is_bodyweight ||
          (set.set_type ?? 'normal') !== 'normal' ||
          !count ||
          count < 1 ||
          count > 20 ||
          !(set.weight_kg > 0)
        )
          continue;
        const key = JSON.stringify([ex.id, set.location_id]);
        const lift: Lift = lifts.get(key) ?? {
          key,
          exercise: ex.id,
          name: ex.name,
          group,
          gym:
            data.gyms.find((g) => g.id === set.location_id)?.name ??
            (set.location_id ? 'Other gym' : 'Unspecified gym'),
          samples: [],
        };
        const fb = feedbackOf(set.feedback);
        const imported = readImportedEffort(fb);
        // A set logged with the effort chip left on its preset is the
        // lifter's rating ("tap another if the set felt different"); only an
        // untouched motion-sensor estimate is the device's guess, not theirs.
        const effort = imported
          ? imported.rir
          : !fb || fb.rirSource === 'sensor'
            ? null
            : rirFromFeedback(fb);
        lift.samples.push({
          session: session.id,
          day: session.day,
          kg: Number(set.weight_kg),
          count,
          effort: effort != null && effort >= 0 && effort <= 4 ? effort : null,
          uncomfortable: !!fb?.discomfort,
          imported: !!imported,
        });
        lifts.set(key, lift);
      }
    }
  return { sessions, volume, lifts, sets };
}

function byDay<T>(rows: T[], key: (t: T) => string, value: (t: T) => number) {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(key(row), (sums.get(key(row)) ?? 0) + Number(value(row) ?? 0));
  return Array.from(sums.values());
}
export function context(data: ReviewData, from: string, to: string) {
  const marks = new Map(data.foodCoverage?.map((d) => [d.day, d.status]));
  const logged = data.food.filter((r) => between(r.logged_at, from, to));
  const food = logged.filter((r) => marks.get(r.logged_at) !== 'partial');
  const dates = Array.from(new Set(logged.map((r) => r.logged_at)))
    .sort()
    .reverse();
  const days = dates.map((day) => ({
    day,
    status: marks.get(day) ?? 'unconfirmed',
    entries: logged.filter((r) => r.logged_at === day).length,
  }));
  const calories = byDay(
    food,
    (r) => r.logged_at,
    (r) => r.calories,
  );
  const protein = byDay(
    food,
    (r) => r.logged_at,
    (r) => r.protein,
  );
  const sleep = data.sleep
    .filter((r) => between(r.local_day, from, to) && r.hours > 0)
    .map((r) => Number(r.hours));
  const weights = data.weights
    .filter((r) => between(r.logged_at, from, to))
    .map((r) => r.weight / (r.unit.startsWith('lb') ? 2.20462 : 1));
  const measures = data.measures.filter((r) => between(r.logged_at, from, to));
  const measuresList = (
    ['waist', 'chest', 'left_bicep', 'right_bicep', 'left_thigh', 'right_thigh'] as const
  ).flatMap((key) => {
    const series = measures.filter((m) => m[key] > 0);
    if (!series.length) return [];
    const latest = series[series.length - 1];
    return [
      {
        label: key.replace('_', ' '),
        cm: Number(latest[key]),
        day: latest.logged_at,
        delta: series.length > 1 ? round(latest[key] - series[0][key]) : null,
      },
    ];
  });
  return {
    days,
    partialDays: days.filter((d) => d.status === 'partial').length,
    unconfirmed: days.filter((d) => d.status === 'unconfirmed').length,
    foodDays: calories.length,
    calories: avg(calories),
    protein: avg(protein),
    nights: sleep.length,
    hours: avg(sleep),
    weight: weights.at(-1),
    weightDelta: weights.length > 1 ? round(weights[weights.length - 1] - weights[0]) : null,
    measures: measuresList,
    phase: data.phases.find((p) => p.start_day <= to && (!p.end_day || p.end_day >= to))?.phase_type,
  };
}

// Pair identical loads and effort bands. Keep the best result per session so
// adding extra back-off sets cannot depress the mean. Choose the most
// supported pairing without looking at the direction of the result.
function compare(a: Sample[], b: Sample[]) {
  const matches = a.flatMap((p) => {
    if (p.effort == null) return [];
    const best = (sets: Sample[]) => {
      const results = new Map<string, number>();
      for (const s of sets)
        if (s.kg === p.kg && s.effort != null && Math.abs(s.effort - p.effort!) <= 0.5)
          results.set(s.session, Math.max(results.get(s.session) ?? 0, s.count));
      return Array.from(results.values());
    };
    const old = best(a),
      recent = best(b);
    const support = Math.min(old.length, recent.length);
    return support >= 2
      ? [{ kg: p.kg, rir: p.effort, support, delta: round(avg(recent)! - avg(old)!) }]
      : [];
  });
  return matches.sort((a, b) => b.support - a.support || b.kg - a.kg)[0] ?? null;
}

// A changed load is a separate observation. Never pass it to the matched
// rep trend, grades or volume prescriptions.
function explainGap(old: Sample[], recent: Sample[], otherGym: boolean) {
  const rated = recent.filter((s) => s.effort != null);
  if (!rated.length)
    return recent.some((s) => s.imported)
      ? 'Imported sets count toward volume. No usable effort ratings came through. Rate one working set next time.'
      : 'Rate how many reps you had left on a working set next time so this lift can be compared.';
  if (!old.length)
    return otherGym
      ? 'Earlier sets were at a different gym. We keep those histories separate.'
      : 'No earlier working sets here in the previous 28 days. Keep logging this lift.';
  const prior = old.filter((s) => s.effort != null);
  if (!prior.length) return 'Earlier sets have no confirmed effort. Keep rating a repeat set.';
  const sameLoad = rated.some((s) => prior.some((p) => p.kg === s.kg));
  if (!sameLoad) return 'The weight changed. We need the same load to compare reps directly.';
  if (!rated.some((s) => prior.some((p) => p.kg === s.kg && Math.abs(p.effort! - s.effort!) <= 0.5)))
    return 'Effort changed at this weight. Compare sets within half a rep in reserve.';
  return 'Need two comparable sessions in each 28-day window.';
}

function heavierLift(previous: Sample[], recent: Sample[]) {
  const best = previous.filter((p) => p.effort != null && !p.uncomfortable);
  for (const p of recent.slice().sort((a, b) => b.day.localeCompare(a.day) || b.kg - a.kg)) {
    if (p.effort == null || p.uncomfortable) continue;
    const old = best
      .filter((s) => s.count === p.count && s.effort === p.effort)
      .sort((a, b) => b.kg - a.kg)[0];
    if (old && p.kg > old.kg)
      return {
        from: old.kg,
        to: p.kg,
        count: p.count,
        effort: p.effort,
        percent: round((100 * (p.kg - old.kg)) / old.kg),
      };
  }
  return null;
}

export function reviewTraining(data: ReviewData, end: string) {
  const start = shiftDay(end, -27);
  const prior = collect(data, shiftDay(start, -28), shiftDay(start, -1));
  const recent = collect(data, start, end);
  const current = context(data, start, end);
  const before = context(data, shiftDay(start, -28), shiftDay(start, -1));
  const ids = new Set(recent.sessions.filter((s) => !s.is_deload).map((s) => s.id));
  const discomfort = new Set(
    recent.sessions.flatMap((s) =>
      s.exercise_blocks.flatMap((block) =>
        block.exercises && block.set_logs.some((set) => !!feedbackOf(set.feedback)?.discomfort)
          ? perSetGroupCredits(block.exercises.primary_muscle, []).map((c) => c.group)
          : [],
      ),
    ),
  );
  const ratings = data.feedback.filter((f) => ids.has(f.session_id));
  const feedback = (group: string) =>
    ratings.filter((f) => f.muscle_group === group && (f.workload != null || f.soreness_before != null));
  const strain = (group: string) =>
    feedback(group).filter((f) => f.soreness_before === 3 || f.workload === 3).length;
  const weeks = weeksCovered(recent.sessions.map((s) => s.day));
  const ranks = Array.from(recent.lifts.values())
    .map((l) => {
      const old = prior.lifts.get(l.key)?.samples ?? [];
      const matched = compare(old, l.samples);
      const gap = matched
        ? null
        : explainGap(
            old,
            l.samples,
            Array.from(prior.lifts.values()).some((p) => p.exercise === l.exercise && p.key !== l.key),
          );
      const milestone = heavierLift(old, l.samples);
      const imported = [...old, ...l.samples].some((s) => s.imported);
      const flags = l.samples.filter((s) => s.uncomfortable).length;
      const signal = matched ? (matched.delta >= 0.5 ? 1 : matched.delta <= -0.5 ? -1 : 0) : null;
      const score = signal == null ? null : signal - Number(flags > 0) - Number(strain(l.group) >= 2);
      const grade = score == null ? '—' : score > 0 ? 'A' : score === 0 ? 'B' : 'C';
      return {
        ...l,
        matched,
        gap,
        milestone,
        imported,
        flags,
        grade,
        score,
        recoveryFlags: strain(l.group),
      };
    })
    .sort((a, b) => (b.score ?? -99) - (a.score ?? -99));
  const muscles = Array.from(recent.volume)
    .map(([group, count]) => {
      const related = ranks.filter((l) => l.group === group);
      const paired = related.flatMap((l) => (l.matched ? [l.matched] : []));
      const delta = avg(paired.map((p) => p.delta));
      const weekly = round(count / 4),
        previous = round((prior.volume.get(group) ?? 0) / 4);
      const feedbackCount = feedback(group).length;
      const stressed = strain(group);
      const confidence = !paired.length
        ? 'Unmatched'
        : related.some((l) => !l.imported && (l.matched?.support ?? 0) >= 4) && feedbackCount >= 3
          ? 'Higher'
          : 'Limited';
      const caution = related.some((l) => l.flags > 0) || Array.from(discomfort).some((g) => g === group);
      const mixed = paired.some((p) => p.delta >= 0.5) && paired.some((p) => p.delta <= -0.5);
      const recoveryGap =
        data.missing.includes('session muscle feedback') ||
        (feedbackCount > 0 && !feedback(group).some((f) => f.soreness_before != null));
      const lessSleep = current.nights >= 10 && before.nights >= 10 && current.hours! < before.hours! - 0.5;
      const change =
        delta == null || caution || mixed || !previous
          ? 0
          : stressed >= 2 && delta <= -0.5 && weekly >= 2
            ? -1
            : Math.abs(delta) < 0.5 &&
                confidence === 'Higher' &&
                !stressed &&
                !recoveryGap &&
                !lessSleep &&
                current.phase !== 'cut' &&
                !data.missing.includes('training phases') &&
                Math.abs(weekly - previous) <= 1
              ? 1
              : 0;
      const advice = caution
        ? 'Review the logged discomfort before changing work.'
        : delta == null
          ? (related[0]?.gap ?? 'No eligible loaded rep sets for this muscle yet.')
          : mixed
            ? 'Lifts disagree. Review them individually.'
            : change < 0
              ? 'Try one fewer weekly set and check recovery.'
              : change > 0
                ? 'If this muscle is a priority, test one extra weekly set.'
                : delta >= 0.5
                  ? 'Reps improved. Keep your current volume.'
                  : current.phase === 'cut'
                    ? 'Hold steady during your cut. Review repeat lifts and recovery before adding work.'
                    : lessSleep
                      ? 'Your logged sleep fell. Review recovery before adding work.'
                      : 'Hold steady. Review recovery and logging consistency.';
      return {
        group,
        weekly,
        observedWeekly: round(count / weeks),
        weeks,
        previous,
        delta,
        confidence,
        change,
        advice,
        feedbackCount,
        stressed,
        caution,
        paired: paired.length,
      };
    })
    .sort(
      (a, b) =>
        Number(b.caution) - Number(a.caution) ||
        Math.abs(b.change) - Math.abs(a.change) ||
        b.weekly - a.weekly,
    );
  const lead =
    muscles.find((m) => m.caution || m.paired) ??
    muscles.find((m) => ranks.some((l) => l.group === m.group)) ??
    muscles[0];
  return { muscles, ranks, current, before, start, end, lead, weeks };
}

/** Six non-overlapping training blocks. A favorable range is descriptive:
 * only show it when multiple blocks in the same band improved without repeated
 * strain, with feedback actually present. No silent plan changes. */
export function responseHistory(data: ReviewData, end: string) {
  const windows = Array.from({ length: 6 }, (_, i) => reviewTraining(data, shiftDay(end, -28 * i)));
  return windows[0].muscles.map(({ group }) => {
    const past = windows.slice(1).flatMap((w) => {
      const m = w.muscles.find((row) => row.group === group);
      return m ? [{ ...m, end: w.end }] : [];
    });
    const bands = new Map<number, number>();
    for (const m of past)
      if (m.delta != null && m.delta >= 0.5 && m.feedbackCount >= 2 && !m.stressed && !m.caution) {
        const band = 2 * Math.floor(m.weekly / 2);
        bands.set(band, (bands.get(band) ?? 0) + 1);
      }
    const best = Array.from(bands.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])[0];
    return { group, past, best };
  });
}

export function monthlyReview(data: ReviewData, month: string, today: string) {
  const [start, last] = monthRange(month);
  const end = last < today ? last : today;
  const period = collect(data, start, end);
  const previous = collect(data, data.since, shiftDay(start, -1));
  const best = (lift: Lift) => Math.max(...lift.samples.map((p) => p.kg));
  const records = Array.from(period.lifts.values())
    .flatMap((l) => {
      const old = previous.lifts.get(l.key);
      return old && best(l) > best(old)
        ? [{ name: l.name, kg: best(l), gain: round(best(l) - best(old)), gym: l.gym }]
        : [];
    })
    .sort((a, b) => b.gain - a.gain);
  const days = Array.from(new Set(period.sessions.map((s) => s.day))).sort();
  const report = reviewTraining(data, end);
  const tips = report.muscles
    .filter((m) => m.paired || m.caution)
    .slice(0, 3)
    .map((m) => m.group[0].toUpperCase() + m.group.slice(1) + ' · ' + m.advice);
  tips.push(
    'Log comparable working sets with an effort rating.',
    'Record sleep and soreness alongside training.',
    'Use the same pose and lighting for monthly photos.',
  );
  return {
    month,
    start,
    end,
    days,
    records,
    sets: period.sets,
    sessions: period.sessions.length,
    stats: context(data, start, end),
    hours: round(period.sessions.reduce((n, s) => n + (s.duration_seconds ?? 0), 0) / 3600),
    tips: tips.slice(0, 3),
    review: report,
  };
}
