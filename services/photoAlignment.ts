/** Image coordinates normalized to the input, before object-fit or cropping. */
interface Point {
  x: number;
  y: number;
  visibility: number;
}
export interface Torso {
  x: number;
  y: number;
  aspect: number;
  length: number; // units of image height
  tilt: number; // radians
  points: Record<number, { x: number; y: number }>;
}

/** MediaPipe shoulders 11/12 and hips 23/24. Distance down the torso is
 * much less dependent on muscularity and arm position than shoulder width.
 * Skip group shots, partial bodies and pronounced bends. */
export function measureTorso(poses: Point[][], aspect: number): Torso | null {
  if (poses.length !== 1 || !Number.isFinite(aspect) || aspect <= 0) return null;
  const [a, b, c, d] = [11, 12, 23, 24].map((i) => poses[0][i]);
  if (![a, b, c, d].every((p) => p && p.visibility >= 0.65 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1))
    return null;

  const dx = ((c.x + d.x - a.x - b.x) * aspect) / 2;
  const dy = (c.y + d.y - a.y - b.y) / 2;
  const length = Math.hypot(dx, dy);
  const tilt = Math.atan2(dx, dy);
  if (length < 0.12 || length > 0.65 || Math.abs(tilt) > Math.PI / 12) return null;
  return {
    x: (a.x + b.x + c.x + d.x) / 4,
    y: (a.y + b.y + c.y + d.y) / 4,
    aspect,
    length,
    tilt,
    points: Object.fromEntries(
      [0, 11, 12, 23, 24, 25, 26].flatMap((i) => {
        const p = poses[0][i];
        return p && p.visibility >= 0.65 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1
          ? [[i, { x: p.x, y: p.y }]]
          : [];
      }),
    ),
  };
}

// Project each viewport corner back through the rotation to find
// the smallest zoom that fills the frame for this shot.
function coverLength(t: Torso) {
  const cos = Math.cos(t.tilt),
    sin = Math.sin(t.tilt);
  let zoom = 0;
  for (const x of [-0.375, 0.375])
    for (const y of [-0.45, 0.55]) {
      const u = x * cos + y * sin,
        v = -x * sin + y * cos;
      zoom = Math.max(
        zoom,
        Math.abs(u) / (t.aspect * (u < 0 ? t.x : 1 - t.x)),
        Math.abs(v) / (v < 0 ? t.y : 1 - t.y),
      );
    }
  return zoom * t.length * 1.005;
}

export function alignmentStyles(measurements: (Torso | null)[]) {
  const valid = measurements.filter((t): t is Torso => !!t);
  if (valid.length < 2) return null;
  // Don't let a single close-up crop the head out of every shot. Fill
  // remaining margins from a softened copy of the affected shot.
  // Reserve headroom when the nose is visible above the shoulders.
  const headroom = valid.map((t) => {
    const nose = t.points[0];
    if (!nose) return 0.42;
    const rise =
      ((t.y - nose.y) * Math.cos(t.tilt) + (t.x - nose.x) * t.aspect * Math.sin(t.tilt)) / t.length;
    return rise > 0.5 ? Math.max(0.32, 0.45 / (rise + 0.36)) : 0.42;
  });
  const target = Math.min(0.42, ...headroom, Math.max(0.28, ...valid.map(coverLength)));
  return measurements.map((t) => {
    if (!t) return null;
    const height = target / t.length;
    const width = (height * t.aspect) / 0.75;
    const points = Object.fromEntries(
      Object.entries(t.points).map(([key, p]) => {
        const x = (p.x - t.x) * width * 0.75,
          y = (p.y - t.y) * height;
        const cos = Math.cos(t.tilt),
          sin = Math.sin(t.tilt);
        return [key, { x: 0.5 + (x * cos - y * sin) / 0.75, y: 0.45 + x * sin + y * cos }];
      }),
    );
    return {
      points,
      backdrop: coverLength(t) > target,
      width: width * 100 + '%',
      height: height * 100 + '%',
      left: (0.5 - t.x * width) * 100 + '%',
      top: (0.45 - t.y * height) * 100 + '%',
      transformOrigin: t.x * 100 + '% ' + t.y * 100 + '%',
      transform: 'rotate(' + t.tilt + 'rad)',
    };
  });
}
