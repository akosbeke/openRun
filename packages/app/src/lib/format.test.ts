import { ACTIVITY_TYPES } from '@openrun/engine';
import {
  activityName,
  activityNoun,
  formatAbout,
  formatActivityTime,
  formatClimb,
  formatDate,
  formatDateRange,
  formatDuration,
  formatDistance,
  formatHoursMinutes,
  formatLog,
  formatPace,
  formatPaceCeiling,
  formatPaceRange,
  formatRaceDistance,
  formatRaceRange,
  formatRaceTime,
  formatRunDistance,
  formatSpeed,
  formatSpeedRange,
  formatStepGoal,
  paceUnit,
  speedUnit,
  splitMeasure,
  unbroken,
} from './format';

describe('pace', () => {
  it('shows minutes and seconds per km', () => {
    expect(formatPace(299, 'km')).toBe('4:59');
    expect(formatPace(360, 'km')).toBe('6:00');
  });

  it('rolls 60 seconds over into the next minute', () => {
    expect(formatPace(299.6, 'km')).toBe('5:00');
  });

  it('shows a range with an en dash', () => {
    expect(formatPaceRange({ fast: 299, slow: 309 }, 'km')).toBe('4:59–5:09 /km');
  });

  it('shows a ceiling as no faster than', () => {
    expect(formatPaceCeiling(370, 'km')).toBe('no faster than 6:10 /km');
  });
});

describe('speed', () => {
  it('converts pace to km/h with one decimal', () => {
    expect(formatSpeed(300, 'km')).toBe('12.0 km/h');
  });

  it('lists the lower speed (slow pace) first', () => {
    expect(formatSpeedRange({ fast: 300, slow: 308 }, 'km')).toBe('11.7–12.0 km/h');
  });
});

describe('distance', () => {
  it('drops a trailing .0', () => {
    expect(formatDistance(8000, 'km')).toBe('8 km');
  });

  it('keeps one decimal otherwise', () => {
    expect(formatDistance(8500, 'km')).toBe('8.5 km');
    expect(formatDistance(6149, 'km')).toBe('6.1 km');
  });

  it('does not show 10.0 after rounding up', () => {
    expect(formatDistance(9960, 'km')).toBe('10 km');
  });
});

describe('duration', () => {
  it('shows minutes under an hour', () => {
    expect(formatDuration(2700)).toBe('45 min');
  });

  it('shows hours with zero-padded minutes', () => {
    expect(formatDuration(3900)).toBe('1 h 05 min');
    expect(formatDuration(3600)).toBe('1 h 00 min');
  });

  it('rolls rounded minutes over into the hour', () => {
    expect(formatDuration(3570)).toBe('1 h 00 min');
  });

  it('prefixes an approximation', () => {
    expect(formatAbout(2700)).toBe('about 45 min');
  });
});

describe('step goal', () => {
  it('shows distances of 1 km or more in km', () => {
    expect(formatStepGoal({ type: 'distance', metres: 1000 }, 'km')).toBe('1 km');
    expect(formatStepGoal({ type: 'distance', metres: 1500 }, 'km')).toBe('1.5 km');
  });

  it('shows distances under 1 km in metres', () => {
    expect(formatStepGoal({ type: 'distance', metres: 400 }, 'km')).toBe('400 m');
  });

  it('rounds fractional metres and seconds', () => {
    expect(formatStepGoal({ type: 'distance', metres: 399.6 }, 'km')).toBe('400 m');
    expect(formatStepGoal({ type: 'time', seconds: 89.6 }, 'km')).toBe('90 s');
  });

  it('shows times under two minutes in seconds', () => {
    expect(formatStepGoal({ type: 'time', seconds: 90 }, 'km')).toBe('90 s');
  });

  it('shows whole minutes plainly and others as m:ss', () => {
    expect(formatStepGoal({ type: 'time', seconds: 180 }, 'km')).toBe('3 min');
    expect(formatStepGoal({ type: 'time', seconds: 210 }, 'km')).toBe('3:30 min');
  });

  it('shows an open step as open', () => {
    expect(formatStepGoal({ type: 'open' }, 'km')).toBe('open');
  });
});

describe('race time', () => {
  it('shows m:ss under an hour and h:mm:ss otherwise', () => {
    expect(formatRaceTime(3080)).toBe('51:20');
    expect(formatRaceTime(11645)).toBe('3:14:05');
  });
});

describe('race range', () => {
  it('joins the fast and slow times with an en dash', () => {
    expect(formatRaceRange(2900, 3050)).toBe('48:20–50:50');
  });
});

describe('date', () => {
  it('formats each style', () => {
    expect(formatDate('2026-12-11', 'day')).toBe('11');
    expect(formatDate('2026-12-11', 'short')).toBe('11 Dec');
    expect(formatDate('2026-12-11', 'long')).toBe('Fri 11 Dec 2026');
    expect(formatDate('2026-12-11', 'weekday')).toBe('Fri');
    expect(formatDate('2026-12-11', 'dayName')).toBe('Friday');
    expect(formatDate('2026-11-26', 'full')).toBe('Thursday 26 November');
    expect(formatDate('2027-03-14', 'dayMonth')).toBe('14 March');
    expect(formatDate('2027-01-24', 'long')).toBe('Sun 24 Jan 2027');
  });

  it('uses three-letter months for September', () => {
    expect(formatDate('2026-09-05', 'short')).toBe('5 Sep');
    expect(formatDate('2026-09-09', 'long')).toBe('Wed 9 Sep 2026');
  });

  it('does not shift a date near midnight UTC by the machine time zone', () => {
    expect(formatDate('2026-12-31', 'short')).toBe('31 Dec');
  });
});

describe('splitMeasure', () => {
  it('separates numbers from units', () => {
    expect(splitMeasure('4:42–5:02 /km')).toEqual({
      prefix: '',
      parts: [
        { text: '4:42–5:02', num: true },
        { text: '/km', num: false },
      ],
    });
    expect(splitMeasure('11.9–12.8 km/h').parts).toEqual([
      { text: '11.9–12.8', num: true },
      { text: 'km/h', num: false },
    ]);
  });

  it('keeps a grouped number in one part', () => {
    expect(splitMeasure('1,418 km').parts).toEqual([
      { text: '1,418', num: true },
      { text: 'km', num: false },
    ]);
  });

  it('keeps mile units as text and a race name as a number', () => {
    expect(splitMeasure('5.5 mi').parts).toEqual([
      { text: '5.5', num: true },
      { text: 'mi', num: false },
    ]);
    expect(splitMeasure('no faster than 9:39 /mi')).toEqual({
      prefix: 'no faster than',
      parts: [
        { text: '9:39', num: true },
        { text: '/mi', num: false },
      ],
    });
    expect(splitMeasure('7.2–7.5 mph').parts).toEqual([
      { text: '7.2–7.5', num: true },
      { text: 'mph', num: false },
    ]);
    expect(splitMeasure('5K').parts).toEqual([{ text: '5K', num: true }]);
  });

  it('keeps the words before the first number as a prefix', () => {
    expect(splitMeasure('about 1 h 05 min')).toEqual({
      prefix: 'about',
      parts: [
        { text: '1', num: true },
        { text: 'h', num: false },
        { text: '05', num: true },
        { text: 'min', num: false },
      ],
    });
    expect(splitMeasure('no faster than 5:27 /km').prefix).toBe('no faster than');
  });

  it('treats text without a number as a single word part', () => {
    expect(splitMeasure('open')).toEqual({ prefix: '', parts: [{ text: 'open', num: false }] });
  });
});

describe('formatDateRange', () => {
  it('names the month once when both days share it', () => {
    expect(formatDateRange('2026-12-23', '2026-12-29')).toBe('23–29 Dec');
  });

  it('names both months when the range spans two', () => {
    expect(formatDateRange('2026-12-30', '2027-01-03')).toBe('30 Dec–3 Jan');
  });

  it('names a single day once', () => {
    expect(formatDateRange('2026-12-23', '2026-12-23')).toBe('23 Dec');
  });
});

describe('formatLog', () => {
  it('names a skip for being tired or sore', () => {
    expect(
      formatLog({
        sessionId: '2026-11-26-run-1',
        date: '2026-11-26',
        status: 'skipped',
        skipReason: 'tiredOrSore',
      }),
    ).toBe('Skipped · tired or sore');
  });
});

describe('formatRunDistance', () => {
  it('shows a recorded distance with two decimals', () => {
    expect(formatRunDistance(5000, 'km')).toBe('5.00 km');
    expect(formatRunDistance(8344, 'km')).toBe('8.34 km');
  });
});

describe('miles', () => {
  it('shows distances in miles', () => {
    expect(formatDistance(8851.392, 'mi')).toBe('5.5 mi');
    expect(formatDistance(16093.44, 'mi')).toBe('10 mi');
    expect(formatRunDistance(5000, 'mi')).toBe('3.11 mi');
  });

  it('shows paces per mile', () => {
    expect(formatPace(300, 'mi')).toBe('8:03');
    expect(formatPaceRange({ fast: 299, slow: 309 }, 'mi')).toBe('8:01–8:17 /mi');
    expect(formatPaceCeiling(360, 'mi')).toBe('no faster than 9:39 /mi');
  });

  it('shows speeds in mph', () => {
    expect(formatSpeed(300, 'mi')).toBe('7.5 mph');
    expect(formatSpeedRange({ fast: 300, slow: 310 }, 'mi')).toBe('7.2–7.5 mph');
  });

  it('names the pace and speed units', () => {
    expect([paceUnit('km'), paceUnit('mi')]).toEqual(['/km', '/mi']);
    expect([speedUnit('km'), speedUnit('mi')]).toEqual(['km/h', 'mph']);
  });

  it.each([
    [400, '400 m'],
    [800, '800 m'],
    [1000, '1000 m'],
    [1600, '1600 m'],
    [804.672, '0.5 mi'],
    [1609.344, '1 mi'],
    [2000, '1.2 mi'],
    [5000, '3.1 mi'],
    [8046.72, '5 mi'],
  ])('shows a %s m step as %s', (metres, text) => {
    expect(formatStepGoal({ type: 'distance', metres }, 'mi')).toBe(text);
  });
});

describe('formatRaceDistance', () => {
  it('shows km as a distance', () => {
    expect(formatRaceDistance(10000, 'km')).toBe('10 km');
    expect(formatRaceDistance(21097.5, 'km')).toBe('21.1 km');
  });

  it.each([
    [5000, '5K'],
    [10000, '10K'],
    [21097.5, 'Half marathon'],
    [42195, 'Marathon'],
    [15000, '9.3 mi'],
    [1609.344, '1 mi'],
  ])('names a %s m race %s in miles', (metres, text) => {
    expect(formatRaceDistance(metres, 'mi')).toBe(text);
  });
});

describe('unbroken', () => {
  it.each([
    ['no faster than 6:04 /km', 'no faster than 6:04_/km'],
    ['10.5–11.5 km/h', '10.5–11.5_km/h'],
    ['120–150 bpm', '120–150_bpm'],
    ['Easy run, 5 km', 'Easy run, 5_km'],
    ['Back squat 4 × 5', 'Back squat 4_×_5'],
    ['Side plank 3 × 40 s each side', 'Side plank 3_×_40_s each side'],
    ['1 h 05 min', '1_h 05_min'],
    ['Spring 10K 3 months', 'Spring 10K 3 months'],
  ])('keeps the numbers of "%s" with their units', (text, kept) => {
    expect(unbroken(text)).toBe(kept.replaceAll('_', '\u00a0'));
  });
});

describe('formatClimb', () => {
  it('shows whole metres in km and whole feet in miles', () => {
    expect(formatClimb(120.4, 'km')).toBe('120 m');
    expect(formatClimb(0, 'km')).toBe('0 m');
    expect(formatClimb(120, 'mi')).toBe('394 ft');
    expect(formatClimb(1200, 'mi')).toBe('3937 ft');
  });
});

describe('activityName', () => {
  it.each(ACTIVITY_TYPES)('names %s', (type) => {
    expect(activityName(type)).not.toBe('');
  });

  it('gives every type its own name', () => {
    expect(new Set(ACTIVITY_TYPES.map(activityName)).size).toBe(ACTIVITY_TYPES.length);
  });

  it('names the common ones as Health does', () => {
    expect((['hike', 'cycle', 'crossCountrySki', 'other'] as const).map(activityName)).toEqual([
      'Hike',
      'Ride',
      'Cross-country ski',
      'Workout',
    ]);
  });
});

describe('formatActivityTime', () => {
  it('shows minutes under an hour, hours and minutes from one', () => {
    expect(formatActivityTime(1800)).toBe('30 min');
    expect(formatActivityTime(10920)).toBe('3 h 02');
    expect(formatActivityTime(4500)).toBe('1 h 15');
  });

  it('never shows 0 min', () => {
    expect(formatActivityTime(20)).toBe('1 min');
  });
});

describe('formatHoursMinutes', () => {
  it('shows whole hours and minutes without padding', () => {
    expect(formatHoursMinutes(10800)).toBe('3 h');
    expect(formatHoursMinutes(9000)).toBe('2 h 30 min');
    expect(formatHoursMinutes(3900)).toBe('1 h 5 min');
    expect(formatHoursMinutes(3000)).toBe('50 min');
  });

  it('rolls rounded minutes over into the hour', () => {
    expect(formatHoursMinutes(7170)).toBe('2 h');
  });
});

describe('activityNoun', () => {
  it.each(ACTIVITY_TYPES)('has a noun for %s', (type) => {
    expect(activityNoun(type).length).toBeGreaterThan(0);
  });
});
