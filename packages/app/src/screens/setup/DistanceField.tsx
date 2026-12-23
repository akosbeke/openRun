import { useState } from 'react';
import type { FC } from 'react';
import type { DistanceUnit } from '@plansays/engine';
import { DistanceInput } from '../../components/DistanceInput';
import { parseDecimal } from '../../lib/decimalInput';
import { useText } from '../../lib/text';
import { fromKm, toKm, useUnit } from '../../lib/unit';

type Props = {
  label: Record<DistanceUnit, string>;
  km: number | undefined;
  onChange: (km: number | undefined) => void;
};

const UnitField: FC<Props & { unit: DistanceUnit }> = ({ label, km, onChange, unit }) => {
  const { format } = useText();
  // Km to the metre, so a stored custom race distance shows in full
  const [text, setText] = useState(() => {
    if (km === undefined) return '';
    return unit === 'km' ? format.trimmed(km, 3) : format.trimmed(fromKm(km, unit), 2);
  });
  return (
    <DistanceInput
      label={label[unit]}
      value={text}
      onChange={(typed) => {
        setText(typed);
        const value = parseDecimal(typed);
        onChange(value === undefined ? undefined : toKm(value, unit));
      }}
    />
  );
};

// A distance typed in the app unit and kept in km. The key shows the kept distance again in a new
// unit; only typing changes it
export const DistanceField: FC<Props> = (props) => {
  const unit = useUnit();
  return <UnitField key={unit} {...props} unit={unit} />;
};
