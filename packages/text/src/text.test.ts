import { textFor } from './text.js';

describe('text in a region', () => {
  const german = textFor('en', 'DE');
  const american = textFor('en', 'US');
  const today = '2026-12-09';

  it('writes the numbers of a change as the region does', () => {
    const change = (note: Parameters<typeof german.change>[0]) =>
      german.change(note, { unit: 'km', today });
    expect(
      change({
        kind: 'shorten',
        session: 'easy',
        date: today,
        target: { metres: 5200, unit: 'km' },
      }),
    ).toBe('Shorten Easy run to 5,2 km');
    expect(
      change({ kind: 'altitude', start: '2026-12-21', end: '2026-12-24', value: 1500, unit: 'm' }),
    ).toBe('At 1.500 m 21–24 Dec');
  });

  it('writes the dates of a change as the region does', () => {
    expect(
      american.change(
        { kind: 'altitude', start: '2026-12-21', end: '2026-12-24', value: 4921, unit: 'ft' },
        { unit: 'mi', today },
      ),
    ).toBe('At 4,921 ft Dec 21–24');
  });

  it('writes the numbers and dates of a reason as the region does', () => {
    expect(
      german.reason({ code: 'HOT_DAY', params: { celsius: 27, pct: 3.1, paces: true } }, 'km'),
    ).toBe('Paces eased by 3,1% for 27 °C heat.');
    expect(
      german.reason(
        { code: 'ALTITUDE', params: { metres: 2100, pct: 6.6, paces: true, reps: false } },
        'km',
      ),
    ).toBe('Paces eased by 6,6% for 2.100 m altitude.');
    expect(
      german.reason(
        { code: 'START_VOLUME_RAISED', params: { fromKm: 10.35, toKm: 16.1, stated: true } },
        'km',
      ),
    ).toBe(
      'The plan starts at about 16,1 km a week instead of the 10,4 km you gave, the least your weekly runs need at a useful easy length.',
    );
  });

  it('writes the numbers and dates of a problem as the region does', () => {
    expect(
      german.problem({ code: 'altitude-range', params: { minM: 1001, maxM: 5000 } }, 'km'),
    ).toBe('From 1.001 to 5.000 m.');
    expect(german.problem({ code: 'shorten-min-distance', params: { metres: 1000 } }, 'mi')).toBe(
      'Target must be at least 0,7 mi.',
    );
    expect(
      german.problem({ code: 'rep-speed-step', params: { step: 0.1, unit: 'mi' } }, 'mi'),
    ).toBe('Rep speed must be a multiple of 0,1 mph.');
    expect(american.problem({ code: 'plan-too-long', params: { start: '2027-11-01' } }, 'mi')).toBe(
      'The race is too far away: the earliest sensible start is Mon, Nov 1, 2027.',
    );
  });

  it('shows how to write a distance as the region does', () => {
    expect(textFor('en', 'IE').distanceHint).toBe('Write the distance as 5 or 7.5.');
    expect(textFor('en', 'DE').distanceHint).toBe('Write the distance as 5 or 7,5.');
  });

  it('writes the distance in a race name as the region does', () => {
    expect(german.raceName({ distanceM: 21_082 }, 'km')).toBe('21,1 km race');
    expect(german.tuneUpName({ distanceM: 7500 }, 'km')).toBe('Tune-up 7,5 km');
  });
});
