import type { FC } from 'react';
import type { DistanceUnit } from '@openrun/engine';
import { Row } from './ui/Row';
import { Segmented } from './ui/Segmented';

const UNITS: readonly { value: DistanceUnit; label: string }[] = [
  { value: 'km', label: 'km' },
  { value: 'mi', label: 'miles' },
];

// A row, for use in a panel
export const UnitControl: FC<{ unit: DistanceUnit; onUnit(unit: DistanceUnit): void }> = ({
  unit,
  onUnit,
}) => (
  <Row
    title="Units"
    end={<Segmented label="Units" options={UNITS} value={unit} onChange={onUnit} />}
  />
);
