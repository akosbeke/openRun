import { textFor } from '../../text.js';

const { settings } = textFor('en');

it('words the unit and the theme for each choice', () => {
  expect(settings.unit).toEqual({ label: 'Units', option: { km: 'km', mi: 'miles' } });
  expect(settings.theme).toEqual({
    label: 'Theme',
    option: { system: 'System', light: 'Light', dark: 'Dark' },
  });
});

it('names the language row and the choice that follows the device', () => {
  expect(settings.language).toEqual({
    label: 'Language',
    sameAs: { iPhone: 'Same as phone', browser: 'Same as browser' },
  });
});

it('says which unit the plan is still in', () => {
  expect(settings.planStillIn).toEqual({
    km: 'Your plan is still in km',
    mi: 'Your plan is still in miles',
  });
});

it('says what the zones come from', () => {
  expect(settings.zonesRow).toMatchObject({
    from: { set: 'Set by you', age: 'From your age' },
    notSet: 'Not set',
  });
  expect(settings.zonesRow.max(198)).toBe('Max 198');
});

it('names the version in the footer', () => {
  expect(settings.footer('0.1.0')).toBe('Plan Says Run 0.1.0 · open source · no tracking');
});

describe('heart rate zones', () => {
  const { zones } = settings;

  it('says where the max heart rate comes from', () => {
    expect(zones.maxHr.fromAge(36, false)).toBe('From your age (36).');
    expect(zones.maxHr.fromAge(36, true)).toBe('From your age (36), birth date from Health.');
  });

  it('says which resting heart rate is used when none is set', () => {
    expect(zones.restHr.notSet(60)).toBe('Not set, so 60 is used.');
  });

  it('names a zone and the field for its limit', () => {
    expect(zones.name(2)).toBe('Zone 2');
    expect(zones.limit(2)).toBe('Zone 2 up to');
  });

  it('gives each of the five zones its range', () => {
    expect(zones.ranges([120, 149, 163, 178])).toEqual([
      'up to 120',
      '121–149',
      '150–163',
      '164–178',
      '179 and up',
    ]);
  });
});

it('says where the heart rate is kept in the web view of a server', () => {
  expect(settings.zones.useOnServer).toBe(
    'Plan Says Run uses it to split your runs into zones and to measure your activities. It is kept on your own server.',
  );
});
