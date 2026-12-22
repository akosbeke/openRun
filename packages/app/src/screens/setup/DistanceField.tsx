import { useState } from 'react';
import type { FC } from 'react';
import type { DistanceUnit } from '@openrun/engine';
import { Hint } from '../../components/ui/Hint';
import { parseDecimal } from '../../lib/decimalInput';
import { useText } from '../../lib/text';
import { fromKm, toKm, useUnit } from '../../lib/unit';

type Props = {
  label: Record<DistanceUnit, string>;
  km: number | undefined;
  onChange: (km: number | undefined) => void;
};

// Without its zero too: ".5"
const parseDistance = (input: string): number | undefined =>
  parseDecimal(input.trim().replace(/^(?=[.,])/, '0'));

const UnitField: FC<Props & { unit: DistanceUnit }> = ({ label, km, onChange, unit }) => {
  const { format } = useText();
  // Km to the metre, so a stored custom race distance shows in full
  const [text, setText] = useState(() => {
    if (km === undefined) return '';
    return unit === 'km' ? format.trimmed(km, 3) : format.trimmed(fromKm(km, unit), 2);
  });
  const refused = text.trim() !== '' && parseDistance(text) === undefined;
  return (
    <div className="setup-field">
      <label className="setup-field">
        <span className="setup-label">{label[unit]}</span>
        <input
          className="setup-input setup-input-num"
          type="text"
          inputMode="decimal"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const value = parseDistance(e.target.value);
            onChange(value === undefined ? undefined : toKm(value, unit));
          }}
        />
      </label>
      <Hint>{refused && `Write the distance as 5 or ${format.trimmed(7.5, 1)}.`}</Hint>
    </div>
  );
};

// A distance typed in the app unit and kept in km. The key shows the kept distance again in a new
// unit; only typing changes it
export const DistanceField: FC<Props> = (props) => {
  const unit = useUnit();
  return <UnitField key={unit} {...props} unit={unit} />;
};
