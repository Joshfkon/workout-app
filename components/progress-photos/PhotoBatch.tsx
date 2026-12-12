'use client';
import { useState, useEffect } from 'react';
import { Button, ModalFooter } from '@/components/ui';
import { getLocalDateString } from '@/lib/utils';
import { photoCaptureDate, dateHint, captureDay } from '@/lib/images/photoCaptureDate';
import { downscaleImageToJpeg } from '@/lib/images/downscaleImage';
import { preparePhoto, saveProgressPhoto, isPhoto } from '@/lib/images/saveProgressPhoto';

type Row = {
  digest?: string;
  keepCopy?: boolean;
  file: File;
  day: string;
  source?: string;
  preview?: string;
  error?: string;
  view: string;
  ready: boolean;
};
export function PhotoBatch({
  files,
  user,
  onClose,
  saving,
  setSaving,
  onSaved,
}: {
  files: File[];
  user: string;
  onClose: () => void;
  saving: boolean;
  setSaving: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    files.map((file) => ({ file, day: '', view: '', ready: false })),
  );
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState('');
  const today = getLocalDateString();
  function update(file: File, changes: Partial<Row>) {
    setRows((current) => current.map((r) => (r.file === file ? { ...r, ...changes } : r)));
  }
  useEffect(() => {
    let stopped = false;
    const urls: string[] = [];
    async function read() {
      // One decode at a time so a large selection fits in a mobile WebView.
      for (const file of files) {
        if (stopped) return;
        try {
          if (!isPhoto(file)) throw Error();
          const date = await photoCaptureDate(file, getLocalDateString());
          if (stopped) return;
          const thumb = await downscaleImageToJpeg(file, { maxEdge: 200, maxBytes: 250000 });
          if (stopped) return;
          if (!thumb) throw Error();
          const preview = URL.createObjectURL(thumb);
          urls.push(preview);
          let digest: string | undefined;
          try {
            const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
            digest = Array.from(new Uint8Array(hash)).join('.');
          } catch {
            /* Keep the manual review available on older browsers. */
          }
          if (!stopped)
            update(file, { preview, digest, day: date?.day ?? '', source: date?.source, ready: true });
        } catch {
          if (!stopped)
            update(file, { ready: true, error: 'Cannot open this photo. Remove it and try a JPEG copy.' });
        }
      }
    }
    void read();
    return () => {
      stopped = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [files]);
  const pending = rows.some((r) => !r.ready);
  const duplicate = (r: Row) => !!r.digest && !r.keepCopy && rows.find((x) => x.digest === r.digest) !== r;
  const missing = rows.filter(
    (r) => r.ready && (r.error || duplicate(r) || !captureDay(r.day, today)),
  ).length;
  async function save() {
    if (pending || missing || saving) return;
    setSaving(true);
    setError('');
    try {
      for (const row of rows) {
        await saveProgressPhoto(user, await preparePhoto(row.file), row.day, {
          notes: row.view ? '[' + row.view + ']' : null,
          weight_kg: null,
          body_fat_percent: null,
        });
        setSaved((n) => n + 1);
        setRows((rest) => rest.filter((r) => r !== row));
        onSaved();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Upload interrupted. Only unsaved photos remain below.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-4">
      <p className="text-subhead text-ink-2" role="status">
        {saved > 0 && saved + ' saved. '}
        {rows.length
          ? pending
            ? 'Reading photo dates…'
            : missing
              ? missing === 1
                ? 'One photo needs attention. Check the highlighted photo.'
                : missing + ' photos need attention. Check the highlighted photos.'
              : 'Dates ready. Check each one before saving.'
          : saved
            ? 'Saved photos are on your timeline.'
            : 'No photos selected.'}
      </p>
      {rows.length > 0 && (
        <p className="text-caption text-ink-2">
          Each photo goes on its own date. Add photos individually to include weight, body fat or notes.
        </p>
      )}
      {rows.map((r, i) => (
        <div
          key={files.indexOf(r.file)}
          className={
            'rounded-xl p-3 bg-fill flex gap-3 ' +
            (r.ready && (!captureDay(r.day, today) || r.error) ? 'ring-1 ring-status-warn' : '')
          }
        >
          <div className="w-16 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {r.preview && <img src={r.preview} alt="" className="w-16 h-20 object-contain rounded-lg" />}
            <button
              type="button"
              disabled={saving}
              className="min-h-[44px] text-caption text-action"
              aria-label={'Remove ' + r.file.name}
              onClick={() => setRows((rest) => rest.filter((x) => x !== r))}
            >
              Remove
            </button>
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-caption truncate">{r.file.name}</p>
            {duplicate(r) && (
              <p className="text-caption text-status-warn">
                Duplicate in this batch. Remove it or{' '}
                <button
                  className="text-action underline min-h-[44px]"
                  onClick={() => update(r.file, { keepCopy: true })}
                >
                  keep both
                </button>
                .
              </p>
            )}
            {r.error ? (
              <p className="text-caption text-status-bad">{r.error}</p>
            ) : (
              r.ready && (
                <>
                  <input
                    type="date"
                    aria-label={'Date for photo ' + (i + 1)}
                    disabled={saving}
                    max={today}
                    value={r.day}
                    className="w-full min-w-0 min-h-[44px] bg-card rounded-lg p-2"
                    onChange={(e) => update(r.file, { day: e.target.value })}
                  />
                  <p className="text-caption text-ink-2">
                    {r.source ? dateHint(r.source) : r.day ? 'Date chosen manually.' : dateHint()}
                  </p>
                  <select
                    aria-label={'View for photo ' + (i + 1)}
                    disabled={saving}
                    className="w-full min-h-[44px] bg-card rounded-lg p-2"
                    value={r.view}
                    onChange={(e) => update(r.file, { view: e.target.value })}
                  >
                    <option value="">Auto group later</option>
                    {['Front', 'Side', 'Back', 'Other'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </>
              )
            )}
          </div>
        </div>
      ))}
      {error && (
        <p role="alert" className="text-status-bad">
          {error}
        </p>
      )}
      <ModalFooter>
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          {saved || !rows.length ? 'Done' : 'Cancel'}
        </Button>
        {!!rows.length && (
          <Button disabled={saving || pending || !!missing} onClick={save}>
            {saving ? 'Saving…' : 'Save ' + rows.length + (rows.length === 1 ? ' photo' : ' photos')}
          </Button>
        )}
      </ModalFooter>
    </div>
  );
}
