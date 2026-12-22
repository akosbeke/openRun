import { listIn } from './list.js';
import { pluralIn } from './plural.js';

describe('pluralIn', () => {
  it.each([
    [0, 'weeks'],
    [1, 'week'],
    [2, 'weeks'],
    [1.5, 'weeks'],
  ])('takes the English form for %s', (n, word) => {
    expect(pluralIn('en')(n, { one: 'week', other: 'weeks' })).toBe(word);
  });

  it('takes the last form when the language has one that is not given', () => {
    expect(pluralIn('pl')(3, { one: 'a', other: 'c' })).toBe('c');
    expect(pluralIn('pl')(3, { one: 'a', few: 'b', other: 'c' })).toBe('b');
  });
});

describe('listIn', () => {
  it.each([
    [['runs'], 'runs'],
    [['runs', 'notes'], 'runs and notes'],
    [['runs', 'efforts', 'notes'], 'runs, efforts and notes'],
  ])('joins %j without a comma before the last', (items, joined) => {
    expect(listIn('en-GB')(items)).toBe(joined);
  });
});
