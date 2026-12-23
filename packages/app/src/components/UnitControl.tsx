import type { FC } from 'react';
import type { DistanceUnit } from '@plansays/engine';
import { useText } from '../lib/text';
import { Row } from './ui/Row';
import { Segmented } from './ui/Segmented';

const UNITS: readonly DistanceUnit[] = ['km', 'mi'];

// A row, for use in a panel
export const UnitControl: FC<{ unit: DistanceUnit; onUnit(unit: DistanceUnit): void }> = ({
  unit,
  onUnit,
}) => {
  const words = useText().settings.unit;
  return (
    <Row
      title={words.label}
      end={
        <Segmented
          label={words.label}
          options={UNITS.map((value) => ({ value, label: words.option[value] }))}
          value={unit}
          onChange={onUnit}
        />
      }
    />
  );
};
