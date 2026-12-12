'use client';
import { useState } from 'react';
import { createUntypedClient } from '@/lib/supabase/client';
import { photoView, views } from '@/services/photoTimeline';
import { captureDay } from '@/lib/images/photoCaptureDate';
import { getLocalDateString } from '@/lib/utils';
import { Button } from '@/components/ui';
import type { ProgressPhoto } from '@/types/schema';

export function EditPhoto({ photo, saved }: { photo: ProgressPhoto; saved: () => void }) {
  const [day, setDay] = useState(photo.photoDate);
  const [pose, setPose] = useState(photoView(photo.notes) ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const today = getLocalDateString();
  async function update() {
    if (saving || !captureDay(day, today)) return;
    setSaving(true);
    setError(false);
    const text = photo.notes?.replace(/^\s*\[(front|back|side|other)\]\s*/i, '') ?? '';
    const notes = [pose ? '[' + pose + ']' : '', text].filter(Boolean).join(' ') || null;
    try {
      const { data, error } = await createUntypedClient()
        .from('progress_photos')
        .update({ photo_date: day, notes })
        .eq('user_id', photo.userId)
        .eq('id', photo.id)
        .select('id')
        .single();
      if (error || !data) throw Error();
      try {
        const key = 'hypertrack.views.v1.' + photo.userId;
        const labels = JSON.parse(localStorage.getItem(key) ?? '{}');
        delete labels[photo.id];
        localStorage.setItem(key, JSON.stringify(labels));
      } catch {}
      saved();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <details className="bg-fill rounded-xl p-3 space-y-2">
      <summary className="cursor-pointer font-semibold text-action py-1">Edit date & pose</summary>
      <label className="block text-subhead">
        Date taken
        <input
          type="date"
          className="w-full p-3 rounded-xl bg-card"
          max={today}
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      </label>
      <label className="block text-subhead">
        Pose
        <select
          className="w-full p-3 rounded-xl bg-card"
          value={pose}
          onChange={(e) => setPose(e.target.value)}
        >
          <option value="">Unlabeled</option>
          {views.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      {error && <p role="alert">Could not update this photo.</p>}
      <Button disabled={saving || !captureDay(day, today)} onClick={update}>
        Save changes
      </Button>
    </details>
  );
}
