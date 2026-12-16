import type { FC } from 'react';
import type { DistanceUnit } from '@openrun/engine';
import type { SetupDraft } from '../../../lib/setup/draft';
import { fromKm, toKm, useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

type Weeks = NonNullable<NonNullable<SetupDraft['base']>['weeks']>;

// In the app unit
const CEILING: Record<DistanceUnit, { label: string; start: number; min: number; max: number }> = {
  km: { label: 'Weekly ceiling, km', start: 40, min: 10, max: 150 },
  mi: { label: 'Weekly ceiling, miles', start: 25, min: 5, max: 95 },
};
const CEILING_STEP = 5;

const LENGTHS: readonly { weeks: Weeks; label: string; detail?: string }[] = [
  { weeks: 8, label: '8 weeks' },
  { weeks: 12, label: '12 weeks' },
  { weeks: 16, label: '16 weeks' },
  { weeks: 'open', label: 'Open-ended', detail: 'Keeps going until you start another plan.' },
];

export const BaseStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const { label: ceilingLabel, start, min, max } = CEILING[unit];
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
        label={ceilingLabel}
        value={shown}
        min={min}
        max={max}
        step={CEILING_STEP}
        decreaseLabel="Lower ceiling"
        increaseLabel="Higher ceiling"
        onChange={(value) => update({ base: { ...base, ceilingKm: toKm(value, unit) } })}
      />
      <ChoiceGroup label="Length">
        {LENGTHS.map(({ weeks, label, detail }) => (
          <ChoiceRow
            key={weeks}
            variant="line"
            label={label}
            detail={detail}
            selected={base.weeks === weeks}
            onSelect={() => update({ base: { ceilingKm, weeks } })}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
};
