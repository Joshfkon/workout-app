/**
 * The one way a stored muscle key reaches the screen: the app's display name
 * for standard volume muscles ("front_delts" → "Front Delts",
 * "triceps_lat_med" → "Triceps Lateral/Medial"), then the detailed taxonomy
 * ("triceps_lateral" → "Triceps (Lateral Head)"), then a title-cased
 * fallback. Never the raw snake_case key ("Front_delts").
 */

import {
  DETAILED_MUSCLE_DISPLAY_NAMES,
  STANDARD_MUSCLE_DISPLAY_NAMES,
  isDetailedMuscle,
  isStandardMuscle,
} from '@/types/schema';
import { muscleDisplayName } from '@/lib/utils';

export function muscleLabel(muscle: string | null | undefined): string {
  if (!muscle) return '';
  const key = muscle.trim().toLowerCase();
  if (isStandardMuscle(key)) return STANDARD_MUSCLE_DISPLAY_NAMES[key];
  if (isDetailedMuscle(key)) return DETAILED_MUSCLE_DISPLAY_NAMES[key];
  return muscleDisplayName(key);
}
