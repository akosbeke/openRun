import { parseDecimal, parseWhole } from './decimalInput';

describe('parseDecimal', () => {
  it('takes a decimal comma or point', () => {
    expect(parseDecimal('5,2')).toBe(5.2);
    expect(parseDecimal('5.2')).toBe(5.2);
    expect(parseDecimal(' 12 ')).toBe(12);
    expect(parseDecimal('0')).toBe(0);
  });

  it('takes a decimal without its zero', () => {
    expect(parseDecimal('.5')).toBe(0.5);
    expect(parseDecimal(',5')).toBe(0.5);
  });

  it.each([
    '',
    '1.234,5',
    '1,234.5',
    '5,2,1',
    '5,',
    '5.',
    ',',
    '.',
    '.,5',
    '1e3',
    '-3',
    '5 2',
    'abc',
  ])('refuses "%s"', (bad) => {
    expect(parseDecimal(bad)).toBeUndefined();
  });
});

describe('parseWhole', () => {
  it.each([
    ['2500', 2500],
    [' 900 ', 900],
    ['2,500', 2500],
    ['16.405', 16405],
    ['1 234 567', 1234567],
  ])('takes "%s"', (typed, value) => {
    expect(parseWhole(typed)).toBe(value);
  });

  it.each(['', '2.5', '2,50', '25,00', '1,234.567', '2500,000', ',500', '-900', 'abc'])(
    'refuses "%s"',
    (bad) => {
      expect(parseWhole(bad)).toBeUndefined();
    },
  );
});
