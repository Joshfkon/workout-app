import { createUntypedClient } from '@/lib/supabase/client';
import { downscaleImageToJpeg } from './downscaleImage';
import { captureDay } from './photoCaptureDate';
import { getLocalDateString } from '@/lib/utils';

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
export function isPhoto(file: File) {
  return photoTypes.includes(file.type) || (!file.type && /\.(heic|heif|jpe?g|png|webp)$/i.test(file.name));
}

// Read metadata from the original first. Canvas encoding keeps GPS and other
// original metadata out of the uploaded copy.
export async function preparePhoto(file: File) {
  const maxBytes = 10 * 1024 * 1024;
  const jpeg = await downscaleImageToJpeg(file, {
    maxEdge: file.size > maxBytes ? 2048 : 4096,
    maxBytes,
    quality: 0.94,
  });
  if (!jpeg) throw new Error('This device could not prepare the photo. Try exporting it as a JPEG.');
  return jpeg;
}

export async function saveProgressPhoto(
  user: string,
  photo: File,
  day: string,
  fields: { weight_kg: number | null; body_fat_percent: number | null; notes: string | null },
) {
  if (!day || captureDay(day, getLocalDateString()) !== day)
    throw new Error('Choose a valid date up to today.');
  const supabase = createUntypedClient();
  const path = user + '/' + crypto.randomUUID() + '.jpg';
  const bucket = supabase.storage.from('progress-photos');
  const { error: uploadError } = await bucket.upload(path, photo, { cacheControl: '3600', upsert: false });
  if (uploadError) throw uploadError;
  const { error } = await supabase
    .from('progress_photos')
    .insert({ user_id: user, photo_date: day, photo_url: path, ...fields });
  if (error) {
    await bucket.remove([path]);
    throw error;
  }
}
