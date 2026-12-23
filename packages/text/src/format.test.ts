import { numbers } from './format.js';
import type { Format, Measure } from './format.js';
import { textFor } from './text.js';

const f = (region?: string): Format => textFor('en', region).format;

type FormatterName = {
  [K in keyof Format]: Format[K] extends (...args: never[]) => string ? K : never;
}[keyof Format];
type Rows = {
  readonly [K in FormatterName]?: readonly (readonly [args: Parameters<Format[K]>, text: string])[];
};

const plain = (text: string) => text.replaceAll('_', ' ');
const kept = (text: string) => text.replaceAll('_', '\u00a0');

// Written out from the app's own formatters before they moved here. "_": a space that `unbroken`
// keeps on one line
const TODAY: Rows = {
  pace: [
    [[299, 'km'], '4:59'],
    [[299.4, 'km'], '4:59'],
    [[299.5, 'km'], '5:00'],
    [[359.6, 'km'], '6:00'],
    [[0, 'km'], '0:00'],
    [[3599.6, 'km'], '60:00'],
    [[300, 'mi'], '8:03'],
    [[360, 'mi'], '9:39'],
  ],
  paceWithUnit: [
    [[299.6, 'km'], '5:00_/km'],
    [[300, 'mi'], '8:03_/mi'],
  ],
  paceCeiling: [
    [[370, 'km'], 'no faster than 6:10_/km'],
    [[360, 'mi'], 'no faster than 9:39_/mi'],
  ],
  paceRange: [
    [[{ fast: 299, slow: 309 }, 'km'], '4:59–5:09_/km'],
    [[{ fast: 299, slow: 309 }, 'mi'], '8:01–8:17_/mi'],
  ],
  speedNumber: [
    [[12, 'km'], '12.0'],
    [[9.96, 'km'], '10.0'],
    [[11.748, 'mi'], '7.3'],
    [[10.35, 'km'], '10.3'],
    [[3.25, 'km'], '3.3'],
  ],
  speed: [
    [[300, 'km'], '12.0_km/h'],
    [[300, 'mi'], '7.5_mph'],
  ],
  speedRange: [
    [[{ fast: 300, slow: 308 }, 'km'], '11.7–12.0_km/h'],
    [[{ fast: 300, slow: 310 }, 'mi'], '7.2–7.5_mph'],
  ],
  distanceNumber: [
    [[0, 'km'], '0'],
    [[8000, 'km'], '8'],
    [[8500, 'km'], '8.5'],
    [[9960, 'km'], '10'],
    [[350, 'km'], '0.3'],
    [[49, 'km'], '0'],
    [[1234567, 'km'], '1234.6'],
  ],
  distance: [
    [[0, 'km'], '0_km'],
    [[5200, 'km'], '5.2_km'],
    [[999.5, 'km'], '1_km'],
    [[9960, 'km'], '10_km'],
    [[21097.5, 'km'], '21.1_km'],
    [[10350, 'km'], '10.3_km'],
    [[1234567, 'km'], '1234.6_km'],
    [[8851.392, 'mi'], '5.5_mi'],
    [[16093.44, 'mi'], '10_mi'],
  ],
  runDistance: [
    [[0, 'km'], '0.00_km'],
    [[5000, 'km'], '5.00_km'],
    [[8344, 'km'], '8.34_km'],
    [[8345, 'km'], '8.35_km'],
    [[1005, 'km'], '1.00_km'],
    [[5000, 'mi'], '3.11_mi'],
  ],
  raceDistance: [
    [[10000, 'km'], '10_km'],
    [[21097.5, 'km'], '21.1_km'],
    [[5000, 'mi'], '5K'],
    [[10000, 'mi'], '10K'],
    [[21097.5, 'mi'], 'Half marathon'],
    [[42195, 'mi'], 'Marathon'],
    [[15000, 'mi'], '9.3_mi'],
  ],
  climb: [
    [[0, 'km'], '0_m'],
    [[120.4, 'km'], '120_m'],
    [[999.5, 'km'], '1000_m'],
    [[1418, 'km'], '1418_m'],
    [[120, 'mi'], '394_ft'],
    [[1200, 'mi'], '3937_ft'],
  ],
  volumeNumber: [
    [[0, 'km'], '0.0'],
    [[99_949, 'km'], '99.9'],
    [[99_950, 'km'], '100'],
    [[1_418_200, 'km'], '1,418'],
    [[34_340, 'mi'], '21.3'],
    [[160_900, 'mi'], '100'],
  ],
  volume: [
    [[34_340, 'km'], '34.3_km'],
    [[1_931_212.8, 'mi'], '1,200_mi'],
  ],
  totalTime: [
    [[29], '0:00_h'],
    [[19_320], '5:22_h'],
    [[526_800], '146:20_h'],
  ],
  minutes: [
    [[5], '5_min'],
    [[75], '75_min'],
    [[12.5], '12.5_min'],
  ],
  speedCeiling: [
    [[370, 'km'], 'up to 9.7_km/h'],
    [[370, 'mi'], 'up to 6.0_mph'],
  ],
  sets: [
    [[4, { reps: 5 }], '4_×_5'],
    [[3, { seconds: 40 }], '3_×_40_s'],
  ],
  heartRate: [[[142], '142_bpm']],
  heartRateRange: [[[120, 150], '120–150_bpm']],
  timeOfDay: [
    [[9, 5], '09:05'],
    [[0, 0], '00:00'],
    [[21, 30], '21:30'],
  ],
  duration: [
    [[0], '0_min'],
    [[29], '0_min'],
    [[59.6], '1_min'],
    [[2700], '45_min'],
    [[3569], '59_min'],
    [[3599], '1_h 00_min'],
    [[3600], '1_h 00_min'],
    [[3900], '1_h 05_min'],
    [[37800], '10_h 30_min'],
  ],
  activityTime: [
    [[0], '1_min'],
    [[1800], '30_min'],
    [[3599], '1_h 00'],
    [[10920], '3_h 02'],
  ],
  hoursMinutes: [
    [[0], '1_min'],
    [[3000], '50_min'],
    [[3599], '1_h'],
    [[3900], '1_h 5_min'],
    [[9000], '2_h 30_min'],
    [[9300], '2_h 35_min'],
    [[10800], '3_h'],
  ],
  about: [
    [[2700], 'about 45_min'],
    [[3900], 'about 1_h 05_min'],
  ],
  stepGoal: [
    [[{ type: 'distance', metres: 400 }, 'km'], '400_m'],
    [[{ type: 'distance', metres: 999.5 }, 'km'], '1_km'],
    [[{ type: 'distance', metres: 999.4 }, 'km'], '999_m'],
    [[{ type: 'distance', metres: 1500 }, 'km'], '1.5_km'],
    [[{ type: 'distance', metres: 800 }, 'mi'], '800_m'],
    [[{ type: 'distance', metres: 1000 }, 'mi'], '1000_m'],
    [[{ type: 'distance', metres: 804.672 }, 'mi'], '0.5_mi'],
    [[{ type: 'distance', metres: 2000 }, 'mi'], '1.2_mi'],
    [[{ type: 'time', seconds: 89.6 }, 'km'], '90_s'],
    [[{ type: 'time', seconds: 119.6 }, 'km'], '2_min'],
    [[{ type: 'time', seconds: 180 }, 'km'], '3_min'],
    [[{ type: 'time', seconds: 210 }, 'km'], '3:30_min'],
    [[{ type: 'open' }, 'km'], 'open'],
  ],
  raceTime: [
    [[0], '0:00'],
    [[59.6], '1:00'],
    [[3080], '51:20'],
    [[3599], '59:59'],
    [[3599.5], '1:00:00'],
    [[3600], '1:00:00'],
    [[11645], '3:14:05'],
  ],
  raceRange: [
    [[2900, 3050], '48:20–50:50'],
    [[3590, 3610], '59:50–1:00:10'],
  ],
  date: [
    [['2026-09-05', 'day'], '5'],
    [['2026-09-05', 'short'], '5 Sep'],
    [['2026-09-05', 'long'], 'Sat 5 Sep 2026'],
    [['2026-09-05', 'full'], 'Saturday 5 September'],
    [['2026-09-05', 'weekday'], 'Sat'],
    [['2026-09-05', 'dayName'], 'Saturday'],
    [['2026-09-05', 'dayMonth'], '5 September'],
    [['2026-12-31', 'long'], 'Thu 31 Dec 2026'],
    [['2027-01-01', 'long'], 'Fri 1 Jan 2027'],
    [['2028-02-29', 'full'], 'Tuesday 29 February'],
    [['2026-09-05', 'shortYear'], '5 Sep 2026'],
    [['2026-09-05', 'dayMonthYear'], '5 September 2026'],
    [['2026-09-05', 'monthYear'], 'September 2026'],
    [['2026-09-05', 'weekdayDay'], 'Sat 5'],
    [['2026-09-05', 'weekdayShort'], 'Sat 5 Sep'],
    [['2026-09-05', 'dayNameShort'], 'Saturday 5 Sep'],
  ],
  dateRange: [
    [['2026-12-23', '2026-12-23'], '23 Dec'],
    [['2026-12-23', '2026-12-29'], '23–29 Dec'],
    [['2026-11-30', '2026-12-06'], '30 Nov–6 Dec'],
    [['2026-12-30', '2027-01-03'], '30 Dec–3 Jan'],
    [['2026-12-01', '2027-12-03'], '1 Dec 2026–3 Dec 2027'],
  ],
};

const rows = Object.entries(TODAY).flatMap(([name, cases]) =>
  cases.map(([args, text]) => ({ name: name as FormatterName, args, text })),
);
const call = (group: object, name: string, args: readonly unknown[]): unknown =>
  (group as Record<string, (...args: readonly unknown[]) => unknown>)[name]?.(...args);

describe('formats without a region', () => {
  it.each(rows)('$name $args is $text', ({ name, args, text }) => {
    expect(call(f(), name, args)).toBe(plain(text));
  });

  it.each(rows.filter(({ name }) => name in f().unbroken))(
    'keeps the numbers of $name $args with their units',
    ({ name, args, text }) => {
      expect(call(f().unbroken, name, args)).toBe(kept(text));
    },
  );

  it('groups whole numbers from four digits on', () => {
    expect([0, 999, 1234, 12345, 1234567].map(f().whole)).toEqual([
      '0',
      '999',
      '1,234',
      '12,345',
      '1,234,567',
    ]);
  });

  it('formats temperatures, elevations and VDOT', () => {
    expect(f().temperature(31, 'C')).toBe('31 °C');
    expect(f().temperature(88, 'F')).toBe('88 °F');
    expect(f().elevation(2500, 'm')).toBe('2,500 m');
    expect(f().elevation(8203, 'ft')).toBe('8,203 ft');
    expect(f().vdot(45)).toBe('45.0');
    expect(f().vdot(45.26)).toBe('45.3');
  });

  it('names units, weekdays and months', () => {
    expect([f().paceUnit('km'), f().paceUnit('mi')]).toEqual(['/km', '/mi']);
    expect([f().speedUnit('km'), f().speedUnit('mi')]).toEqual(['km/h', 'mph']);
    expect([f().weekday('mon', 'short'), f().weekday('sun', 'long')]).toEqual(['Mon', 'Sunday']);
    expect([f().month(0, 'short'), f().month(11, 'long')]).toEqual(['Jan', 'December']);
  });

  it('shortens weekdays and months to a letter', () => {
    expect([f().weekday('tue', 'narrow'), f().month(1, 'narrow')]).toEqual(['T', 'F']);
  });

  it('rolls a day that does not exist over to the next month', () => {
    expect(f().date('2027-02-30', 'weekdayShort')).toBe('Tue 2 Mar');
  });

  it('names a month alone', () => {
    expect(f().date('2026-12', 'monthYear')).toBe('December 2026');
  });

  it('refuses a month outside the year', () => {
    expect(() => f().month(12, 'short')).toThrow(RangeError);
  });
});

describe('measures in parts', () => {
  // Numbers in brackets, words bare
  const marked = (parts: Measure) => parts.map((p) => (p.num ? `[${p.text}]` : p.text));

  it.each<[string, Measure, string[]]>([
    ['pace', f().paceWithUnitParts(300, 'km'), ['[5:00]', '/km']],
    ['pace range', f().paceRangeParts({ fast: 299, slow: 309 }, 'km'), ['[4:59–5:09]', '/km']],
    ['pace ceiling', f().paceCeilingParts(370, 'km'), ['no faster than', '[6:10]', '/km']],
    ['speed', f().speedParts(300, 'mi'), ['[7.5]', 'mph']],
    ['speed ceiling', f('DE').speedCeilingParts(370, 'km'), ['up to', '[9,7]', 'km/h']],
    ['volume', f().volumeParts(1_418_200, 'km'), ['[1,418]', 'km']],
    [
      'speed range',
      f('DE').speedRangeParts({ fast: 300, slow: 308 }, 'km'),
      ['[11,7–12,0]', 'km/h'],
    ],
    ['distance', f('DE').distanceParts(5200, 'km'), ['[5,2]', 'km']],
    ['race named in a letter', f().raceDistanceParts(10_000, 'mi'), ['[10K]']],
    ['race named in words', f().raceDistanceParts(21_097.5, 'mi'), ['Half marathon']],
    ['approximate duration', f().aboutParts(3900), ['about', '[1]', 'h', '[05]', 'min']],
    ['activity time', f().activityTimeParts(10_920), ['[3]', 'h', '[02]']],
    ['timed step', f().stepGoalParts({ type: 'time', seconds: 210 }, 'km'), ['[3:30]', 'min']],
    ['open step', f().stepGoalParts({ type: 'open' }, 'km'), ['open']],
    ['race range', f().raceRangeParts(2900, 3050), ['[48:20–50:50]']],
    ['grouped elevation', f('HU').elevationParts(2500, 'm'), ['[2\u00a0500]', 'm']],
    ['any number and unit', f().measureParts('142', 'bpm'), ['[142]', 'bpm']],
  ])('splits a %s', (_, parts, expected) => {
    expect(marked(parts)).toEqual(expected);
  });
});

describe('formats by region', () => {
  it('follows the separators of the region', () => {
    expect(f('DE').distance(5200, 'km')).toBe('5,2 km');
    expect(f('DE').runDistance(5000, 'km')).toBe('5,00 km');
    expect(f('DE').speed(300, 'km')).toBe('12,0 km/h');
    expect(f('DE').vdot(45.2)).toBe('45,2');
    expect(f('DE').whole(1234)).toBe('1.234');
    expect(f('DE').volume(34_340, 'km')).toBe('34,3 km');
    expect(f('DE').volume(1_418_200, 'km')).toBe('1.418 km');
    expect(f('HU').whole(12345)).toBe('12\u00a0345');
    expect(f('IE').distance(5200, 'km')).toBe('5.2 km');
    expect(f('US').whole(1234)).toBe('1,234');
    expect([f('DE').decimalSeparator, f('IE').decimalSeparator, f().decimalSeparator]).toEqual([
      ',',
      '.',
      '.',
    ]);
  });

  it('uses Latin digits everywhere', () => {
    expect(f('AE').whole(12345)).toBe('12,345');
    expect(f('EG').whole(12345)).toBe('12,345');
  });

  it('puts the month first in the US only', () => {
    const styles = ['day', 'short', 'long', 'full', 'weekday', 'dayName', 'dayMonth'] as const;
    expect(styles.map((style) => f('US').date('2026-12-21', style))).toEqual([
      '21',
      'Dec 21',
      'Mon, Dec 21, 2026',
      'Monday, December 21',
      'Mon',
      'Monday',
      'December 21',
    ]);
    expect(f('GB').date('2026-12-21', 'short')).toBe('21 Dec');
    expect(f('CA').date('2026-12-21', 'short')).toBe('21 Dec');
    const joint = ['shortYear', 'dayMonthYear', 'monthYear', 'weekdayDay', 'weekdayShort'] as const;
    expect([...joint, 'dayNameShort' as const].map((s) => f('US').date('2026-12-21', s))).toEqual([
      'Dec 21, 2026',
      'December 21, 2026',
      'December 2026',
      'Mon 21',
      'Mon, Dec 21',
      'Monday, Dec 21',
    ]);
    expect(f('US').dateRange('2026-12-21', '2026-12-21')).toBe('Dec 21');
    expect(f('US').dateRange('2026-12-21', '2026-12-24')).toBe('Dec 21–24');
    expect(f('US').dateRange('2026-12-30', '2027-01-03')).toBe('Dec 30–Jan 3');
    expect(f('US').dateRange('2026-12-01', '2027-12-03')).toBe('Dec 1, 2026–Dec 3, 2027');
  });

  it('never changes a pace or a time', () => {
    expect(f('DE').paceRange({ fast: 299, slow: 309 }, 'km')).toBe('4:59–5:09 /km');
    expect(f('DE').raceTime(11645)).toBe('3:14:05');
  });

  it.each(['XX', 'ZZ', '999', '../', '', 'de', 'DE-u-nu-arab', 'DEU', '12'])(
    'formats region "%s" like no region',
    (region) => {
      expect(f(region).whole(12345)).toBe('12,345');
      expect(f(region).distance(5200, 'km')).toBe('5.2 km');
      expect(f(region).date('2026-12-21', 'short')).toBe('21 Dec');
    },
  );
});

describe('numbers', () => {
  it('rounds as toFixed does, and never shows a negative zero', () => {
    const { decimal, trimmed } = numbers('en-GB');
    expect([0.35, 1.45, 10.35].map((n) => decimal(n, 1))).toEqual(['0.3', '1.4', '10.3']);
    expect(decimal(1.005, 2)).toBe('1.00');
    expect([decimal(-0.04, 1), trimmed(-0.04, 1)]).toEqual(['0.0', '0']);
  });

  it('groups only whole numbers', () => {
    const { decimal, trimmed, whole } = numbers('de-DE');
    expect([decimal(1234.5, 2), trimmed(1234.5, 2), whole(1234.5)]).toEqual([
      '1234,50',
      '1234,5',
      '1.235',
    ]);
  });

  it('makes its formatters once per locale', () => {
    expect(numbers('fr-FR')).toBe(numbers('fr-FR'));
  });
});
