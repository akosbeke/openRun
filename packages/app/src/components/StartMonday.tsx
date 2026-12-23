import type { FC } from 'react';
import type { IsoDate } from '@plansays/engine';
import { nextMonday } from '../lib/dates';
import { useText } from '../lib/text';
import { Icon } from './ui/Icon';

const nearMonday = (date: IsoDate, today: IsoDate) => {
  if (date === today) return 'today';
  return date === nextMonday(today) ? 'nextWeek' : undefined;
};

export const StartMonday: FC<{
  mondays: IsoDate[];
  today: IsoDate;
  value: IsoDate;
  onChange: (date: IsoDate) => void;
}> = ({ mondays, today, value, onChange }) => {
  const { adjust } = useText();
  return (
    <label className="setup-field">
      <span className="setup-label">{adjust.starting}</span>
      <span className="setup-select">
        <select className="setup-input" value={value} onChange={(e) => onChange(e.target.value)}>
          {mondays.map((date) => (
            <option key={date} value={date}>
              {adjust.startMonday(date, nearMonday(date, today))}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={20} />
      </span>
    </label>
  );
};
