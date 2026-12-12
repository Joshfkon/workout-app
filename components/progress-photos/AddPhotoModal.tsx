'use client';

/**
 * Add Progress Photo modal: file picker with automatic compression of
 * oversized images, ghost-overlay camera capture, and weight prefill from
 * the bodyweight log.
 */

import { useState, useEffect, useRef } from 'react';
import { Button, Input, Modal, ModalFooter } from '@/components/ui';
import { createUntypedClient } from '@/lib/supabase/client';
import { getLocalDateString, kgToLbs, lbsToKg, inputWeightToKg } from '@/lib/utils';
import { photoCaptureDate, dateHint, captureDay } from '@/lib/images/photoCaptureDate';
import { photoTypes, preparePhoto, saveProgressPhoto, isPhoto } from '@/lib/images/saveProgressPhoto';
import { PhotoBatch } from './PhotoBatch';
import { GhostCameraCapture } from '@/components/progress-photos/GhostCameraCapture';

export function AddPhotoModal({
  isOpen,
  onClose,
  userId,
  units,
  weightUnit,
  ghostUrl,
  onAdded,
}: {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  units: 'kg' | 'lb';
  weightUnit: string;
  /** Signed URL of the most recent photo, used as the camera ghost overlay. */
  ghostUrl?: string;
  onAdded: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [batch, setBatch] = useState<File[]>([]);
  const batchSaved = useRef(false);
  const [source, setSource] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [photoDate, setPhotoDate] = useState(getLocalDateString());
  const [weightDisplay, setWeightDisplay] = useState('');
  const [bodyFatPercent, setBodyFatPercent] = useState('');
  const [view, setView] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  // Let people choose their library without requesting camera access.
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  // Tracks whether the user typed a weight, so the prefill never overwrites it.
  const weightTouchedRef = useRef(false);
  // Invalidates in-flight compression when the modal closes or a newer file
  // is chosen, so a stale result can't write itself back into state.
  const acceptGenerationRef = useRef(0);
  // Track whether weight prefill has been shown to user for confirmation
  const [showWeightPrefillNotice, setShowWeightPrefillNotice] = useState(false);

  // Prefill the weight field from the bodyweight log nearest (at or before)
  // the chosen photo date, and show a notice when a prefill happens.
  useEffect(() => {
    if (!isOpen || weightTouchedRef.current || batch.length) return;
    setWeightDisplay('');
    setShowWeightPrefillNotice(false);
    if (!captureDay(photoDate, getLocalDateString())) return;
    let cancelled = false;
    async function prefill() {
      const supabase = createUntypedClient();
      const { data } = await supabase
        .from('weight_log')
        .select('weight, unit, logged_at')
        .eq('user_id', userId)
        .lte('logged_at', photoDate)
        .order('logged_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled || weightTouchedRef.current) return;
      if (!data) {
        // No log at or before this date — clear any earlier auto-prefill so
        // the photo can't be saved with a weight measured after its date.
        setWeightDisplay('');
        setShowWeightPrefillNotice(false);
        return;
      }
      const rowUnit: 'kg' | 'lb' = data.unit === 'kg' ? 'kg' : 'lb';
      let display = data.weight as number;
      if (rowUnit !== units) {
        display = units === 'lb' ? kgToLbs(display) : lbsToKg(display);
      }
      setWeightDisplay(display.toFixed(1));
      setShowWeightPrefillNotice(true);
    }
    prefill();
    return () => {
      cancelled = true;
    };
  }, [isOpen, photoDate, userId, units, batch, file]);

  const resetForm = () => {
    setFile(null);
    setPreviewUrl(null);
    setPhotoDate(getLocalDateString());
    setWeightDisplay('');
    setBodyFatPercent('');
    setNotes('');
    setView('');
    setError(null);
    weightTouchedRef.current = false;
    setShowWeightPrefillNotice(false);
    setIsCameraOpen(false);
    setBatch([]);
    setSource('');
  };
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleClose = () => {
    if (isSaving) return;
    acceptGenerationRef.current += 1;
    setIsCompressing(false);
    setIsCameraOpen(false);
    resetForm();
    if (batchSaved.current) {
      batchSaved.current = false;
      onAdded();
    } else onClose();
  };

  const acceptFile = async (selected: File, camera = false) => {
    const generation = ++acceptGenerationRef.current;
    setError(null);
    setIsCompressing(true);
    try {
      if (!isPhoto(selected)) throw Error('Choose a JPEG, PNG, WebP or supported HEIC photo.');
      const today = getLocalDateString();
      const taken = camera ? { day: today, source: 'live' } : await photoCaptureDate(selected, today);
      if (generation !== acceptGenerationRef.current) return;
      const jpeg = await preparePhoto(selected);
      if (generation !== acceptGenerationRef.current) return;
      weightTouchedRef.current = false;
      setWeightDisplay('');
      setShowWeightPrefillNotice(false);
      setSource(taken?.source ?? '');
      setPhotoDate(taken?.day ?? '');
      setFile(jpeg);
    } catch (err) {
      if (generation === acceptGenerationRef.current)
        setError(err instanceof Error ? err.message : 'Could not read this photo.');
    } finally {
      if (generation === acceptGenerationRef.current) setIsCompressing(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length > 1) {
      acceptGenerationRef.current++;
      setBatch(files);
      setFile(null);
      setPreviewUrl(null);
    } else if (files.length) void acceptFile(files[0]);
  };
  const handleCameraCapture = (captured: File) => {
    setIsCameraOpen(false);
    void acceptFile(captured, true);
  };

  const handleSave = async () => {
    if (!file) {
      setError('Choose a photo first.');
      return;
    }
    if (isSaving || isCompressing) return;
    if (!captureDay(photoDate, getLocalDateString())) {
      setError('Pick the date the photo was taken.');
      return;
    }
    const bf = bodyFatPercent.trim() === '' ? null : parseFloat(bodyFatPercent);
    if (bf !== null && (isNaN(bf) || bf < 0 || bf > 100)) {
      setError('Body fat must be between 0 and 100.');
      return;
    }
    let weightKg: number | null = null;
    if (weightDisplay.trim() !== '') {
      const parsed = parseFloat(weightDisplay);
      if (isNaN(parsed) || parsed <= 0) {
        setError('Weight must be a positive number.');
        return;
      }
      weightKg = inputWeightToKg(parsed, units);
    }

    setIsSaving(true);
    setError(null);
    try {
      await saveProgressPhoto(userId, file, photoDate, {
        weight_kg: weightKg,
        body_fat_percent: bf,
        notes: [view && '[' + view + ']', notes.trim()].filter(Boolean).join(' ') || null,
      });
      resetForm();
      onAdded();
    } catch (err) {
      console.error('Failed to add progress photo:', err);
      setError(err instanceof Error ? err.message : 'Failed to save the photo. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Add progress photo" size="md">
      {batch.length ? (
        <PhotoBatch
          files={batch}
          saving={isSaving}
          setSaving={setIsSaving}
          user={userId}
          onClose={handleClose}
          onSaved={() => {
            batchSaved.current = true;
          }}
        />
      ) : (
        <div className="space-y-4">
          {/* Pose guidance banner */}
          {!file && (
            <div className="rounded-lg bg-action/10 border border-action/20 p-3">
              <p className="text-caption font-medium text-action mb-1">Tips for consistent photos</p>
              <ul className="text-caption text-ink-2 space-y-0.5 list-disc list-inside">
                <li>Same lighting, time of day, and location each time</li>
                <li>Take front, side, and back poses (separate photos)</li>
                <li>Stand at the same distance from camera</li>
                <li>Relax your body — no flexing or sucking in</li>
              </ul>
            </div>
          )}

          {/* Photo picker */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={photoTypes.join(',') + ',.heic,.heif'}
            onChange={handleFileSelect}
            className="hidden"
          />
          {isCameraOpen && (
            <GhostCameraCapture
              ghostUrl={ghostUrl}
              onCapture={handleCameraCapture}
              onCancel={() => setIsCameraOpen(false)}
            />
          )}
          {!isCameraOpen && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isCompressing || isSaving}
              className="w-full rounded-lg border-2 border-dashed border-sep hover:border-action transition-colors overflow-hidden"
            >
              {isCompressing ? (
                <div className="py-10 flex flex-col items-center gap-2 text-ink-2">
                  <div className="w-6 h-6 border-2 border-sep border-t-transparent rounded-full animate-spin" />
                  <span className="text-body">Optimizing photo…</span>
                </div>
              ) : previewUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={previewUrl}
                  alt="Selected progress photo"
                  className="max-h-72 w-full object-contain bg-card"
                />
              ) : (
                <div className="py-10 flex flex-col items-center gap-2 text-ink-2">
                  <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                  <span className="text-body">Choose one or more photos</span>
                  <span className="text-caption text-ink-3">
                    Dates are read on this device. JPEG, PNG, WebP and supported HEIC photos.
                  </span>
                </div>
              )}
            </button>
          )}
          {!isCameraOpen && !previewUrl && (
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => setIsCameraOpen(true)}
              disabled={isCompressing || isSaving}
            >
              Take Photo{ghostUrl ? ' (with pose overlay)' : ''}
            </Button>
          )}

          <Input
            label="Date taken"
            disabled={isSaving || isCompressing}
            type="date"
            value={photoDate}
            max={getLocalDateString()}
            onChange={(e) => setPhotoDate(e.target.value)}
          />
          {file && source !== 'live' && (
            <div className="text-subhead text-ink-2" role="status">
              {source ? dateHint(source) : photoDate ? 'Date chosen manually.' : dateHint()}
              {!photoDate && (
                <button
                  type="button"
                  className="ml-2 text-action min-h-[44px]"
                  onClick={() => setPhotoDate(getLocalDateString())}
                >
                  Use today
                </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Input
                label={`Weight (${weightUnit})`}
                type="number"
                inputMode="decimal"
                placeholder="Optional"
                value={weightDisplay}
                onChange={(e) => {
                  weightTouchedRef.current = true;
                  setWeightDisplay(e.target.value);
                  setShowWeightPrefillNotice(false);
                }}
              />
              {showWeightPrefillNotice && weightDisplay && (
                <p className="text-caption text-ink-2 mt-1">✓ Auto-filled from your log</p>
              )}
            </div>
            <Input
              label="Body fat %"
              type="number"
              inputMode="decimal"
              placeholder="Optional"
              value={bodyFatPercent}
              onChange={(e) => setBodyFatPercent(e.target.value)}
            />
          </div>
          <label className="block text-subhead font-semibold">
            Photo view
            <select
              className="block w-full rounded-xl bg-fill p-3 mt-1"
              value={view}
              onChange={(e) => setView(e.target.value)}
            >
              <option value="">Let AI group it later</option>
              {['Front', 'Side', 'Back', 'Other'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <Input
            label="Notes"
            placeholder="Lighting, pose, phase… (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          {error && <p className="text-body text-status-bad">{error}</p>}

          <ModalFooter>
            <Button variant="secondary" onClick={handleClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              disabled={isSaving || isCompressing || !file || !captureDay(photoDate, getLocalDateString())}
            >
              {isSaving ? 'Saving…' : 'Save photo'}
            </Button>
          </ModalFooter>
        </div>
      )}
    </Modal>
  );
}
