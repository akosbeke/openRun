import type { Measure } from '../format.js';
import { hungarianFormat } from './format.js';

const f = hungarianFormat();
const kept = (text: string) => text.replaceAll('_', '\u00a0');

describe('Hungarian numbers', () => {
  it('have a decimal comma in every region', () => {
    for (const region of [undefined, 'HU', 'RO', 'US', 'GB', 'CH', 'ZA', 'nonsense']) {
      const inRegion = hungarianFormat(region);
      expect(inRegion.distance(5200, 'km')).toBe('5,2 km');
      expect(inRegion.trimmed(1234.5, 1)).toBe('1234,5');
      expect(inRegion.whole(12345)).toBe(kept('12_345'));
      expect(inRegion.decimalSeparator).toBe(',');
      expect(inRegion.date('2026-12-21', 'short')).toBe('dec. 21.');
    }
  });

  // Some versions of Intl also group four digits
  it('are grouped from five digits on', () => {
    expect([0, 999, 1234, 9999.4, 9999.5, 12345, 1234567].map(f.whole)).toEqual(
      ['0', '999', '1234', '9999', '10_000', '12_345', '1_234_567'].map(kept),
    );
    expect([-0.4, -0.5, -1.5, -1234, -9999.6, -12345].map(f.whole)).toEqual(
      ['0', '0', '-1', '-1234', '-10_000', '-12_345'].map(kept),
    );
    expect(f.volume(1_418_200, 'km')).toBe('1418 km');
    expect(f.elevation(2500, 'm')).toBe('2500 m');
    expect(f.elevation(12_345, 'ft')).toBe(kept('12_345 ft'));
  });
});

describe('Hungarian measures', () => {
  it.each<[string, string]>([
    [f.paceWithUnit(330, 'km'), '5:30 /km'],
    [f.paceWithUnit(300, 'mi'), '8:03 /mi'],
    [f.paceRange({ fast: 299, slow: 309 }, 'km'), '4:59–5:09 /km'],
    [f.paceCeiling(370, 'km'), '6:10 /km vagy lassabb'],
    [f.speed(300, 'mi'), '7,5 mph'],
    [f.speedCeiling(370, 'km'), 'legfeljebb 9,7 km/h'],
    [f.speedRange({ fast: 300, slow: 308 }, 'km'), '11,7–12,0 km/h'],
    [f.distance(8851.392, 'mi'), '5,5 mi'],
    [f.runDistance(5000, 'km'), '5,00 km'],
    [f.raceDistance(10_000, 'km'), '10 km'],
    [f.raceDistance(5000, 'mi'), '5 km'],
    [f.raceDistance(10_000, 'mi'), '10 km'],
    [f.raceDistance(21_097.5, 'mi'), 'Félmaraton'],
    [f.raceDistance(42_195, 'mi'), 'Maraton'],
    [f.raceDistance(15_000, 'mi'), '9,3 mi'],
    [f.climb(120, 'km'), '120 m'],
    [f.duration(2700), '45 perc'],
    [f.duration(0), '0 perc'],
    [f.duration(3600), '1 óra'],
    [f.duration(3900), '1 óra 5 perc'],
    [f.about(3900), 'kb. 1 óra 5 perc'],
    [f.minutes(75), '75 perc'],
    [f.minutes(12.5), '12,5 perc'],
    [f.totalTime(526_800), '146:20 óra'],
    [f.activityTime(1800), '30 perc'],
    [f.activityTime(10_800), '3 óra'],
    [f.activityTime(10_920), '3 óra 2 perc'],
    [f.hoursMinutes(9000), '2 óra 30 perc'],
    [f.about(2700), 'kb. 45 perc'],
    [f.raceTime(11_645), '3:14:05'],
    [f.heartRateRange(120, 150), '120–150 bpm'],
    [f.sets(4, { reps: 5 }), '4 × 5'],
    [f.sets(3, { seconds: 40 }), '3 × 40 mp'],
    [f.stepGoal({ type: 'distance', metres: 400 }, 'km'), '400 m'],
    [f.stepGoal({ type: 'time', seconds: 90 }, 'km'), '90 mp'],
    [f.stepGoal({ type: 'time', seconds: 210 }, 'km'), '3:30 perc'],
    [f.stepGoal({ type: 'open' }, 'km'), 'kötetlen'],
    [f.temperature(27.5, 'C'), '27,5 °C'],
    [f.vdot(45.2), '45,2'],
    [f.timeOfDay(9, 5), '9:05'],
    [f.timeOfDay(0, 0), '0:00'],
    [f.timeOfDay(21, 30), '21:30'],
  ])('%s', (text, expected) => {
    expect(text).toBe(expected);
  });

  it('keep each number with its unit', () => {
    expect(f.unbroken.paceCeiling(370, 'km')).toBe(kept('6:10_/km vagy lassabb'));
    expect(f.unbroken.duration(3900)).toBe(kept('1_óra 5_perc'));
    expect(f.unbroken.raceDistance(10_000, 'mi')).toBe(kept('10_km'));
  });

  it('come in parts', () => {
    const marked = (parts: Measure) => parts.map((p) => (p.num ? `[${p.text}]` : p.text));
    expect(marked(f.aboutParts(3900))).toEqual(['kb.', '[1]', 'óra', '[5]', 'perc']);
    expect(marked(f.paceCeilingParts(370, 'km'))).toEqual(['[6:10]', '/km', 'vagy lassabb']);
    expect(marked(f.raceDistanceParts(5000, 'mi'))).toEqual(['[5]', 'km']);
  });
});

describe('Hungarian dates', () => {
  it.each([
    ['day', '21'],
    ['short', 'dec. 21.'],
    ['shortYear', '2026. dec. 21.'],
    ['long', '2026. dec. 21., hétfő'],
    ['full', 'december 21., hétfő'],
    ['dayMonth', 'december 21.'],
    ['dayMonthYear', '2026. december 21.'],
    ['monthYear', '2026. december'],
    ['weekday', 'h'],
    ['weekdayDay', '21., h'],
    ['weekdayShort', 'dec. 21., hétfő'],
    ['dayName', 'hétfő'],
    ['dayNameShort', 'dec. 21., hétfő'],
  ] as const)('%s: %s', (style, expected) => {
    expect(f.date('2026-12-21', style)).toBe(expected);
  });

  it.each([
    ['2026-12-21', '2026-12-21', 'dec. 21.'],
    ['2026-12-21', '2026-12-27', 'dec. 21–27.'],
    ['2026-12-28', '2027-01-03', 'dec. 28.–jan. 3.'],
    ['2026-12-21', '2027-12-05', '2026. dec. 21.–2027. dec. 5.'],
  ])('from %s to %s: %s', (start, end, expected) => {
    expect(f.dateRange(start, end)).toBe(expected);
  });

  it('roll over a day that does not exist, and name a month alone', () => {
    expect(f.date('2027-02-30', 'short')).toBe('márc. 2.');
    expect(f.date('2026-12', 'monthYear')).toBe('2026. december');
  });

  it('name every weekday', () => {
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
    const named = (style: 'narrow' | 'short' | 'long') =>
      days.map((day) => f.weekday(day, style)).join(' ');
    expect(named('narrow')).toBe('H K Sz Cs P Sz V');
    expect(named('short')).toBe('h k sze cs p szo v');
    expect(named('long')).toBe('hétfő kedd szerda csütörtök péntek szombat vasárnap');
  });

  it('name every month', () => {
    const named = (style: 'narrow' | 'short' | 'long') =>
      Array.from({ length: 12 }, (_, i) => f.month(i, style)).join(' ');
    expect(named('narrow')).toBe('J F M Á M J J A Sz O N D');
    expect(named('short')).toBe('jan. febr. márc. ápr. máj. jún. júl. aug. szept. okt. nov. dec.');
    expect(named('long')).toBe(
      'január február március április május június július augusztus szeptember október november december',
    );
    expect(() => f.month(12, 'short')).toThrow(RangeError);
  });
});
