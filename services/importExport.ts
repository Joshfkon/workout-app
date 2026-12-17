/**
 * Import/Export Service
 * 
 * Handles importing and exporting data from/to other fitness apps:
 * - Strong App (workout tracking)
 * - LoseIt (food/nutrition tracking)
 */

// ============================================
// TYPES
// ============================================

/** Fetch a fresh builder per page. A stable primary key breaks ties when
 * many meals or workouts share a date. Fail closed on truncated clients. */
/**
 * Read every row of a query, 500 at a time. Paging needs a stable order:
 * `orderKey` defaults to `id`; tables keyed otherwise (food_day_reviews is
 * keyed by user + day) must pass a column that is unique per user.
 */
export async function readImportPages<T = any>(query: () => any, orderKey = 'id'): Promise<T[]> {
  const rows: T[] = [];
  const size = 500;
  for (;;) {
    const q = query();
    const paged = typeof q.range === 'function';
    const { data, error } = await (paged ? q.order(orderKey).range(rows.length, rows.length + size - 1) : q);
    if (error || !Array.isArray(data)) throw error ?? new Error('Incomplete history');
    if (!paged && data.length >= 1000) throw new Error('Pagination required for this history');
    rows.push(...data);
    if (!paged || data.length < size) return rows;
  }
}

export interface StrongWorkoutRow {
  Date: string;
  'Workout Name': string;
  'Exercise Name': string;
  'Set Order': string;
  Weight: string;
  'Weight Unit'?: string;
  Reps: string;
  RPE?: string;
  Distance?: string;
  'Distance Unit'?: string;
  Seconds?: string;
  Notes?: string;
  'Workout Notes'?: string;
  'Workout Duration'?: string;
  Duration?: string; // Alternative column name
}

export interface LoseItFoodRow {
  Date: string;
  Name: string;
  Type: string;
  Quantity: string;
  Units: string;
  Calories: string;
  Fat: string;
  Protein: string;
  Carbohydrates: string;
  'Saturated Fat': string;
  Sugars: string;
  Fiber: string;
  Cholesterol: string;
  Sodium: string;
}

export interface ImportResult {
  success: boolean;
  imported: number;
  skipped: number;
  errors: string[];
  /**
   * Custom exercises the import had to CREATE (unknown names). They carry
   * only name-inferred tags and no stabilizer/safety metadata, so they enter
   * the mandatory muscle-review queue (getIncompleteExercises →
   * IncompleteExercisesPrompt on the Exercises page). The result card tells
   * the user so.
   */
  newExercises?: number;
  /** Workouts already in history (re-import) that were left alone. */
  duplicates?: number;
}

export interface ParsedStrongWorkout {
  date: string;
  workoutName: string;
  exercises: {
    name: string;
    sets: {
      weight: number;
      weightUnit: 'kg' | 'lb';
      reps: number;
      rpe?: number;
      notes?: string;
      isWarmup?: boolean;
    }[];
  }[];
  duration?: number;
  notes?: string;
}

// Strong CSV already separates seconds from repetitions.
export function hasStrongWorkingData(workout: ParsedStrongWorkout) {
  return workout.exercises.some(e=>e.sets.some(({reps})=>reps>0));
}

export interface ParsedLoseItEntry {
  date: string;
  name: string;
  type: 'food' | 'exercise';
  /** LoseIt's Type column (Breakfast/Lunch/Dinner/Snacks) as our meal_type. */
  meal: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  quantity: number;
  units: string;
  calories: number;
  fat: number;
  protein: number;
  carbs: number;
}

// ============================================
// CSV PARSING HELPERS
// ============================================

function parseCSV(csvText: string): Record<string, string>[] {
  const lines = csvText.trim().split('\n');
  if (lines.length < 2) return [];
  
  // Parse header - handle quoted fields
  const header = parseCSVLine(lines[0]);
  
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    if (values.length === header.length) {
      const row: Record<string, string> = {};
      header.forEach((col, idx) => {
        row[col] = values[idx];
      });
      rows.push(row);
    }
  }
  
  return rows;
}

function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  
  return result;
}

// ============================================
// STRONG APP IMPORT
// ============================================

export function parseStrongCSV(csvText: string): ParsedStrongWorkout[] {
  const rawRows = parseCSV(csvText);
  const workouts: Map<string, ParsedStrongWorkout> = new Map();

  for (const rawRow of rawRows) {
    // Flexible column name mapping (Strong exports vary)
    const row: StrongWorkoutRow = {
      Date: rawRow['Date'] || rawRow['date'] || '',
      'Workout Name': rawRow['Workout Name'] || rawRow['workout name'] || rawRow['WorkoutName'] || '',
      'Exercise Name': rawRow['Exercise Name'] || rawRow['exercise name'] || rawRow['ExerciseName'] || '',
      'Set Order': rawRow['Set Order'] || rawRow['set order'] || rawRow['SetOrder'] || '1',
      Weight: rawRow['Weight'] || rawRow['weight'] || '0',
      'Weight Unit': rawRow['Weight Unit'] || rawRow['weight unit'] || rawRow['WeightUnit'] || 'lbs',
      Reps: rawRow['Reps'] || rawRow['reps'] || '0',
      RPE: rawRow['RPE'] || rawRow['rpe'] || '',
      Distance: rawRow['Distance'] || rawRow['distance'] || '',
      Seconds: rawRow['Seconds'] || rawRow['seconds'] || '',
      Notes: rawRow['Notes'] || rawRow['notes'] || '',
      'Workout Notes': rawRow['Workout Notes'] || rawRow['workout notes'] || '',
      Duration: rawRow['Duration'] || rawRow['duration'] || rawRow['Workout Duration'] || '',
    };
    
    // Skip rows without essential data
    if (!row.Date || !row['Exercise Name']) {
      continue;
    }
    
    const dateKey = `${row.Date}_${row['Workout Name']}`;
    
    if (!workouts.has(dateKey)) {
      const durationStr = row.Duration || row['Workout Duration'] || '';
      workouts.set(dateKey, {
        date: row.Date,
        workoutName: row['Workout Name'] || 'Imported Workout',
        exercises: [],
        duration: durationStr ? parseDuration(durationStr) : undefined,
        notes: row['Workout Notes'] || undefined,
      });
    }
    
    const workout = workouts.get(dateKey)!;
    
    // Find or create exercise
    const exerciseName = row['Exercise Name'].trim();
    let exercise = workout.exercises.find(e => e.name === exerciseName);
    if (!exercise) {
      exercise = { name: exerciseName, sets: [] };
      workout.exercises.push(exercise);
    }
    
    // Parse weight - default to lbs if no unit specified
    const weight = parseFloat(row.Weight) || 0;
    const weightUnitRaw = (row['Weight Unit'] || 'lbs').toLowerCase().trim();
    const weightUnit: 'kg' | 'lb' = weightUnitRaw.includes('kg') ? 'kg' : 'lb';
    
    // Parse reps
    const reps = parseInt(row.Reps) || 0;
    
    // Parse RPE (may be empty)
    const rpeVal = row.RPE ? parseFloat(row.RPE) : undefined;
    const rpe = rpeVal && !isNaN(rpeVal) ? rpeVal : undefined;
    
    // Check if this is a warmup set (Strong uses 'W' in Set Order sometimes)
    const isWarmup = row['Set Order']?.toString().toUpperCase().includes('W');
    
    // Only add sets with actual data (reps > 0)
    if (reps > 0 || weight > 0) {
      exercise.sets.push({
        weight,
        weightUnit,
        reps,
        rpe,
        notes: row.Notes || undefined,
        isWarmup,
      });
    }
  }

  return Array.from(workouts.values());
}

function parseDuration(durationStr: string): number {
  // Parse duration like "1h 30m" or "45m" or "1:30:00"
  if (durationStr.includes(':')) {
    const parts = durationStr.split(':').map(Number);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
  }
  
  let seconds = 0;
  const hourMatch = durationStr.match(/(\d+)\s*h/);
  const minMatch = durationStr.match(/(\d+)\s*m/);
  const secMatch = durationStr.match(/(\d+)\s*s/);
  
  if (hourMatch) seconds += parseInt(hourMatch[1]) * 3600;
  if (minMatch) seconds += parseInt(minMatch[1]) * 60;
  if (secMatch) seconds += parseInt(secMatch[1]);
  
  return seconds;
}

// ============================================
// LOSEIT IMPORT
// ============================================

/**
 * The food_log row for one LoseIt entry. food_log has serving_size (TEXT,
 * e.g. "1.5 Cup") and servings (NUMERIC) — no serving_unit column, which the
 * import used to send, so every row was rejected ("0 imported, N skipped").
 * The quantity is folded into serving_size and servings stays 1, since the
 * calories and macros are already the totals for that quantity.
 */
export function loseItFoodLogRow(
  entry: ParsedLoseItEntry,
  userId: string,
  loggedAt: string
): Record<string, unknown> {
  const qty = Number.isFinite(entry.quantity) && entry.quantity > 0 ? entry.quantity : 1;
  return {
    user_id: userId,
    food_name: entry.name,
    calories: Math.round(entry.calories),
    protein: entry.protein,
    carbs: entry.carbs,
    fat: entry.fat,
    serving_size: `${qty} ${entry.units || 'serving'}`,
    servings: 1,
    meal_type: entry.meal ?? 'snack',
    logged_at: loggedAt,
    source: 'loseit_import',
  };
}

/** LoseIt's Type column names the meal ("Breakfast", "Snacks"); anything else is a snack. */
export function loseItMeal(type: string | undefined): ParsedLoseItEntry['meal'] {
  const t = (type ?? '').trim().toLowerCase();
  if (t.startsWith('breakfast')) return 'breakfast';
  if (t.startsWith('lunch')) return 'lunch';
  if (t.startsWith('dinner')) return 'dinner';
  return 'snack';
}

export function parseLoseItCSV(csvText: string): ParsedLoseItEntry[] {
  const rows = parseCSV(csvText) as unknown as LoseItFoodRow[];
  const entries: ParsedLoseItEntry[] = [];
  
  for (const row of rows) {
    // Skip exercise entries, only import food
    if (row.Type?.toLowerCase() === 'exercise') continue;
    
    entries.push({
      date: row.Date,
      name: row.Name,
      type: 'food',
      meal: loseItMeal(row.Type),
      quantity: parseFloat(row.Quantity) || 1,
      units: row.Units || 'serving',
      calories: parseFloat(row.Calories) || 0,
      fat: parseFloat(row.Fat) || 0,
      protein: parseFloat(row.Protein) || 0,
      carbs: parseFloat(row.Carbohydrates) || 0,
    });
  }
  
  return entries;
}

// ============================================
// EXPORT FUNCTIONS
// ============================================

export interface WorkoutExportData {
  date: string;
  workoutName: string;
  exercises: {
    name: string;
    sets: {
      weight: number;
      reps: number;
      rpe?: number;
      isWarmup?: boolean;
    }[];
  }[];
}

export interface NutritionExportData {
  meal?: string;
  date: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  quantity?: number;
  units?: string;
}

function csvTextCell(value: string) {
  const clean = value.replace(/[\r\n]+/g, ' ');
  return /[",]/.test(clean) ? '"' + clean.replace(/"/g, '""') + '"' : clean;
}

export function exportToStrongCSV(workouts: WorkoutExportData[], weightUnit: 'kg' | 'lb' = 'lb'): string {
  const headers = ['Date', 'Workout Name', 'Exercise Name', 'Set Order', 'Weight', 'Weight Unit', 'Reps', 'RPE', 'Distance', 'Distance Unit', 'Seconds', 'Notes', 'Workout Notes', 'Workout Duration'];
  
  const rows: string[] = [headers.join(',')];
  
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      exercise.sets.forEach((set, idx) => {
        const weight = weightUnit === 'lb' ? set.weight * 2.20462 : set.weight;
        rows.push([
          workout.date,
          csvTextCell(workout.workoutName),
          csvTextCell(exercise.name),
          set.isWarmup ? 'W' : String(idx + 1),
          weight.toFixed(1),
          weightUnit === 'lb' ? 'lbs' : 'kgs',
          String(set.reps),
          set.rpe ? String(set.rpe) : '',
          '',
          '',
          '',
          '',
          '',
          '',
        ].join(','));
      });
    }
  }
  
  return rows.join('\n');
}

export function exportToLoseItCSV(entries: NutritionExportData[]): string {
  const headers = ['Date', 'Name', 'Type', 'Quantity', 'Units', 'Calories', 'Fat', 'Protein', 'Carbohydrates', 'Saturated Fat', 'Sugars', 'Fiber', 'Cholesterol', 'Sodium'];
  
  const rows: string[] = [headers.join(',')];
  
  for (const entry of entries) {
    rows.push([
      entry.date,
      csvTextCell(entry.name),
      entry.meal || 'Food',
      String(entry.quantity || 1),
      csvTextCell(entry.units || 'serving'),
      String(Math.round(entry.calories)),
      String(entry.fat.toFixed(1)),
      String(entry.protein.toFixed(1)),
      String(entry.carbs.toFixed(1)),
      '',
      '',
      '',
      '',
      '',
    ].join(','));
  }
  
  return rows.join('\n');
}

// Generic CSV export for our own format
export function exportToGenericCSV(data: Record<string, unknown>[]): string {
  if (data.length === 0) return '';
  
  const headers = Object.keys(data[0]);
  const rows: string[] = [headers.join(',')];
  
  for (const row of data) {
    const values = headers.map(h => {
      const val = row[h];
      if (typeof val === 'string' && (val.includes(',') || val.includes('"'))) {
        return `"${val.replace(/"/g, '""')}"`;
      }
      return String(val ?? '');
    });
    rows.push(values.join(','));
  }
  
  return rows.join('\n');
}

