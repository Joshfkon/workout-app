#!/usr/bin/env node
/**
 * Generates import files that fill a demo account (App Review, App Store
 * screenshots) with a believable month of training and eating, through the
 * app's own importers. Nothing touches the database directly.
 *
 *   node scripts/demo/generate-demo-imports.mjs [outDir]
 *
 * Writes, dated relative to today:
 *   hevy-demo.csv    4 weeks of an upper/lower split plus a short arms day, 5 days a week, ending
 *                    yesterday, with steady progression. Every exercise uses
 *                    a Hevy name the importer matches to the library, and
 *                    each muscle's weekly sets land inside its MEV–MRV range.
 *   loseit-demo.csv  3 weeks of meals (breakfast, lunch, dinner, snacks),
 *                    ~2,000 kcal and ~165 g protein a day. Today has
 *                    breakfast and lunch only, so the day reads "in progress".
 *
 * Then, signed in as the demo account at https://www.hypertrack.app:
 *   Settings → Account → Import → Hevy → hevy-demo.csv (accept the matches)
 *   Settings → Account → Import → LoseIt → loseit-demo.csv
 * Re-running the Hevy import skips workouts already imported; LoseIt does not
 * dedupe, so import that file once.
 *
 * Deterministic: the same date gives the same files.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const outDir = resolve(process.argv[2] ?? 'demo-imports');
const today = new Date();
today.setHours(0, 0, 0, 0);

// Small deterministic PRNG so reps/RPE wobble the same way on every run.
let seed = 20261130;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const hevyStamp = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const loseItDate = (d) => `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`;
const daysAgo = (n, h = 0, m = 0) => {
  const d = new Date(today);
  d.setDate(d.getDate() - n);
  d.setHours(h, m, 0, 0);
  return d;
};
const csvCell = (c) => (c === null || c === undefined ? '' : typeof c === 'number' ? String(c) : `"${String(c).replace(/"/g, '""')}"`);
const csvRow = (cells) => cells.map(csvCell).join(',');

// ---------------------------------------------------------------------------
// Training: [Hevy name, sets, rep range, start kg, kg added per week]
// ---------------------------------------------------------------------------
const DAYS = {
  'Upper A': [
    ['Bench Press (Barbell)', 4, [6, 8], 80, 2.5],
    ['Bent Over Row (Barbell)', 4, [8, 10], 70, 2.5],
    ['Overhead Press (Dumbbell)', 3, [8, 10], 24, 1],
    ['Lat Pulldown (Cable)', 3, [10, 12], 60, 2.5],
    ['Lateral Raise (Cable)', 3, [12, 15], 7.5, 0],
    ['Bicep Curl (Dumbbell)', 3, [10, 12], 14, 1],
    ['Triceps Rope Pushdown', 3, [10, 12], 25, 1.25],
    ['Shrug (Dumbbell)', 3, [10, 12], 32, 2],
    ['Wrist Curl (Barbell)', 2, [12, 15], 30, 1.25],
  ],
  'Lower A': [
    ['Squat (Barbell)', 4, [5, 7], 110, 2.5],
    ['Romanian Deadlift (Barbell)', 3, [8, 10], 90, 2.5],
    ['Leg Press (Machine)', 3, [10, 12], 180, 5],
    ['Lying Leg Curl (Machine)', 3, [10, 12], 45, 1.25],
    ['Hip Adduction (Machine)', 3, [12, 15], 50, 2.5],
    ['Standing Calf Raise (Machine)', 4, [10, 12], 80, 2.5],
    ['Cable Crunch', 3, [12, 15], 40, 2.5],
  ],
  'Upper B': [
    ['Incline Bench Press (Dumbbell)', 4, [8, 10], 30, 1],
    ['Seated Cable Row - V Grip (Cable)', 4, [10, 12], 65, 2.5],
    ['Pull Up', 3, [6, 8], 0, 0],
    ['Butterfly (Pec Deck)', 3, [12, 15], 55, 2.5],
    ['Lateral Raise (Cable)', 3, [12, 15], 7.5, 0],
    ['Face Pull (Cable)', 3, [12, 15], 25, 1.25],
    ['Bicep Curl (Cable)', 3, [10, 12], 25, 1.25],
    ['Skullcrusher (Barbell)', 3, [10, 12], 30, 1.25],
    ['Wrist Curl (Barbell)', 2, [12, 15], 30, 1.25],
  ],
  // Arms and traps get too little from compounds alone to reach MEV
  // (biceps 10, triceps 8, traps 6), so one short day a week tops them up.
  Arms: [
    ['Bicep Curl (Barbell)', 4, [8, 10], 35, 1.25],
    ['Bicep Curl (Cable)', 3, [10, 12], 25, 1.25],
    ['Triceps Pushdown', 4, [10, 12], 30, 1.25],
    ['Skullcrusher (Barbell)', 3, [10, 12], 30, 1.25],
    ['Shrug (Dumbbell)', 4, [10, 12], 32, 2],
  ],
  'Lower B': [
    ['Deadlift (Barbell)', 3, [4, 6], 140, 5],
    ['Bulgarian Split Squat (Dumbbell)', 3, [8, 10], 20, 1],
    ['Leg Extension (Machine)', 3, [12, 15], 55, 2.5],
    ['Seated Leg Curl (Machine)', 3, [10, 12], 50, 1.25],
    ['Hip Thrust (Barbell)', 3, [8, 10], 100, 5],
    ['Hip Adduction (Machine)', 3, [12, 15], 50, 2.5],
    ['Seated Calf Raise (Machine)', 4, [12, 15], 40, 2.5],
    ['Hanging Leg Raise', 3, [10, 12], null, 0],
  ],
};

// Mon/Tue/Thu/Fri pattern counted back from yesterday: 16 sessions.
const SCHEDULE = [];
const ORDER = ['Upper A', 'Lower A', 'Arms', 'Upper B', 'Lower B'];
const OFFSETS = [1, 2, 3, 4, 5]; // days before a week's "end", newest week first
for (let week = 0; week < 4; week++) {
  for (let i = 0; i < ORDER.length; i++) {
    SCHEDULE.push({ day: ORDER[ORDER.length - 1 - i], ago: week * 7 + OFFSETS[i], weekIndex: 3 - week });
  }
}
SCHEDULE.sort((a, b) => b.ago - a.ago);

const HEVY_HEADER =
  '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';
const hevyRows = [HEVY_HEADER];
for (const { day, ago, weekIndex } of SCHEDULE) {
  const startHour = pick([6, 7, 17, 18]);
  const start = daysAgo(ago, startHour, pick([0, 10, 20, 35]));
  let minutes = 0;
  const exRows = [];
  DAYS[day].forEach(([name, sets, [lo, hi], base, perWeek], exIndex) => {
    const kg = base === null ? null : Math.round((base + perWeek * weekIndex) * 4) / 4;
    let idx = 0;
    // One warm-up set on the first two (heavy) lifts.
    if (kg && exIndex < 2 && kg >= 40) {
      exRows.push([name, idx++, 'warmup', Math.round(kg * 0.5 / 2.5) * 2.5, 8, null]);
    }
    for (let s = 0; s < sets; s++) {
      const reps = Math.max(lo, hi - s - Math.floor(rand() * 2));
      const rpe = Math.min(10, 7 + s * 0.5 + (rand() < 0.3 ? 0.5 : 0));
      exRows.push([name, idx++, 'normal', kg === 0 ? null : kg, reps, rpe]);
    }
    minutes += sets * 3 + 2;
  });
  const end = new Date(start.getTime() + minutes * 60_000);
  for (const [name, idx, type, kg, reps, rpe] of exRows) {
    hevyRows.push(
      csvRow([day, hevyStamp(start), hevyStamp(end), '', name, null, '', idx, type, kg, reps, null, null, rpe])
    );
  }
}

// ---------------------------------------------------------------------------
// Food: [name, quantity, units, kcal, fat, protein, carbs]
// ---------------------------------------------------------------------------
const MEALS = {
  Breakfast: [
    [['Greek Yogurt, Nonfat Plain', 1, 'Cup', 130, 0, 23, 9], ['Blueberries', 1, 'Cup', 85, 0.5, 1, 21], ['Granola', 0.5, 'Cup', 210, 8, 5, 30]],
    [['Eggs, Whole, Large', 3, 'Each', 215, 15, 19, 1], ['Toast, Whole Wheat', 2, 'Slice', 160, 2, 8, 28], ['Banana', 1, 'Each', 105, 0.4, 1.3, 27]],
    [['Oatmeal, Cooked', 1.5, 'Cup', 250, 5, 9, 42], ['Whey Protein Isolate', 1, 'Scoop', 110, 0.5, 25, 1], ['Peanut Butter', 1, 'Tablespoon', 95, 8, 4, 3]],
  ],
  Lunch: [
    [['Chicken Breast, Grilled', 6, 'Ounce', 280, 6, 53, 0], ['White Rice, Cooked', 1.5, 'Cup', 310, 0.7, 6, 68], ['Broccoli, Steamed', 1, 'Cup', 55, 0.6, 4, 11]],
    [['Turkey Sandwich', 1, 'Each', 420, 12, 32, 45], ['Apple', 1, 'Each', 95, 0.3, 0.5, 25], ['Cottage Cheese, 2%', 1, 'Cup', 180, 5, 24, 9]],
    [['Burrito Bowl, Chicken', 1, 'Each', 640, 20, 48, 68]],
  ],
  Dinner: [
    [['Salmon, Atlantic, Cooked', 6, 'Ounce', 350, 21, 38, 0], ['Sweet Potato, Baked', 1, 'Each', 160, 0.3, 3.6, 37], ['Mixed Salad', 2, 'Cup', 40, 0, 2, 8]],
    [['Lean Ground Beef 93/7, Cooked', 6, 'Ounce', 330, 15, 46, 0], ['Pasta, Cooked', 1.5, 'Cup', 330, 2, 12, 64], ['Marinara Sauce', 0.5, 'Cup', 70, 2, 2, 11]],
    [['Chicken Thigh, Skinless, Cooked', 6, 'Ounce', 350, 16, 46, 0], ['Jasmine Rice, Cooked', 1, 'Cup', 205, 0.4, 4, 45], ['Green Beans', 1, 'Cup', 45, 0.3, 2, 10]],
  ],
  Snacks: [
    [['Whey Protein Isolate', 1, 'Scoop', 110, 0.5, 25, 1], ['Almonds', 1, 'Ounce', 165, 14, 6, 6]],
    [['Protein Bar', 1, 'Each', 210, 7, 20, 23], ['Banana', 1, 'Each', 105, 0.4, 1.3, 27]],
    [['Casein Protein', 1, 'Scoop', 120, 1, 24, 3], ['Rice Cakes', 2, 'Each', 70, 0.5, 1.5, 15]],
  ],
};

const loseItRows = ['Date,Name,Type,Quantity,Units,Calories,Fat,Protein,Carbohydrates'];
for (let ago = 20; ago >= 0; ago--) {
  const d = daysAgo(ago);
  const meals = ago === 0 ? ['Breakfast', 'Lunch'] : ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
  for (const meal of meals) {
    for (const [name, q, units, kcal, fat, protein, carbs] of pick(MEALS[meal])) {
      loseItRows.push(csvRow([loseItDate(d), name, meal, q, units, kcal, fat, protein, carbs]));
    }
  }
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'hevy-demo.csv'), hevyRows.join('\n') + '\n');
writeFileSync(join(outDir, 'loseit-demo.csv'), loseItRows.join('\n') + '\n');
console.log(
  `Wrote ${SCHEDULE.length} workouts (${hevyRows.length - 1} sets) and ${loseItRows.length - 1} food entries to ${outDir}`
);
