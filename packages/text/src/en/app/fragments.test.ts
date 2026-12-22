import { pluralIn } from '../../plural.js';
import { agoText } from './fragments.js';

describe('ago', () => {
  it.each([
    [-5, 'just now'],
    [0, 'just now'],
    [1, '1 minute ago'],
    [2, '2 minutes ago'],
    [59, '59 minutes ago'],
    [60, '1 hour ago'],
    [300, '5 hours ago'],
    [1439, '23 hours ago'],
    [1440, '1 day ago'],
    [21_600, '15 days ago'],
  ])('%s minutes is %s', (minutes, said) => {
    expect(agoText(pluralIn('en'), minutes)).toBe(said);
  });
});
