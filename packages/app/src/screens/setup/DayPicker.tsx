import { useId } from 'react';
import type { FC } from 'react';
import type { Weekday } from '@openrun/engine';

export const WEEKDAYS: readonly { day: Weekday; short: string; name: string }[] = [
  { day: 'mon', short: 'M', name: 'Monday' },
  { day: 'tue', short: 'T', name: 'Tuesday' },
  { day: 'wed', short: 'W', name: 'Wednesday' },
  { day: 'thu', short: 'T', name: 'Thursday' },
  { day: 'fri', short: 'F', name: 'Friday' },
  { day: 'sat', short: 'S', name: 'Saturday' },
  { day: 'sun', short: 'S', name: 'Sunday' },
];

export function toggleDay(days: readonly Weekday[], day: Weekday): Weekday[] {
  const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
  return WEEKDAYS.map((w) => w.day).filter((d) => next.includes(d));
}

export const DayPicker: FC<{
  label: string;
  selected: readonly Weekday[];
  onToggle: (day: Weekday) => void;
  disabled?: readonly Weekday[];
}> = ({ label, selected, onToggle, disabled = [] }) => {
  const id = useId();
  return (
    <div className="setup-field" role="group" aria-labelledby={id}>
      <span id={id} className="setup-label">
        {label}
      </span>
      <div className="daypicker">
        {WEEKDAYS.map(({ day, short, name }) => (
          <button
            key={day}
            type="button"
            aria-label={name}
            aria-pressed={selected.includes(day)}
            disabled={disabled.includes(day)}
            onClick={() => onToggle(day)}
          >
            {short}
          </button>
        ))}
      </div>
    </div>
  );
};
