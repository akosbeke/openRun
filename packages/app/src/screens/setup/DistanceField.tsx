import { useState } from 'react';
import type { FC } from 'react';
import type { DistanceUnit } from '@openrun/engine';
import { fromKm, toKm, useUnit } from '../../lib/unit';

type Props = {
  label: Record<DistanceUnit, string>;
  km: number | undefined;
  step: string;
  onChange: (km: number | undefined) => void;
};

// Km to the metre, so a stored custom race distance shows in full
const shown = (km: number, unit: DistanceUnit) =>
  unit === 'km' ? Math.round(km * 1000) / 1000 : fromKm(km, unit);

const UnitField: FC<Props & { unit: DistanceUnit }> = ({ label, km, step, onChange, unit }) => {
  const [text, setText] = useState(km === undefined ? '' : String(shown(km, unit)));
  return (
    <label className="setup-field">
      <span className="setup-label">{label[unit]}</span>
      <input
        className="setup-input setup-input-num"
        type="number"
        inputMode="decimal"
        min="0"
        step={step}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const value = Number(e.target.value);
          const valid = e.target.value.trim() !== '' && Number.isFinite(value) && value >= 0;
          onChange(valid ? toKm(value, unit) : undefined);
        }}
      />
    </label>
  );
};

// A distance typed in the app unit and kept in km. The key shows the kept distance again in a new
// unit; only typing changes it
export const DistanceField: FC<Props> = (props) => {
  const unit = useUnit();
  return <UnitField key={unit} {...props} unit={unit} />;
};
