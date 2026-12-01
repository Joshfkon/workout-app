'use client';

/**
 * Custom Exercise Review Form (Phase 2)
 *
 * Displays AI-completed exercise data for user review and editing.
 * Uses accordion sections to organize the data without overwhelming.
 */

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/Accordion';
import type { CompletedExerciseData, ValidationResult } from '@/lib/exercises/types';
import {
  CONFIDENCE_DISPLAY,
  MUSCLE_GROUP_OPTIONS,
} from '@/lib/exercises/types';
import { validateCompletedExercise } from '@/lib/exercises/exercise-ai-completion';
import { DETAILED_MUSCLE_DISPLAY_NAMES, isDetailedMuscle, type MuscleGroup } from '@/types/schema';
import { muscleDisplayName } from '@/lib/utils';

/** "triceps_lateral" → "Triceps Lateral Head"; never the raw snake_case key. */
const muscleLabel = (m: string): string =>
  isDetailedMuscle(m) ? DETAILED_MUSCLE_DISPLAY_NAMES[m] : muscleDisplayName(m);
import { ConfidenceIndicator } from './ConfidenceIndicator';
import { MuscleSelector } from './MuscleSelector';
import { FormCuesEditor } from './FormCuesEditor';

interface CustomExerciseReviewFormProps {
  data: CompletedExerciseData;
  onSave: (data: CompletedExerciseData) => void;
  onBack: () => void;
  isSaving?: boolean;
}

export function CustomExerciseReviewForm({
  data,
  onSave,
  onBack,
  isSaving = false,
}: CustomExerciseReviewFormProps) {
  const [formData, setFormData] = useState<CompletedExerciseData>(data);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  // Only reveal the technical editing controls when the user asks for them
  // (or when the AI wasn't confident and a look is warranted).
  // Default to collapsed so the primary path is "glance at summary → Save"
  const [showDetails, setShowDetails] = useState(false);

  // Determine which sections to open by default when details are shown
  const defaultOpenSections =
    data.aiConfidence === 'low'
      ? ['muscles', 'movement', 'loading', 'safety', 'hypertrophy', 'form']
      : [];

  useEffect(() => {
    const result = validateCompletedExercise(formData);
    setValidation(result);
  }, [formData]);

  const handleSave = () => {
    if (!validation?.valid) return;
    onSave(formData);
  };

  const updateField = <K extends keyof CompletedExerciseData>(
    field: K,
    value: CompletedExerciseData[K]
  ) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const confidenceInfo = CONFIDENCE_DISPLAY[formData.aiConfidence];

  const cap = (s: string) =>
    s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : s;

  // Plain-language summary of what the AI set up, so the user can confirm at a
  // glance without opening the technical sections.
  const summaryFacts: { label: string; value: string }[] = [
    // The AI's specific muscle (e.g. Triceps Long Head), so a wrong head is
    // visible at a glance instead of hidden behind the group name.
    { label: 'Primary muscle', value: muscleLabel(formData.primaryMuscleDetailed || formData.primaryMuscle) },
    { label: 'Type', value: cap(formData.mechanic) },
    {
      label: 'Rep range',
      value: `${formData.defaultRepRange[0]}–${formData.defaultRepRange[1]} reps`,
    },
    { label: 'Hypertrophy', value: `${formData.hypertrophyScore.tier}-tier` },
    { label: 'Difficulty', value: cap(formData.difficulty) },
  ];

  // Force the details open when there's something the user must fix.
  const hasErrors = (validation?.errors.length ?? 0) > 0;
  const detailsVisible = showDetails || hasErrors;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="text-center">
        <h2 className="text-headline font-semibold text-ink">
          Ready to save
        </h2>
        <p className="text-subhead text-ink-2 mt-1">
          AI completed the exercise details. Review the summary and save, or adjust details if needed.
        </p>
      </div>

      {/* Exercise Name Display */}
      <div className="bg-fill rounded-lg p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-subhead text-ink-2">Exercise name</p>
            <p className="text-headline font-medium text-ink">{formData.name}</p>
          </div>
          <div className="text-right">
            <p className="text-subhead text-ink-2">Equipment</p>
            <p className="text-ink capitalize">{formData.equipment}</p>
          </div>
        </div>
      </div>

      {/* Plain-language summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {summaryFacts.map(({ label, value }) => (
          <div key={label} className="bg-fill/60 rounded-lg px-3 py-2">
            <p className="text-caption text-ink-3">{label}</p>
            <p className="text-subhead font-medium text-ink">{value}</p>
          </div>
        ))}
      </div>

      {/* Fallback disclosure — defaults must never masquerade as an AI
          verdict. When the completion didn't come from the model (offline,
          error, or usage limit), say so and set the expectation that the
          exercise stays queued for a real muscle review. */}
      {formData.aiSource === 'fallback' && (
        <div
          className="bg-status-warn/15 border border-status-warn rounded-lg p-4"
          data-testid="ai-fallback-notice"
        >
          <p className="text-status-warn font-medium">
            AI review didn&apos;t run — these are defaults
          </p>
          <p className="text-subhead text-status-warn/80 mt-1">
            The muscle assignments below were not reviewed. Check the muscles
            section before saving; the exercise will also be flagged for an AI
            review on the Exercises page once it&apos;s available.
          </p>
        </div>
      )}

      {/* Confidence Indicator */}
      <ConfidenceIndicator
        confidence={formData.aiConfidence}
        notes={formData.aiNotes}
      />

      {/* Validation Errors */}
      {validation && validation.errors.length > 0 && (
        <div className="bg-status-bad/15 border border-status-bad rounded-lg p-4">
          <p className="text-status-bad font-medium mb-2">
            Please fix the following errors:
          </p>
          <ul className="list-disc list-inside text-subhead text-status-bad space-y-1">
            {validation.errors.map((error, i) => (
              <li key={i}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Validation Warnings */}
      {validation && validation.warnings.length > 0 && (
        <div className="bg-status-warn/15 border border-status-warn rounded-lg p-4">
          <p className="text-status-warn font-medium mb-2">Suggestions:</p>
          <ul className="list-disc list-inside text-subhead text-status-warn space-y-1">
            {validation.warnings.map((warning, i) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Customize details — hidden by default so the common path is just
          "confirm and save". Power users can open it to edit anything. */}
      <button
        type="button"
        onClick={() => setShowDetails((prev) => !prev)}
        disabled={hasErrors}
        className="w-full flex items-center justify-between rounded-lg border border-sep
          bg-fill/50 px-4 py-3 text-subhead font-medium text-ink
          hover:bg-fill transition-colors disabled:opacity-60 disabled:cursor-default"
      >
        <span>{detailsVisible ? 'Hide advanced details' : 'Adjust advanced details (optional)'}</span>
        <svg
          className={`w-5 h-5 text-ink-2 transition-transform ${detailsVisible ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Accordion Sections */}
      {detailsVisible && (
      <Accordion type="multiple" defaultOpen={defaultOpenSections}>
        {/* Muscles Section */}
        <AccordionItem id="muscles">
          <AccordionTrigger id="muscles">
            <span className="flex items-center gap-2">
              Muscles
              <span className="text-subhead text-ink-3">
                ({formData.secondaryMuscles.length} secondary,{' '}
                {formData.stabilizers.length} stabilizers)
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent id="muscles">
            <div className="space-y-4">
              <div>
                <p className="text-subhead text-ink-2 mb-1">Primary</p>
                <p className="text-ink">
                  {muscleLabel(formData.primaryMuscleDetailed || formData.primaryMuscle)}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-subhead text-ink-2">Secondary muscles</p>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSection(
                        editingSection === 'secondary' ? null : 'secondary'
                      )
                    }
                    className="text-caption text-action"
                  >
                    {editingSection === 'secondary' ? 'Done' : 'Edit'}
                  </button>
                </div>
                {editingSection === 'secondary' ? (
                  <MuscleSelector
                    selected={formData.secondaryMuscles}
                    onChange={(muscles) => updateField('secondaryMuscles', muscles)}
                    exclude={[formData.primaryMuscle]}
                  />
                ) : (
                  <p className="text-ink">
                    {formData.secondaryMuscles.length > 0
                      ? formData.secondaryMuscles
                          .map(muscleLabel)
                          .join(', ')
                      : 'None'}
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-subhead text-ink-2">Stabilizer muscles</p>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSection(
                        editingSection === 'stabilizers' ? null : 'stabilizers'
                      )
                    }
                    className="text-caption text-action"
                  >
                    {editingSection === 'stabilizers' ? 'Done' : 'Edit'}
                  </button>
                </div>
                {editingSection === 'stabilizers' ? (
                  <MuscleSelector
                    selected={formData.stabilizers}
                    onChange={(muscles) => updateField('stabilizers', muscles)}
                    exclude={[formData.primaryMuscle]}
                  />
                ) : (
                  <p className="text-ink">
                    {formData.stabilizers.length > 0
                      ? formData.stabilizers
                          .map(muscleLabel)
                          .join(', ')
                      : 'None'}
                  </p>
                )}
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Movement Properties Section */}
        <AccordionItem id="movement">
          <AccordionTrigger id="movement">Movement properties</AccordionTrigger>
          <AccordionContent id="movement">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-subhead text-ink-2 mb-1">Pattern</p>
                <Select
                  options={[
                    { value: 'horizontal_push', label: 'Horizontal push' },
                    { value: 'horizontal_pull', label: 'Horizontal pull' },
                    { value: 'vertical_push', label: 'Vertical push' },
                    { value: 'vertical_pull', label: 'Vertical pull' },
                    { value: 'hip_hinge', label: 'Hip hinge' },
                    { value: 'squat', label: 'Squat' },
                    { value: 'lunge', label: 'Lunge' },
                    { value: 'knee_flexion', label: 'Knee flexion' },
                    { value: 'elbow_flexion', label: 'Elbow flexion' },
                    { value: 'elbow_extension', label: 'Elbow extension' },
                    { value: 'shoulder_isolation', label: 'Shoulder isolation' },
                    { value: 'calf_raise', label: 'Calf raise' },
                    { value: 'core', label: 'Core' },
                    { value: 'isolation', label: 'Isolation' },
                    { value: 'carry', label: 'Carry' },
                  ]}
                  value={formData.pattern}
                  onChange={(e) => updateField('pattern', e.target.value as any)}
                />
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-1">Mechanic</p>
                <Select
                  options={[
                    { value: 'compound', label: 'Compound' },
                    { value: 'isolation', label: 'Isolation' },
                  ]}
                  value={formData.mechanic}
                  onChange={(e) =>
                    updateField('mechanic', e.target.value as 'compound' | 'isolation')
                  }
                />
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-1">Difficulty</p>
                <Select
                  options={[
                    { value: 'beginner', label: 'Beginner' },
                    { value: 'intermediate', label: 'Intermediate' },
                    { value: 'advanced', label: 'Advanced' },
                  ]}
                  value={formData.difficulty}
                  onChange={(e) => updateField('difficulty', e.target.value as any)}
                />
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-1">Fatigue rating</p>
                <Select
                  options={[
                    { value: '1', label: 'Low (1/3)' },
                    { value: '2', label: 'Medium (2/3)' },
                    { value: '3', label: 'High (3/3)' },
                  ]}
                  value={String(formData.fatigueRating)}
                  onChange={(e) =>
                    updateField('fatigueRating', Number(e.target.value) as 1 | 2 | 3)
                  }
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Loading & Progression Section */}
        <AccordionItem id="loading">
          <AccordionTrigger id="loading">Loading & progression</AccordionTrigger>
          <AccordionContent id="loading">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-subhead text-ink-2 mb-1">Rep range</p>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    value={formData.defaultRepRange[0]}
                    onChange={(e) =>
                      updateField('defaultRepRange', [
                        Number(e.target.value),
                        formData.defaultRepRange[1],
                      ])
                    }
                    className="w-20"
                    min={1}
                    max={50}
                  />
                  <span className="text-ink-2">to</span>
                  <Input
                    type="number"
                    value={formData.defaultRepRange[1]}
                    onChange={(e) =>
                      updateField('defaultRepRange', [
                        formData.defaultRepRange[0],
                        Number(e.target.value),
                      ])
                    }
                    className="w-20"
                    min={1}
                    max={50}
                  />
                </div>
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-1">Default RIR</p>
                <Input
                  type="number"
                  value={formData.defaultRir}
                  onChange={(e) => updateField('defaultRir', Number(e.target.value))}
                  min={0}
                  max={5}
                />
              </div>

              <div className="col-span-2">
                <p className="text-subhead text-ink-2 mb-1">
                  Min Weight Increment (kg)
                </p>
                <Input
                  type="number"
                  value={formData.minWeightIncrementKg}
                  onChange={(e) =>
                    updateField('minWeightIncrementKg', Number(e.target.value))
                  }
                  step={0.5}
                  min={0}
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Safety & Injury Section */}
        <AccordionItem id="safety">
          <AccordionTrigger id="safety">Safety & injury considerations</AccordionTrigger>
          <AccordionContent id="safety">
            <div className="space-y-4">
              <div>
                <p className="text-subhead text-ink-2 mb-1">Spinal loading</p>
                <Select
                  options={[
                    { value: 'none', label: 'None' },
                    { value: 'low', label: 'Low' },
                    { value: 'moderate', label: 'Moderate' },
                    { value: 'high', label: 'High' },
                  ]}
                  value={formData.spinalLoading}
                  onChange={(e) => updateField('spinalLoading', e.target.value as any)}
                />
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-2">Spinal requirements</p>
                <div className="space-y-2">
                  {[
                    { key: 'requiresBackArch', label: 'Requires back arch' },
                    { key: 'requiresSpinalFlexion', label: 'Requires spinal flexion' },
                    { key: 'requiresSpinalExtension', label: 'Requires spinal extension' },
                    { key: 'requiresSpinalRotation', label: 'Requires spinal rotation' },
                  ].map(({ key, label }) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData[key as keyof CompletedExerciseData] as boolean}
                        onChange={(e) =>
                          updateField(key as keyof CompletedExerciseData, e.target.checked as any)
                        }
                        className="w-4 h-4 rounded bg-fill border-sep
                          text-action focus:ring-action"
                      />
                      <span className="text-subhead text-ink-2">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-2">Position stress</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'lowerBack', label: 'Lower Back' },
                    { key: 'upperBack', label: 'Upper Back' },
                    { key: 'shoulders', label: 'Shoulders' },
                    { key: 'knees', label: 'Knees' },
                    { key: 'wrists', label: 'Wrists' },
                    { key: 'elbows', label: 'Elbows' },
                    { key: 'hips', label: 'Hips' },
                    { key: 'neck', label: 'Neck' },
                  ].map(({ key, label }) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.positionStress[key as keyof typeof formData.positionStress] || false}
                        onChange={(e) =>
                          updateField('positionStress', {
                            ...formData.positionStress,
                            [key]: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded bg-fill border-sep
                          text-action focus:ring-action"
                      />
                      <span className="text-subhead text-ink-2">{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-subhead text-ink-2 mb-2">Contraindications</p>
                <div className="flex flex-wrap gap-2">
                  {formData.contraindications.map((c, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-status-bad/15
                        text-status-bad text-subhead rounded"
                    >
                      {c.replace(/_/g, ' ')}
                      <button
                        type="button"
                        onClick={() =>
                          updateField(
                            'contraindications',
                            formData.contraindications.filter((_, idx) => idx !== i)
                          )
                        }
                        className="hover:text-status-bad"
                      >
                        &times;
                      </button>
                    </span>
                  ))}
                </div>
                <Select
                  options={[
                    { value: '', label: 'Add contraindication...' },
                    { value: 'herniated_disc', label: 'Herniated disc' },
                    { value: 'lower_back_strain', label: 'Lower back strain' },
                    { value: 'shoulder_impingement', label: 'Shoulder impingement' },
                    { value: 'rotator_cuff_injury', label: 'Rotator cuff injury' },
                    { value: 'knee_injury', label: 'Knee injury' },
                    { value: 'wrist_injury', label: 'Wrist injury' },
                    { value: 'elbow_injury', label: 'Elbow injury' },
                    { value: 'hip_injury', label: 'Hip injury' },
                    { value: 'neck_injury', label: 'Neck injury' },
                  ]}
                  value=""
                  onChange={(e) => {
                    if (
                      e.target.value &&
                      !formData.contraindications.includes(e.target.value)
                    ) {
                      updateField('contraindications', [
                        ...formData.contraindications,
                        e.target.value,
                      ]);
                    }
                  }}
                  className="mt-2"
                />
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Hypertrophy Rating Section */}
        <AccordionItem id="hypertrophy">
          <AccordionTrigger id="hypertrophy">
            <span className="flex items-center gap-2">
              Hypertrophy rating
              <span
                className={`px-2 py-0.5 text-subhead font-medium rounded ${
                  formData.hypertrophyScore.tier === 'S'
                    ? 'bg-status-ok/15 text-status-ok'
                    : formData.hypertrophyScore.tier === 'A'
                    ? 'bg-action/15 text-action'
                    : 'bg-sep text-ink-2'
                }`}
              >
                {formData.hypertrophyScore.tier}-Tier
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent id="hypertrophy">
            <div className="space-y-4">
              <div>
                <p className="text-subhead text-ink-2 mb-1">Overall tier</p>
                <Select
                  options={[
                    { value: 'S', label: 'S - Best in Class' },
                    { value: 'A', label: 'A - Excellent' },
                    { value: 'B', label: 'B - Good' },
                    { value: 'C', label: 'C - Acceptable' },
                    { value: 'D', label: 'D - Below Average' },
                    { value: 'F', label: 'F - Poor' },
                  ]}
                  value={formData.hypertrophyScore.tier}
                  onChange={(e) =>
                    updateField('hypertrophyScore', {
                      ...formData.hypertrophyScore,
                      tier: e.target.value as any,
                    })
                  }
                />
              </div>

              {[
                { key: 'stretchUnderLoad', label: 'Stretch under load' },
                { key: 'resistanceProfile', label: 'Resistance profile' },
                { key: 'progressionEase', label: 'Progression ease' },
              ].map(({ key, label }) => (
                <div key={key}>
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-subhead text-ink-2">{label}</p>
                    <span className="text-subhead text-ink-2">
                      {formData.hypertrophyScore[key as keyof typeof formData.hypertrophyScore]}/5
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={formData.hypertrophyScore[key as keyof typeof formData.hypertrophyScore]}
                    onChange={(e) =>
                      updateField('hypertrophyScore', {
                        ...formData.hypertrophyScore,
                        [key]: Number(e.target.value),
                      })
                    }
                    className="w-full h-2 bg-sep rounded-lg appearance-none cursor-pointer
                      accent-action"
                  />
                </div>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Form Cues Section */}
        <AccordionItem id="form">
          <AccordionTrigger id="form">
            <span className="flex items-center gap-2">
              Form cues
              <span className="text-subhead text-ink-3">
                ({formData.formCues.length} cues)
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent id="form">
            <FormCuesEditor
              cues={formData.formCues}
              onChange={(cues) => updateField('formCues', cues)}
            />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      )}

      {/* Action Buttons */}
      <div className="flex gap-3 pt-4 border-t border-sep">
        <Button type="button" variant="secondary" onClick={onBack} className="flex-1">
          Back
        </Button>
        <Button
          type="button"
          variant="primary"
          onClick={handleSave}
          isLoading={isSaving}
          disabled={!validation?.valid}
          className="flex-1"
        >
          {isSaving ? 'Saving...' : 'Save exercise'}
        </Button>
      </div>
    </div>
  );
}
