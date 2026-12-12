import { alignmentStyles, measureTorso } from '../photoAlignment';

function pose(x: number, y: number, lean = 0) {
  const points = Array.from({ length: 33 }, () => ({ x, y, visibility: 1 }));
  for (const i of [23, 24]) points[i] = { x: x + lean, y: y + 0.3, visibility: 1 };
  return points;
}

test('same torso size and center across different crops with no stretching', () => {
  const a = measureTorso([pose(0.3, 0.25)], 0.6)!;
  const b = { ...measureTorso([pose(0.55, 0.35)], 1.1)!, length: 0.4 };
  const styles = alignmentStyles([a, b, null])!;
  [a, b].forEach((t, i) => {
    const s = styles[i]!;
    const h = parseFloat(s.height),
      w = parseFloat(s.width);
    expect(parseFloat(s.left) + t.x * w).toBeCloseTo(50);
    expect(parseFloat(s.top) + t.y * h).toBeCloseTo(45);
    expect((w * 0.75) / h).toBeCloseTo(t.aspect);
    expect(h * t.length).toBeCloseTo(42);
  });
  expect(styles[0]?.backdrop).toBe(true);
  expect(styles[2]).toBeNull();
});

test('rejects poor visibility, excessive tilt, missing and multiple poses', () => {
  const points = pose(0.4, 0.2);
  expect(measureTorso([pose(0.4, 0.2, 0.05)], 1)?.tilt).toBeGreaterThan(0);
  expect(measureTorso([pose(0.4, 0.2, 0.2)], 1)).toBeNull();
  expect(measureTorso([points, points], 1)).toBeNull();
  expect(measureTorso([], 1)).toBeNull();
  points[23].visibility = 0.1;
  expect(measureTorso([points], 1)).toBeNull();
  expect(alignmentStyles([null, measureTorso([pose(0.5, 0.25)], 1)])).toBeNull();
});
