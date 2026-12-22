import { EXERCISES } from '../../../engine/src/strengthLibrary.js';
import { textFor } from '../text.js';

describe('exercise names', () => {
  it('names every exercise, each differently', () => {
    const names = EXERCISES.map((e) => textFor('en').exercise(e.id));
    expect(names).not.toContain('');
    expect(new Set(names).size).toBe(EXERCISES.length);
  });
});
