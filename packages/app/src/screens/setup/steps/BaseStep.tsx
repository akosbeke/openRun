import type { FC } from 'react';
import type { SetupDraft } from '../../../lib/setup/draft';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { Stepper } from '../Stepper';
import type { StepProps } from '../StepProps';

type Weeks = NonNullable<NonNullable<SetupDraft['base']>['weeks']>;

const START_CEILING_KM = 40;

const LENGTHS: readonly { weeks: Weeks; label: string; detail?: string }[] = [
  { weeks: 8, label: '8 weeks' },
  { weeks: 12, label: '12 weeks' },
  { weeks: 16, label: '16 weeks' },
  { weeks: 'open', label: 'Open-ended', detail: 'Keeps going until you start another plan.' },
];

export const BaseStep: FC<StepProps> = ({ draft, update }) => {
  const base = draft.base ?? {};
  // The shown ceiling is saved with the length, so leaving the stepper alone still answers it
  const ceilingKm = base.ceilingKm ?? START_CEILING_KM;

  return (
    <div className="setup-fields">
      <Stepper
        label="Weekly ceiling, km"
        value={ceilingKm}
        min={10}
        max={150}
        step={5}
        decreaseLabel="Lower ceiling"
        increaseLabel="Higher ceiling"
        onChange={(km) => update({ base: { ...base, ceilingKm: km } })}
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
