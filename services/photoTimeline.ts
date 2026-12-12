import type { ProgressPhoto } from '@/types/schema';
import type { Torso, alignmentStyles } from './photoAlignment';
export type Crop = NonNullable<ReturnType<typeof alignmentStyles>>[number];
export const views = ['Front', 'Side', 'Back', 'Other'] as const;
export type View = (typeof views)[number];
export type TimelineFrame = {
  day: string;
  photos: { id: string; url: string; view: View; crop: Crop }[];
  weight: number | null;
  fat: number | null;
};
export function inferView(poses: { x: number; visibility: number }[][], torso: Torso | null): View {
  if (!torso || poses.length !== 1) return 'Other';
  const p = poses[0];
  const width = ((p[11].x - p[12].x) * torso.aspect) / torso.length;
  if (Math.abs(width) < 0.32) return 'Side';
  // Shoulder order flips for mirrored photos. A saved label always wins.
  return width > 0 ? 'Front' : 'Back';
}
export function photoView(notes: string | null): View | null {
  return views.find((v) => new RegExp('^\\[?' + v + '\\b', 'i').test(notes?.trim() ?? '')) ?? null;
}
export function timeline(
  photos: ProgressPhoto[],
  urls: Record<string, string>,
  labels: Record<string, View>,
  crops: Record<string, Crop>,
  filter: View | 'All' | 'Together',
) {
  const frames: TimelineFrame[] = [];
  for (const photo of photos) {
    const view = labels[photo.id] ?? photoView(photo.notes) ?? 'Other';
    if (!urls[photo.id] || (filter !== 'All' && filter !== 'Together' && filter !== view)) continue;
    const item = { id: photo.id, url: urls[photo.id], view, crop: crops[photo.id] ?? null };
    const last = frames[frames.length - 1];
    if (filter === 'Together' && view === 'Other') continue;
    if (filter === 'Together' && last?.day === photo.photoDate) {
      const existing = last.photos.findIndex((p) => p.view === view);
      if (existing >= 0) last.photos[existing] = item;
      else last.photos.push(item);
      last.photos.sort((a, b) => views.indexOf(a.view) - views.indexOf(b.view));
      last.weight = photo.weightKg ?? last.weight;
      last.fat = photo.bodyFatPercent ?? last.fat;
    } else
      frames.push({
        day: photo.photoDate,
        photos: [item],
        weight: photo.weightKg,
        fat: photo.bodyFatPercent,
      });
  }
  return frames;
}
