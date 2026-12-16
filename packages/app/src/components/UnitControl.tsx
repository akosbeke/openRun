import type { FC } from 'react';
import type { DistanceUnit } from '@openrun/engine';

const UNITS: readonly { unit: DistanceUnit; label: string }[] = [
  { unit: 'km', label: 'km' },
  { unit: 'mi', label: 'miles' },
];

export const UnitControl: FC<{ unit: DistanceUnit; onUnit(unit: DistanceUnit): void }> = ({
  unit,
  onUnit,
}) => (
  <div className="settings-row">
    <span className="settings-title" id="unit-control">
      Units
    </span>
    <div className="segmented" role="radiogroup" aria-labelledby="unit-control">
      {UNITS.map((u) => (
        <label key={u.unit}>
          <input
            type="radio"
            name="unit"
            value={u.unit}
            checked={unit === u.unit}
            onChange={() => onUnit(u.unit)}
          />
          {u.label}
        </label>
      ))}
    </div>
  </div>
);
