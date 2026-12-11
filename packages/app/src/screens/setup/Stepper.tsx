import { useId } from 'react';
import type { FC } from 'react';

export const Stepper: FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decreaseLabel: string;
  increaseLabel: string;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, step = 1, decreaseLabel, increaseLabel, onChange }) => {
  const id = useId();
  return (
    <div className="stepper-field">
      <span id={id} className="setup-label">
        {label}
      </span>
      <div className="stepper">
        <button
          type="button"
          aria-label={decreaseLabel}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        >
          −
        </button>
        <output className="stepper-value" aria-labelledby={id}>
          {value}
        </output>
        <button
          type="button"
          aria-label={increaseLabel}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
        >
          +
        </button>
      </div>
    </div>
  );
};
