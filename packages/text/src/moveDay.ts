import { sameWeek } from '@plansays/engine';
import type { ChangeNote } from '@plansays/engine';
import type { DateStyle } from './format.js';

type Move = Extract<ChangeNote, { kind: 'move' }>;

// How the title of a move names its day: in another week the weekday alone can be one of three
export const moveDayStyle = ({ fromDate, toDate }: Move): DateStyle =>
  sameWeek(fromDate, toDate) ? 'dayName' : 'weekdayShort';
