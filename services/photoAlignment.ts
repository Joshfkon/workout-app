/** Image coordinates normalized to the input, before object-fit or cropping. */
interface Point { x: number; y: number; visibility: number }
export interface Torso {
  x: number;
  y: number;
  aspect: number;
  length: number; // units of image height
  tilt: number; // radians
}

/** MediaPipe shoulders 11/12 and hips 23/24. Distance down the torso is
 * much less dependent on muscularity and arm position than shoulder width.
 * Skip group shots, partial bodies and pronounced bends. */
export function measureTorso(poses: Point[][], aspect: number): Torso | null {
  if (poses.length !== 1 || !Number.isFinite(aspect) || aspect <= 0) return null;
  const [a, b, c, d] = [11, 12, 23, 24].map(i => poses[0][i]);
  if (![a, b, c, d].every(p => p && p.visibility >= 0.65 &&
    p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1)) return null;

  const dx = (c.x + d.x - a.x - b.x) * aspect / 2;
  const dy = (c.y + d.y - a.y - b.y) / 2;
  const length = Math.hypot(dx, dy);
  const tilt = Math.atan2(dx, dy);
  if (length < 0.12 || length > 0.65 || Math.abs(tilt) > Math.PI / 12) return null;
  return { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4,
    aspect, length, tilt };
}

/** A shared crop for a 3:4 viewport. CSS rotates about the torso midpoint
 * after a uniform resize. Never stretch width independently or warp pixels. */
export function alignmentStyles(measurements: (Torso | null)[]) {
  const lengths = measurements.flatMap(t => t ? [t.length] : []).sort((a, b) => a - b);
  if (lengths.length < 2) return null;
  const middle = Math.floor(lengths.length / 2);
  const median = (lengths[middle] + lengths[lengths.length - 1 - middle]) / 2;
  const target = Math.min(0.38, Math.max(0.24, median));
  return measurements.map(t => {
    if (!t) return null;
    const height = target / t.length;
    const width = height * t.aspect / 0.75;
    return {
      width: width * 100 + '%',
      height: height * 100 + '%',
      left: (0.5 - t.x * width) * 100 + '%',
      top: (0.45 - t.y * height) * 100 + '%',
      transformOrigin: t.x * 100 + '% ' + t.y * 100 + '%',
      transform: 'rotate(' + t.tilt + 'rad)',
    };
  });
}
