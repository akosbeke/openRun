import type { FC } from 'react';
import type { DistanceUnit } from '@plansays/engine';
import { useText } from '../../../lib/text';
import { fromKm, toKm, useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

// In the app unit
const CEILING: Record<DistanceUnit, { start: number; min: number; max: number }> = {
  km: { start: 40, min: 10, max: 150 },
  mi: { start: 25, min: 5, max: 95 },
};
const CEILING_STEP = 5;

const LENGTHS = [8, 12, 16];

export const BaseStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const {
    setup: { base: words },
  } = useText();
  const { start, min, max } = CEILING[unit];
  const base = draft.base ?? {};
  // The shown ceiling is saved with the length, so leaving the stepper alone still answers it
  const ceilingKm = base.ceilingKm ?? toKm(start, unit);
  // Whole km show as stored, as the engine sets ceilings between steps; others round to a step.
  // The range limits only what pressing can reach, so a ceiling above it still shows
  const asStored = unit === 'km' && Number.isInteger(ceilingKm);
  const shown = asStored
    ? ceilingKm
    : Math.round(fromKm(ceilingKm, unit) / CEILING_STEP) * CEILING_STEP;

  return (
    <div className="setup-fields">
      <Stepper
        label={words.ceiling[unit]}
        value={shown}
        min={min}
        max={max}
        step={CEILING_STEP}
        decreaseLabel={words.lowerCeiling}
        increaseLabel={words.higherCeiling}
        onChange={(value) => update({ base: { ...base, ceilingKm: toKm(value, unit) } })}
      />
      <ChoiceGroup label={words.length}>
        {LENGTHS.map((weeks) => (
          <ChoiceRow
            key={weeks}
            label={words.weeks(weeks)}
            selected={base.weeks === weeks}
            onSelect={() => update({ base: { ceilingKm, weeks } })}
          />
        ))}
        <ChoiceRow
          {...words.openEnded}
          selected={base.weeks === 'open'}
          onSelect={() => update({ base: { ceilingKm, weeks: 'open' } })}
        />
      </ChoiceGroup>
    </div>
  );
};
