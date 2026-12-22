import type { FC } from 'react';
import type { IsoDate } from '@openrun/engine';
import { nextMonday } from '../lib/dates';
import type { Text } from '@openrun/text';
import { useText } from '../lib/text';
import { Icon } from './ui/Icon';

const startLabel = (date: IsoDate, today: IsoDate, text: Text) => {
  const label = text.format.date(date, 'weekdayShort');
  if (date === today) return `${label} (today)`;
  return date === nextMonday(today) ? `${label} (next week)` : label;
};

export const StartMonday: FC<{
  mondays: IsoDate[];
  today: IsoDate;
  value: IsoDate;
  onChange: (date: IsoDate) => void;
}> = ({ mondays, today, value, onChange }) => {
  const text = useText();
  return (
    <label className="setup-field">
      <span className="setup-label">Starting</span>
      <span className="setup-select">
        <select className="setup-input" value={value} onChange={(e) => onChange(e.target.value)}>
          {mondays.map((date) => (
            <option key={date} value={date}>
              {startLabel(date, today, text)}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={20} />
      </span>
    </label>
  );
};
