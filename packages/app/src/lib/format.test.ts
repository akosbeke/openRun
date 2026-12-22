import { textFor } from '@openrun/text';
import { activityDistance, activitySize, climbText, formatLog } from './format';

const text = textFor('en');

describe('activityDistance', () => {
  it('shows a recorded distance, and nothing for one that shows as zero', () => {
    expect(activityDistance(8020, 'km', text)).toBe('8.02 km');
    expect(activityDistance(5, 'km', text)).toBe('0.01 km');
    expect(activityDistance(4, 'km', text)).toBeUndefined();
    expect(activityDistance(5, 'mi', text)).toBeUndefined();
    expect(activityDistance(undefined, 'km', text)).toBeUndefined();
  });
});

describe('climbText', () => {
  it('shows a climb, and nothing for one that rounds to zero', () => {
    expect(climbText(42.4, 'km', text)).toBe('42 m');
    expect(climbText(0.4, 'km', text)).toBeUndefined();
    expect(climbText(0.4, 'mi', text)).toBe('1 ft');
    expect(climbText(0.1, 'mi', text)).toBeUndefined();
    expect(climbText(undefined, 'km', text)).toBeUndefined();
  });
});

describe('activitySize', () => {
  it('is the distance, or the time without one', () => {
    expect(activitySize({ distanceM: 8020, durationS: 3600 }, 'km', text)).toBe('8.02 km');
    expect(activitySize({ distanceM: 0, durationS: 3600 }, 'km', text)).toBe('1 h 00');
  });
});

describe('formatLog', () => {
  it('names a skip for being tired or sore', () => {
    expect(
      formatLog(
        {
          sessionId: '2026-11-26-run-1',
          date: '2026-11-26',
          status: 'skipped',
          skipReason: 'tiredOrSore',
        },
        text,
      ),
    ).toBe('Skipped · tired or sore');
  });
});
