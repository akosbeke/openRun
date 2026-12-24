import type { CalendarEntry } from '@plansays/training';

export interface IcalEvent {
  uid: string;
  title: string;
  description?: string;
  when: CalendarEntry['when'];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_LINE_BYTES = 75;

// A local time is held as the instant it would be in UTC, so both kinds are plain milliseconds
const localMs = (date: string, time = '00:00'): number => Date.parse(`${date}T${time}:00Z`);
/** "20270131T180000" */
const dateTime = (ms: number): string =>
  new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '');
const utc = (ms: number): string => `${dateTime(ms)}Z`;
const day = (ms: number): string => dateTime(ms).slice(0, 8);

/** The offset of a time zone from UTC at an instant; both in milliseconds. */
type OffsetAt = (instant: number) => number;

function offsetsOf(timeZone: string): OffsetAt {
  const format = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' });
  return (instant) => {
    const name = format.formatToParts(instant).find((p) => p.type === 'timeZoneName')?.value;
    // "GMT+05:30", "GMT" for none, and with seconds for a time long ago
    const match = /^GMT(?:([+-])(\d\d):(\d\d)(?::(\d\d))?)?$/.exec(name ?? '');
    if (!match) throw new Error('The offset of a time zone has an unknown form');
    const [, sign, hours = 0, minutes = 0, seconds = 0] = match;
    const size = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
    return (sign === '-' ? -size : size) * 1000;
  };
}

/** The instant of a local time; one that is skipped or there twice has the offset before the change. */
function instantOf(local: number, offsetAt: OffsetAt): number {
  const before = local - offsetAt(local - DAY_MS);
  const after = local - offsetAt(local + DAY_MS);
  return local - offsetAt(before) !== before && local - offsetAt(after) === after ? after : before;
}

/** The instants from which another offset holds, between two instants. */
function changesBetween(from: number, to: number, offsetAt: OffsetAt): number[] {
  const changes: number[] = [];
  for (let start = from; start < to; start += DAY_MS) {
    let before = start;
    let after = Math.min(start + DAY_MS, to);
    const offset = offsetAt(before);
    if (offsetAt(after) === offset) continue;
    while (after - before > 1) {
      const middle = Math.floor((before + after) / 2);
      if (offsetAt(middle) === offset) before = middle;
      else after = middle;
    }
    changes.push(after);
  }
  return changes;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** "+0530" */
function offsetText(ms: number): string {
  const s = Math.abs(ms) / 1000;
  const seconds = s % 60 === 0 ? '' : pad(s % 60);
  return `${ms < 0 ? '-' : '+'}${pad(Math.floor(s / 3600))}${pad(Math.floor(s / 60) % 60)}${seconds}`;
}

/** The offsets of the zone from the first planned time to the end of the last. */
function zoneLines(timeZone: string, first: number, last: number, offsetAt: OffsetAt): string[] {
  const part = (at: number, start: string, from: number, to: number): string[] => {
    const year = new Date(at).getUTCFullYear();
    const standard = Math.min(offsetAt(Date.UTC(year, 0, 1)), offsetAt(Date.UTC(year, 6, 1)));
    const kind = to > standard ? 'DAYLIGHT' : 'STANDARD';
    return [
      `BEGIN:${kind}`,
      `DTSTART:${start}`,
      `TZOFFSETFROM:${offsetText(from)}`,
      `TZOFFSETTO:${offsetText(to)}`,
      `END:${kind}`,
    ];
  };
  const offset = offsetAt(first);
  return [
    'BEGIN:VTIMEZONE',
    `TZID:${timeZone}`,
    // From long before the first event, as there is no need to know when this offset began
    ...part(first, '19700101T000000', offset, offset),
    ...changesBetween(first, last, offsetAt).flatMap((at) => {
      const from = offsetAt(at - 1);
      return part(at, dateTime(at + from), from, offsetAt(at));
    }),
    'END:VTIMEZONE',
  ];
}

const escaped = (text: string): string =>
  text
    .replace(/[\\;,]/g, String.raw`\$&`)
    .replace(/\r\n|\r|\n/g, String.raw`\n`)
    .replace(/\p{Cc}/gu, '');

/** The line in parts of at most 75 octets; the space each further one starts with counts. */
function folded(line: string): string {
  let result = '';
  let size = 0;
  for (const character of line) {
    const bytes = Buffer.byteLength(character);
    if (size + bytes > MAX_LINE_BYTES) {
      result += '\r\n ';
      size = 1;
    }
    result += character;
    size += bytes;
  }
  return result;
}

/** The events as an iCalendar file (RFC 5545). Without a time zone, planned times are local ones. */
export function calendarText(calendar: {
  name: string;
  events: readonly IcalEvent[];
  stamp: Date;
  timeZone: string | undefined;
}): string {
  const { name, events, stamp, timeZone } = calendar;
  const zone = timeZone === undefined ? undefined : { id: timeZone, offsetAt: offsetsOf(timeZone) };
  // The start and end of each planned time, as instants
  const planned: { start: number; end: number }[] = [];

  function timeLines(when: IcalEvent['when']): string[] {
    switch (when.kind) {
      case 'day': {
        const start = localMs(when.date);
        return [`DTSTART;VALUE=DATE:${day(start)}`, `DTEND;VALUE=DATE:${day(start + DAY_MS)}`];
      }
      case 'exact': {
        const start = utc(Date.parse(when.start));
        const end = utc(Date.parse(when.end));
        // An end has to be after the start; without one the event ends where it starts
        return [`DTSTART:${start}`, ...(end > start ? [`DTEND:${end}`] : [])];
      }
      case 'local': {
        const local = localMs(when.date, when.time);
        const length = when.durationS * 1000;
        if (zone === undefined) {
          return [`DTSTART:${dateTime(local)}`, `DTEND:${dateTime(local + length)}`];
        }
        const { id, offsetAt } = zone;
        const start = instantOf(local, offsetAt);
        const end = start + length;
        planned.push({ start, end });
        // A zone can be an offset, "+05:30"
        const zoneId = id.includes(':') ? `"${id}"` : id;
        const localEnd = end + offsetAt(end);
        return [
          `DTSTART;TZID=${zoneId}:${dateTime(local)}`,
          // A local time that is there twice means the first
          instantOf(localEnd, offsetAt) === end
            ? `DTEND;TZID=${zoneId}:${dateTime(localEnd)}`
            : `DTEND:${utc(end)}`,
        ];
      }
    }
  }

  const eventLines = events.flatMap(({ uid, title, description, when }) => [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${utc(stamp.getTime())}`,
    ...timeLines(when),
    `SUMMARY:${escaped(title)}`,
    ...(description === undefined ? [] : [`DESCRIPTION:${escaped(description)}`]),
    `TRANSP:${when.kind === 'day' ? 'TRANSPARENT' : 'OPAQUE'}`,
    'END:VEVENT',
  ]);
  const usedZone =
    zone === undefined || planned.length === 0
      ? []
      : zoneLines(
          zone.id,
          Math.min(...planned.map((p) => p.start)),
          Math.max(...planned.map((p) => p.end)),
          zone.offsetAt,
        );
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Plan Says Run//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escaped(name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...usedZone,
    ...eventLines,
    'END:VCALENDAR',
  ]
    .map((line) => `${folded(line)}\r\n`)
    .join('');
}
