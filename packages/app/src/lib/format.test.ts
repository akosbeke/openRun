import {
  formatAbout,
  formatDate,
  formatDateRange,
  formatDuration,
  formatKm,
  formatLog,
  formatPace,
  formatPaceCeiling,
  formatPaceRange,
  formatRaceRange,
  formatRaceTime,
  formatRunKm,
  formatSpeed,
  formatSpeedRange,
  formatStepGoal,
  splitMeasure,
} from './format';

describe('pace', () => {
  it('shows minutes and seconds per km', () => {
    expect(formatPace(299)).toBe('4:59');
    expect(formatPace(360)).toBe('6:00');
  });

  it('rolls 60 seconds over into the next minute', () => {
    expect(formatPace(299.6)).toBe('5:00');
  });

  it('shows a range with an en dash', () => {
    expect(formatPaceRange({ fast: 299, slow: 309 })).toBe('4:59–5:09 /km');
  });

  it('shows a ceiling as no faster than', () => {
    expect(formatPaceCeiling(370)).toBe('no faster than 6:10 /km');
  });
});

describe('speed', () => {
  it('converts pace to km/h with one decimal', () => {
    expect(formatSpeed(300)).toBe('12.0 km/h');
  });

  it('lists the lower speed (slow pace) first', () => {
    expect(formatSpeedRange({ fast: 300, slow: 308 })).toBe('11.7–12.0 km/h');
  });
});

describe('distance', () => {
  it('drops a trailing .0', () => {
    expect(formatKm(8000)).toBe('8 km');
  });

  it('keeps one decimal otherwise', () => {
    expect(formatKm(8500)).toBe('8.5 km');
    expect(formatKm(6149)).toBe('6.1 km');
  });

  it('does not show 10.0 after rounding up', () => {
    expect(formatKm(9960)).toBe('10 km');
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
    expect(formatStepGoal({ type: 'distance', metres: 1000 })).toBe('1 km');
    expect(formatStepGoal({ type: 'distance', metres: 1500 })).toBe('1.5 km');
  });

  it('shows distances under 1 km in metres', () => {
    expect(formatStepGoal({ type: 'distance', metres: 400 })).toBe('400 m');
  });

  it('rounds fractional metres and seconds', () => {
    expect(formatStepGoal({ type: 'distance', metres: 399.6 })).toBe('400 m');
    expect(formatStepGoal({ type: 'time', seconds: 89.6 })).toBe('90 s');
  });

  it('shows times under two minutes in seconds', () => {
    expect(formatStepGoal({ type: 'time', seconds: 90 })).toBe('90 s');
  });

  it('shows whole minutes plainly and others as m:ss', () => {
    expect(formatStepGoal({ type: 'time', seconds: 180 })).toBe('3 min');
    expect(formatStepGoal({ type: 'time', seconds: 210 })).toBe('3:30 min');
  });

  it('shows an open step as open', () => {
    expect(formatStepGoal({ type: 'open' })).toBe('open');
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

describe('formatRunKm', () => {
  it('shows a recorded distance with two decimals', () => {
    expect(formatRunKm(5000)).toBe('5.00 km');
    expect(formatRunKm(8344)).toBe('8.34 km');
  });
});
