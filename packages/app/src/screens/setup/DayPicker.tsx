import { useId } from 'react';
import type { FC } from 'react';
import { WEEKDAYS } from '@plansays/engine';
import type { Weekday } from '@plansays/engine';
import { useText } from '../../lib/text';

export function toggleDay(days: readonly Weekday[], day: Weekday): Weekday[] {
  const next = days.includes(day) ? days.filter((d) => d !== day) : [...days, day];
  return WEEKDAYS.filter((d) => next.includes(d));
}

export const DayPicker: FC<{
  label: string;
  selected: readonly Weekday[];
  onToggle: (day: Weekday) => void;
  disabled?: readonly Weekday[];
}> = ({ label, selected, onToggle, disabled = [] }) => {
  const id = useId();
  const { format } = useText();
  return (
    <div className="setup-field" role="group" aria-labelledby={id}>
      <span id={id} className="setup-label">
        {label}
      </span>
      <div className="daypicker">
        {WEEKDAYS.map((day) => (
          <button
            key={day}
            type="button"
            aria-label={format.weekday(day, 'long')}
            aria-pressed={selected.includes(day)}
            disabled={disabled.includes(day)}
            onClick={() => onToggle(day)}
          >
            {format.weekday(day, 'narrow')}
          </button>
        ))}
      </div>
    </div>
  );
};
