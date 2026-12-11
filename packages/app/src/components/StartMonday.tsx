import type { FC } from 'react';
import type { IsoDate, Plan } from '@openrun/engine';
import { nextMonday } from '../lib/dates';
import { formatDate } from '../lib/format';

export const mondaysFrom = (plan: Plan, today: IsoDate): IsoDate[] =>
  plan.weeks
    .map((w) => w.startDate)
    .filter((date) => date >= today && formatDate(date, 'weekday') === 'Mon');

const startLabel = (date: IsoDate, today: IsoDate) => {
  const label = `${formatDate(date, 'weekday')} ${formatDate(date, 'short')}`;
  if (date === today) return `${label} (today)`;
  return date === nextMonday(today) ? `${label} (next week)` : label;
};

export const StartMonday: FC<{
  mondays: IsoDate[];
  today: IsoDate;
  value: IsoDate;
  onChange: (date: IsoDate) => void;
}> = ({ mondays, today, value, onChange }) => (
  <label className="setup-field">
    <span className="setup-label">Starting</span>
    <select className="setup-input" value={value} onChange={(e) => onChange(e.target.value)}>
      {mondays.map((date) => (
        <option key={date} value={date}>
          {startLabel(date, today)}
        </option>
      ))}
    </select>
  </label>
);
