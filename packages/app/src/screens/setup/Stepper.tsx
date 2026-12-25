import { useId } from 'react';
import type { FC } from 'react';
import { StepButton } from '../../components/ui/StepButton';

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
        <StepButton
          label={decreaseLabel}
          sign="−"
          off={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        />
        <output className="stepper-value" aria-labelledby={id}>
          {value}
        </output>
        <StepButton
          label={increaseLabel}
          sign="+"
          off={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
        />
      </div>
    </div>
  );
};
