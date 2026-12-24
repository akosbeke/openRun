import type { CalendarEntry } from '@plansays/training';
import { calendarText, type IcalEvent } from './ical.js';

const STAMP = new Date('2026-12-24T10:11:12.345Z');
const BERLIN = 'Europe/Berlin';
type When = CalendarEntry['when'];

const text = (
  events: readonly IcalEvent[],
  timeZone: string | undefined = undefined,
  name = 'Plan Says Run',
) => calendarText({ name, events, stamp: STAMP, timeZone });
const unfold = (ical: string) => ical.replaceAll('\r\n ', '');
const linesOf = (ical: string) => unfold(ical).split('\r\n').slice(0, -1);
const eventAt = (when: When): IcalEvent => ({ uid: 'u1', title: 'Easy run', when });

/** The lines of the event with this time. */
function eventLines(when: When, timeZone?: string): string[] {
  const lines = linesOf(text([eventAt(when)], timeZone));
  return lines.slice(lines.indexOf('BEGIN:VEVENT'), lines.indexOf('END:VEVENT') + 1);
}
const timesOf = (when: When, timeZone?: string) =>
  eventLines(when, timeZone).filter((l) => /^DT(START|END)/.test(l));

/** The lines from BEGIN:VTIMEZONE to its end; none without one. */
function zoneLines(whens: readonly When[], timeZone?: string): string[] {
  const lines = linesOf(text(whens.map(eventAt), timeZone));
  const from = lines.indexOf('BEGIN:VTIMEZONE');
  return from === -1 ? [] : lines.slice(from, lines.indexOf('END:VTIMEZONE') + 1);
}

const DAY: When = { kind: 'day', date: '2027-01-31' };
const local = (date: `${number}-${number}-${number}`, time: string, durationS = 3600): When => ({
  kind: 'local',
  date,
  time,
  durationS,
});
const EXACT: When = {
  kind: 'exact',
  start: '2026-12-24T05:30:00.000Z',
  end: '2026-12-24T06:15:30.900Z',
};

describe('the calendar', () => {
  const HEAD = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Plan Says Run//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Plan Says Run',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  it('is only its frame without events', () => {
    expect(text([], BERLIN)).toBe([...HEAD, 'END:VCALENDAR', ''].join('\r\n'));
  });

  it('holds each event between its frame, every line ending in CRLF', () => {
    const events = [
      { ...eventAt(DAY), description: 'Run 5 km' },
      { ...eventAt(EXACT), uid: 'u2' },
    ];
    expect(text(events, BERLIN)).toBe(
      [
        ...HEAD,
        'BEGIN:VEVENT',
        'UID:u1',
        'DTSTAMP:20261224T101112Z',
        'DTSTART;VALUE=DATE:20270131',
        'DTEND;VALUE=DATE:20270201',
        'SUMMARY:Easy run',
        'DESCRIPTION:Run 5 km',
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:u2',
        'DTSTAMP:20261224T101112Z',
        'DTSTART:20261224T053000Z',
        'DTEND:20261224T061530Z',
        'SUMMARY:Easy run',
        'TRANSP:OPAQUE',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
  });

  it('is the same text for the same input', () => {
    const events = [eventAt(local('2027-01-31', '18:00')), eventAt(EXACT)];
    expect(text(events, BERLIN)).toBe(text(events, BERLIN));
  });
});

describe('a planned time', () => {
  it('is in the zone of the runner, and busy', () => {
    const lines = eventLines(local('2027-01-31', '18:00'), BERLIN);
    expect(lines).toContain('DTSTART;TZID=Europe/Berlin:20270131T180000');
    expect(lines).toContain('DTEND;TZID=Europe/Berlin:20270131T190000');
    expect(lines).toContain('TRANSP:OPAQUE');
  });

  it('stays local without a zone', () => {
    const when = local('2027-01-31', '23:30');
    expect(timesOf(when)).toEqual(['DTSTART:20270131T233000', 'DTEND:20270201T003000']);
    expect(zoneLines([when])).toEqual([]);
  });

  it.each([
    ['over the spring change', '2027-03-28', '01:30', 3600, '20270328T013000', '20270328T033000'],
    [
      'at a time that is skipped',
      '2027-03-28',
      '02:30',
      3600,
      '20270328T023000',
      '20270328T043000',
    ],
    [
      'right after the spring change',
      '2027-03-28',
      '03:00',
      3600,
      '20270328T030000',
      '20270328T040000',
    ],
    ['over the autumn change', '2027-10-31', '01:30', 9000, '20271031T013000', '20271031T030000'],
    [
      'at a time that is there twice',
      '2027-10-31',
      '02:30',
      5400,
      '20271031T023000',
      '20271031T030000',
    ],
    [
      'right after the autumn change',
      '2027-10-31',
      '03:00',
      3600,
      '20271031T030000',
      '20271031T040000',
    ],
  ] as const)('%s keeps its start and its real duration', (_what, date, time, s, start, end) => {
    expect(timesOf(local(date, time, s), BERLIN)).toEqual([
      `DTSTART;TZID=Europe/Berlin:${start}`,
      `DTEND;TZID=Europe/Berlin:${end}`,
    ]);
  });

  // The local time alone would mean the first 02:15, before the start
  it('ends in UTC when its local end is the second of two', () => {
    expect(timesOf(local('2027-10-31', '02:30', 2700), BERLIN)).toEqual([
      'DTSTART;TZID=Europe/Berlin:20271031T023000',
      'DTEND:20271031T011500Z',
    ]);
  });

  it('quotes a zone that is an offset', () => {
    expect(timesOf(local('2027-01-31', '18:00'), '+05:30')[0]).toBe(
      'DTSTART;TZID="+05:30":20270131T180000',
    );
  });
});

it('gives a run without a length no end, as an end has to be after the start', () => {
  const { start } = EXACT as { start: string };
  expect(timesOf({ kind: 'exact', start, end: start })).toEqual(['DTSTART:20261224T053000Z']);
});

describe('the time zone', () => {
  it('is left out when no planned time uses it', () => {
    expect(zoneLines([DAY, EXACT], BERLIN)).toEqual([]);
  });

  it('has the offset at the first planned time and every change up to the last', () => {
    // The first by time, not by place in the list
    const whens = [local('2027-04-10', '18:00'), DAY, local('2027-01-31', '18:00')];
    expect(zoneLines(whens, BERLIN)).toEqual([
      'BEGIN:VTIMEZONE',
      'TZID:Europe/Berlin',
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0100',
      'END:STANDARD',
      'BEGIN:DAYLIGHT',
      'DTSTART:20270328T020000',
      'TZOFFSETFROM:+0100',
      'TZOFFSETTO:+0200',
      'END:DAYLIGHT',
      'END:VTIMEZONE',
    ]);
  });

  it('starts with daylight saving time in summer', () => {
    const whens = [local('2027-07-01', '18:00'), local('2027-11-10', '18:00')];
    expect(zoneLines(whens, BERLIN).filter((l) => /^(BEGIN|DTSTART|TZOFF)/.test(l))).toEqual([
      'BEGIN:VTIMEZONE',
      'BEGIN:DAYLIGHT',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0200',
      'BEGIN:STANDARD',
      'DTSTART:20271031T030000',
      'TZOFFSETFROM:+0200',
      'TZOFFSETTO:+0100',
    ]);
  });

  it('has a change during the last event', () => {
    expect(zoneLines([local('2027-03-28', '01:30')], BERLIN)).toContain('DTSTART:20270328T020000');
  });

  /** The start of each event as an instant, by the VTIMEZONE alone, as RFC 5545 reads it. */
  function startsOf(whens: readonly When[], timeZone: string): string[] {
    const ms = (value: string) =>
      Date.parse(value.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:$6Z'));
    const offset = (value: string) => {
      const [, sign, h, m, s] = /^([+-])(\d\d)(\d\d)(\d\d)?$/.exec(value) ?? [];
      return Number(`${sign}1`) * (Number(h) * 3600 + Number(m) * 60 + Number(s ?? 0)) * 1000;
    };
    const lines = linesOf(text(whens.map(eventAt), timeZone));
    const valuesOf = (name: string) =>
      lines.filter((l) => l.startsWith(name)).map((l) => l.slice(name.length));
    const from = valuesOf('TZOFFSETFROM:').map(offset);
    const to = valuesOf('TZOFFSETTO:').map(offset);
    const parts = valuesOf('DTSTART:').map((v, i) => ({
      local: ms(v),
      from: from[i] ?? NaN,
      to: to[i] ?? NaN,
    }));
    expect(parts.map((p) => p.local)).toEqual(parts.map((p) => p.local).sort((a, b) => a - b));
    return valuesOf(`DTSTART;TZID=${timeZone}:`).map((v) => {
      const local = ms(v);
      // A skipped time, and the first of two, have the offset before the change
      const part = parts.filter((p) => p.local + Math.max(0, p.to - p.from) <= local).at(-1);
      if (!part) throw new Error('No offset for this time');
      return new Date(local - part.to).toISOString();
    });
  }

  it('has the change that skips the time of the first event', () => {
    const when = local('2027-03-28', '02:30');
    expect(zoneLines([when], BERLIN)).toContain('DTSTART:20270328T020000');
    expect(startsOf([when], BERLIN)).toEqual(['2027-03-28T01:30:00.000Z']);
  });

  it('gives each event its offset when the time between them is long', () => {
    const whens = [
      local('1000-12-06', '10:00'),
      local('1965-07-01', '10:00'),
      local('2026-07-01', '10:00'),
      local('2027-01-31', '10:00'),
      local('2030-01-31', '10:00'),
      local('2035-03-25', '02:30'),
      local('8990-07-05', '10:00'),
    ];
    expect(startsOf(whens, BERLIN)).toEqual([
      '1000-12-06T09:06:32.000Z',
      '1965-07-01T09:00:00.000Z',
      '2026-07-01T08:00:00.000Z',
      '2027-01-31T09:00:00.000Z',
      '2030-01-31T09:00:00.000Z',
      '2035-03-25T01:30:00.000Z',
      '8990-07-05T08:00:00.000Z',
    ]);
  });

  // Each look at an offset is slow, and a request needs no sign-in
  it('takes no more work for a longer time between the events', () => {
    const looks = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    text([local('1000-12-06', '10:00'), local('8990-07-05', '10:00')].map(eventAt), BERLIN);
    expect(looks.mock.calls.length).toBeGreaterThan(0);
    expect(looks.mock.calls.length).toBeLessThan(1000);
    looks.mockRestore();
  });

  it('has the changes of the southern half and west of Greenwich', () => {
    const sydney = [local('2027-01-31', '18:00'), local('2027-05-01', '18:00')];
    expect(zoneLines(sydney, 'Australia/Sydney').slice(2)).toEqual([
      'BEGIN:DAYLIGHT',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+1100',
      'TZOFFSETTO:+1100',
      'END:DAYLIGHT',
      'BEGIN:STANDARD',
      'DTSTART:20270404T030000',
      'TZOFFSETFROM:+1100',
      'TZOFFSETTO:+1000',
      'END:STANDARD',
      'END:VTIMEZONE',
    ]);
    const newYork = [local('2027-03-01', '18:00'), local('2027-04-01', '18:00')];
    expect(zoneLines(newYork, 'America/New_York')).toEqual(
      expect.arrayContaining(['DTSTART:20270314T020000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400']),
    );
  });

  it.each([
    ['Asia/Kolkata', '+0530'],
    ['UTC', '+0000'],
  ])('has one part when it has no changes: %s', (zone, offset) => {
    const whens = [local('2027-01-31', '18:00'), local('2027-12-31', '18:00')];
    expect(zoneLines(whens, zone)).toEqual([
      'BEGIN:VTIMEZONE',
      `TZID:${zone}`,
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      `TZOFFSETFROM:${offset}`,
      `TZOFFSETTO:${offset}`,
      'END:STANDARD',
      'END:VTIMEZONE',
    ]);
  });
});

describe('words', () => {
  const summary = (title: string) =>
    linesOf(text([{ ...eventAt(DAY), title }])).find((l) => l.startsWith('SUMMARY:'));

  it.each([
    ['Berlin, 10 km; fun', String.raw`Berlin\, 10 km\; fun`],
    [String.raw`a\b\n`, String.raw`a\\b\\n`],
    ['a\nb\r\nc\rd', String.raw`a\nb\nc\nd`],
    ['a\u0000b\u0007c\u007fd', 'abcd'],
    ['Futás 🏃 "10:00"', 'Futás 🏃 "10:00"'],
  ])('are escaped: %j', (title, written) => {
    expect(summary(title)).toBe(`SUMMARY:${written}`);
  });

  it('are escaped in the description and the name of the calendar too', () => {
    const lines = linesOf(text([{ ...eventAt(DAY), description: 'a,\nb' }], undefined, 'x;y'));
    expect(lines).toContain(String.raw`DESCRIPTION:a\,\nb`);
    expect(lines).toContain(String.raw`X-WR-CALNAME:x\;y`);
  });

  it.each(['ő', '🏃', 'a', 'aő🏃'])('fold at 75 octets, never inside a character: %s', (part) => {
    for (const shift of ['', 'x', 'xx', 'xxx']) {
      const title = shift + part.repeat(100);
      const written = text([{ ...eventAt(DAY), title }]);
      expect(written).not.toContain('\ufffd');
      const lines = written.split('\r\n');
      expect(Math.max(...lines.map((l) => Buffer.byteLength(l)))).toBeLessThanOrEqual(75);
      expect(Math.max(...lines.map((l) => Buffer.byteLength(l)))).toBeGreaterThan(71);
      expect(linesOf(written)).toContain(`SUMMARY:${title}`);
    }
  });

  it('are not folded when the line has exactly 75 octets', () => {
    const title = 'a'.repeat(75 - 'SUMMARY:'.length);
    expect(text([{ ...eventAt(DAY), title }])).toContain(`\r\nSUMMARY:${title}\r\n`);
  });
});
