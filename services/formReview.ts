export type LiftKind = 'Squat' | 'Push-up' | 'Curl';
type Point = { x: number; y: number; visibility: number };
export type AngleSample = { time: number; left: number | null; right: number | null };
export interface VideoRep {
  start: number;
  end: number;
  bottom: number;
  arc: number;
  lower: number;
  lift: number;
  difference: number | null;
}
function angle(a: Point, b: Point, c: Point, aspect: number) {
  if (![a, b, c].every((p) => p && p.visibility >= 0.7 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1))
    return null;
  const x = (a.x - b.x) * aspect,
    y = a.y - b.y,
    u = (c.x - b.x) * aspect,
    v = c.y - b.y;
  const len = Math.hypot(x, y),
    other = Math.hypot(u, v);
  if (Math.min(len, other) < 0.055) return null;
  return (Math.acos(Math.min(1, Math.max(-1, (x * u + y * v) / (len * other)))) * 180) / Math.PI;
}
export function sampleAngles(poses: Point[][], aspect: number, kind: LiftKind, time: number): AngleSample {
  const p = poses.length === 1 ? poses[0] : [];
  const i = kind === 'Squat' ? 23 : 11;
  return {
    time,
    left: angle(p[i], p[i + 2], p[i + 4], aspect),
    right: angle(p[i + 1], p[i + 3], p[i + 5], aspect),
  };
}
export function analyzeReps(samples: AngleSample[], kind: LiftKind) {
  const count = (k: 'left' | 'right') => samples.filter((p) => p[k] != null).length;
  // Fix one side for the entire clip. Never bridge a gap in tracking.
  const side = count('left') >= count('right') ? 'left' : 'right';
  const coverage = count(side) / Math.max(1, samples.length);
  const reps: VideoRep[] = [];
  let start: AngleSample | null = null,
    peak: AngleSample | null = null,
    previous: AngleSample | null = null;
  const high = kind === 'Squat' ? 155 : 145,
    low = kind === 'Curl' ? 85 : 115;
  for (const s of samples) {
    const a = s[side];
    if (a == null) continue;
    if (previous && s.time - previous.time > 0.38) {
      start = null;
      peak = null;
    }
    previous = s;
    if (a >= high) {
      if (start && peak && peak[side]! <= low && s.time - start.time >= 0.45 && s.time - start.time <= 15) {
        const down = peak.time - start.time,
          up = s.time - peak.time;
        const difference =
          peak.left != null && peak.right != null ? Math.round(Math.abs(peak.left - peak.right)) : null;
        if (down >= 0.2 && up >= 0.2)
          reps.push({
            start: start.time,
            end: s.time,
            bottom: Math.round(peak[side]!),
            arc: Math.round(Math.max(a, start[side]!) - peak[side]!),
            difference,
            lower: kind === 'Curl' ? up : down,
            lift: kind === 'Curl' ? down : up,
          });
      }
      start = s;
      peak = null;
    } else if (start && (!peak || a < peak[side]!)) peak = s;
  }
  const complete = coverage >= 0.65 ? reps : [];
  const arcs = complete.map((r) => r.arc);
  const last = complete[complete.length - 1];
  return {
    cycles: complete,
    coverage,
    side,
    spread: complete.length >= 2 ? Math.max(...arcs) - Math.min(...arcs) : null,
    slowdown: complete.length >= 3 ? last.lift - complete[0].lift : null,
    arcChange: complete.length >= 3 ? last.arc - complete[0].arc : null,
  };
}
