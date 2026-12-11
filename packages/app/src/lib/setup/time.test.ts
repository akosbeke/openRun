import { formatTime, parseTime } from './time';

describe('parseTime', () => {
  it('reads minutes and seconds', () => {
    expect(parseTime('52:00')).toBe(3120);
    expect(parseTime('5:07')).toBe(307);
  });

  it('reads hours, minutes and seconds', () => {
    expect(parseTime('1:45:30')).toBe(6330);
  });

  it('ignores surrounding spaces', () => {
    expect(parseTime(' 52:00 ')).toBe(3120);
  });

  it.each(['5:7', '', 'abc', '52', '52:60', '1:5:30', '0:00', '1:2:3:4', '-5:00'])(
    'rejects %j',
    (text) => {
      expect(parseTime(text)).toBeNull();
    },
  );
});

describe('formatTime', () => {
  it('writes seconds as m:ss or h:mm:ss', () => {
    expect(formatTime(3120)).toBe('52:00');
    expect(formatTime(307)).toBe('5:07');
    expect(formatTime(6330)).toBe('1:45:30');
  });
});
