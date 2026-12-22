import { expect, it } from 'vitest';
import { isAtLeast } from './version';

it.each(['0.2.0', '0.2.1', '0.10.0', '1.0.0', '0.3.0-beta.1'])('%s is at least 0.2.0', (v) => {
  expect(isAtLeast(v, '0.2.0')).toBe(true);
});

it.each(['0.1.9', '0.1.10', '', 'x', '2', undefined, null, 3])('%j is not at least 0.2.0', (v) => {
  expect(isAtLeast(v, '0.2.0')).toBe(false);
});
