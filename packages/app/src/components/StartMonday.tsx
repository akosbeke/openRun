import type { FC } from 'react';
import type { IsoDate } from '@openrun/engine';
import { nextMonday } from '../lib/dates';
import { formatDate } from '../lib/format';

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
