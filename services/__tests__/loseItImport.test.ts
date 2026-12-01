import { loseItMeal, parseLoseItCSV } from '../importExport';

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
