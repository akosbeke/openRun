import type { Measure } from '../format.js';
import { germanFormat } from './format.js';

const f = germanFormat();
const kept = (text: string) => text.replaceAll('_', '\u00a0');

describe('German numbers', () => {
  it('have a decimal comma, also where the region is not a German-speaking one', () => {
    for (const region of [undefined, 'DE', 'AT', 'US', 'GB', 'HU', 'nonsense']) {
      const inRegion = germanFormat(region);
      expect(inRegion.distance(5200, 'km')).toBe('5,2 km');
      expect(inRegion.trimmed(1234.5, 1)).toBe('1234,5');
      expect(inRegion.decimalSeparator).toBe(',');
      expect(inRegion.date('2026-12-21', 'short')).toBe('21. Dez.');
    }
  });

  it('have a decimal point in Switzerland', () => {
    const swiss = germanFormat('CH');
    expect(swiss.distance(5200, 'km')).toBe('5.2 km');
    // The apostrophe differs by version of Intl
    expect(swiss.whole(12345)).toMatch(/^12['’]345$/);
    expect(swiss.decimalSeparator).toBe('.');
    expect(swiss.date('2026-12-21', 'short')).toBe('21. Dez.');
  });

  it('are grouped with points', () => {
    expect([0, 999, 1234, 12345, 1234567, -12345].map(f.whole)).toEqual([
      '0',
      '999',
      '1.234',
      '12.345',
      '1.234.567',
      '-12.345',
    ]);
    expect(f.volume(1_418_200, 'km')).toBe('1.418 km');
    expect(f.elevation(12_345, 'ft')).toBe('12.345 ft');
  });
});

describe('German measures', () => {
  it.each<[string, string]>([
    [f.paceWithUnit(330, 'km'), '5:30 /km'],
    [f.paceWithUnit(300, 'mi'), '8:03 /mi'],
    [f.paceRange({ fast: 299, slow: 309 }, 'km'), '4:59–5:09 /km'],
    [f.paceCeiling(370, 'km'), '6:10 /km oder langsamer'],
    [f.speed(300, 'mi'), '7,5 mph'],
    [f.speedCeiling(370, 'km'), 'höchstens 9,7 km/h'],
    [f.speedRange({ fast: 300, slow: 308 }, 'km'), '11,7–12,0 km/h'],
    [f.distance(8851.392, 'mi'), '5,5 mi'],
    [f.runDistance(5000, 'km'), '5,00 km'],
    [f.raceDistance(10_000, 'km'), '10 km'],
    [f.raceDistance(5000, 'mi'), '5 km'],
    [f.raceDistance(10_000, 'mi'), '10 km'],
    [f.raceDistance(21_097.5, 'mi'), 'Halbmarathon'],
    [f.raceDistance(42_195, 'mi'), 'Marathon'],
    [f.raceDistance(15_000, 'mi'), '9,3 mi'],
    [f.climb(120, 'km'), '120 m'],
    [f.duration(2700), '45 min'],
    [f.duration(0), '0 min'],
    [f.duration(3600), '1 h'],
    [f.duration(3900), '1 h 5 min'],
    [f.about(3900), 'ca. 1 h 5 min'],
    [f.about(2700), 'ca. 45 min'],
    [f.minutes(75), '75 min'],
    [f.minutes(12.5), '12,5 min'],
    [f.totalTime(526_800), '146:20 h'],
    [f.activityTime(1800), '30 min'],
    [f.activityTime(10_800), '3 h'],
    [f.activityTime(10_920), '3 h 2 min'],
    [f.hoursMinutes(9000), '2 h 30 min'],
    [f.raceTime(11_645), '3:14:05'],
    [f.heartRateRange(120, 150), '120–150 bpm'],
    [f.sets(4, { reps: 5 }), '4 × 5'],
    [f.sets(3, { seconds: 40 }), '3 × 40 s'],
    [f.stepGoal({ type: 'distance', metres: 400 }, 'km'), '400 m'],
    [f.stepGoal({ type: 'time', seconds: 90 }, 'km'), '90 s'],
    [f.stepGoal({ type: 'time', seconds: 210 }, 'km'), '3:30 min'],
    [f.stepGoal({ type: 'open' }, 'km'), 'offen'],
    [f.temperature(27.5, 'C'), '27,5 °C'],
    [f.vdot(45.2), '45,2'],
    [f.timeOfDay(14, 5), '14:05'],
    [f.timeOfDay(9, 5), '09:05'],
    [f.timeOfDay(0, 0), '00:00'],
  ])('%s', (text, expected) => {
    expect(text).toBe(expected);
  });

  it('keep each number with its unit', () => {
    expect(f.unbroken.paceCeiling(370, 'km')).toBe(kept('6:10_/km oder langsamer'));
    expect(f.unbroken.duration(3900)).toBe(kept('1_h 5_min'));
  });

  it('come in parts', () => {
    const marked = (parts: Measure) => parts.map((p) => (p.num ? `[${p.text}]` : p.text));
    expect(marked(f.aboutParts(3900))).toEqual(['ca.', '[1]', 'h', '[5]', 'min']);
    expect(marked(f.speedCeilingParts(370, 'km'))).toEqual(['höchstens', '[9,7]', 'km/h']);
    expect(marked(f.raceDistanceParts(5000, 'mi'))).toEqual(['[5]', 'km']);
  });
});

describe('German dates', () => {
  it.each([
    ['day', '21'],
    ['short', '21. Dez.'],
    ['shortYear', '21. Dez. 2026'],
    ['long', 'Montag, 21. Dezember 2026'],
    ['full', 'Montag, 21. Dezember'],
    ['dayMonth', '21. Dezember'],
    ['dayMonthYear', '21. Dezember 2026'],
    ['monthYear', 'Dezember 2026'],
    ['weekday', 'Mo'],
    ['weekdayDay', 'Mo, 21.'],
    ['weekdayShort', 'Mo, 21. Dez.'],
    ['dayName', 'Montag'],
    ['dayNameShort', 'Montag, 21. Dez.'],
  ] as const)('%s: %s', (style, expected) => {
    expect(f.date('2026-12-21', style)).toBe(expected);
  });

  it.each([
    ['2026-12-21', '2026-12-21', '21. Dez.'],
    ['2026-12-21', '2026-12-27', '21.–27. Dez.'],
    ['2027-05-03', '2027-05-09', '3.–9. Mai'],
    ['2026-12-28', '2027-01-03', '28. Dez. – 3. Jan.'],
    ['2026-12-21', '2027-12-05', '21. Dez. 2026 – 5. Dez. 2027'],
  ])('from %s to %s: %s', (start, end, expected) => {
    expect(f.dateRange(start, end)).toBe(expected);
  });

  it('roll over a day that does not exist, and name a month alone', () => {
    expect(f.date('2027-02-30', 'short')).toBe('2. März');
    expect(f.date('2026-12', 'monthYear')).toBe('Dezember 2026');
  });

  it('name every weekday', () => {
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
    const named = (style: 'narrow' | 'short' | 'long') =>
      days.map((day) => f.weekday(day, style)).join(' ');
    expect(named('narrow')).toBe('M D M D F S S');
    expect(named('short')).toBe('Mo Di Mi Do Fr Sa So');
    expect(named('long')).toBe('Montag Dienstag Mittwoch Donnerstag Freitag Samstag Sonntag');
  });

  it('name every month', () => {
    const named = (style: 'narrow' | 'short' | 'long') =>
      Array.from({ length: 12 }, (_, i) => f.month(i, style)).join(' ');
    expect(named('narrow')).toBe('J F M A M J J A S O N D');
    expect(named('short')).toBe('Jan. Febr. März Apr. Mai Juni Juli Aug. Sept. Okt. Nov. Dez.');
    expect(named('long')).toBe(
      'Januar Februar März April Mai Juni Juli August September Oktober November Dezember',
    );
    expect(() => f.month(12, 'short')).toThrow(RangeError);
  });
});
