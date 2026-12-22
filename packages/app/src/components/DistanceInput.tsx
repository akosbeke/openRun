import { useState } from 'react';
import type { FC } from 'react';
import { parseDecimal } from '../lib/decimalInput';
import { useText } from '../lib/text';
import { Hint } from './ui/Hint';

const unreadable = (value: string) => value.trim() !== '' && parseDecimal(value) === undefined;

// Runs once the mouse is up and has clicked, if it is down: what the field is left for must not move
// away under it
function afterPress(run: () => void) {
  if (document.querySelector(':active') === null) run();
  else window.addEventListener('mouseup', () => setTimeout(run), { once: true });
}

// A typed distance. Its message comes once the field is left, not while a number is half typed, and
// stays until the text can be read
export const DistanceInput: FC<{
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}> = ({ label, value, placeholder, onChange }) => {
  const { shared } = useText();
  const [hinted, setHinted] = useState(false);
  return (
    <div className="setup-field">
      <label className="setup-field">
        <span className="setup-label">{label}</span>
        <input
          className="setup-input setup-input-num"
          type="text"
          inputMode="decimal"
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            if (!unreadable(e.target.value)) setHinted(false);
            onChange(e.target.value);
          }}
          onBlur={({ currentTarget: input }) =>
            afterPress(() => {
              if (document.activeElement !== input) setHinted(unreadable(input.value));
            })
          }
        />
      </label>
      <Hint>{hinted && shared.distanceHint}</Hint>
    </div>
  );
};
