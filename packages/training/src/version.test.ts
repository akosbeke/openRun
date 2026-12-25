import { versionLabel } from './version.js';

const SHA = '28247f5b' + '0'.repeat(32);

it('adds the first eight characters of the commit', () => {
  expect(versionLabel('1.0.0', SHA)).toBe('1.0.0+28247f5b');
});

it.each([undefined, '', 'main', ' ', '28247f5'])('leaves out %j', (commit) => {
  expect(versionLabel('1.0.0', commit)).toBe('1.0.0');
});
