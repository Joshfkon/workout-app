import { loseItFoodLogRow, loseItMeal, parseLoseItCSV } from '../importExport';

describe('LoseIt import', () => {
  it('maps the Type column to a meal, anything else to snack', () => {
    expect(loseItMeal('Breakfast')).toBe('breakfast');
    expect(loseItMeal(' lunch ')).toBe('lunch');
    expect(loseItMeal('Dinner')).toBe('dinner');
    expect(loseItMeal('Snacks')).toBe('snack');
    expect(loseItMeal(undefined)).toBe('snack');
  });

  it('carries the meal through parsing and skips exercise rows', () => {
    const csv = [
      'Date,Name,Type,Quantity,Units,Calories,Fat,Protein,Carbohydrates',
      '"11/30/2026","Eggs","Breakfast",3,"Each",215,15,19,1',
      '"11/30/2026","Running","Exercise",30,"Minutes",-300,0,0,0',
      '"11/30/2026","Salmon","Dinner",6,"Ounce",350,21,38,0',
    ].join('\n');
    const rows = parseLoseItCSV(csv);
    expect(rows.map((r) => [r.name, r.meal])).toEqual([
      ['Eggs', 'breakfast'],
      ['Salmon', 'dinner'],
    ]);
  });
});

describe('loseItFoodLogRow', () => {
  const entry = {
    date: '12/01/2026', name: 'White Rice, Cooked', type: 'food' as const, meal: 'lunch' as const,
    quantity: 1.5, units: 'Cup', calories: 310.4, fat: 0.7, protein: 6, carbs: 68,
  };
  it('writes only columns food_log has (no serving_unit), with the quantity in serving_size', () => {
    const row = loseItFoodLogRow(entry, 'u1', '2026-12-01');
    expect(row).toEqual({
      user_id: 'u1', food_name: 'White Rice, Cooked', calories: 310, protein: 6, carbs: 68, fat: 0.7,
      serving_size: '1.5 Cup', servings: 1, meal_type: 'lunch', logged_at: '2026-12-01', source: 'loseit_import',
    });
    expect(row).not.toHaveProperty('serving_unit');
  });
});
