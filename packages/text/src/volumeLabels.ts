import type { IsoDate, VolumePeriod } from '@plansays/engine';
import type { Format, NameLength } from './format.js';

export type Span = { readonly start: IsoDate; readonly end: IsoDate };

export const yearOf = (date: IsoDate): string => date.slice(0, 4);

export const monthName = (f: Format, date: IsoDate, length: NameLength): string =>
  f.month(Number(date.slice(5, 7)) - 1, length);

// The labels of the volume chart that are only dates
export const volumeLabels = (f: Format, allTime: string) => ({
  title: (period: VolumePeriod, { start, end }: Span): string => {
    switch (period) {
      case 'week':
        return f.dateRange(start, end);
      case 'month':
        return f.date(start, 'monthYear');
      case 'year':
        return yearOf(start);
      case 'all':
        return allTime;
    }
  },
  // Under a bar that starts on this date. shortYear: where many years stand side by side
  bar: (period: VolumePeriod, start: IsoDate, shortYear: boolean): string => {
    switch (period) {
      case 'week':
        return f.date(start, 'weekday');
      case 'month':
        return f.date(start, 'short');
      case 'year':
        return monthName(f, start, 'narrow');
      case 'all':
        return shortYear ? yearOf(start).slice(2) : yearOf(start);
    }
  },
});

// The date of a record, with its year when that is not today's
export const recordDate =
  (f: Format) =>
  (date: IsoDate, today: IsoDate): string =>
    f.date(date, yearOf(date) === yearOf(today) ? 'short' : 'shortYear');
