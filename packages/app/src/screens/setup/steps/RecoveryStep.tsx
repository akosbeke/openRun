import type { FC } from 'react';
import type { StandardDistance } from '@openrun/engine';
import { isValidIsoDate } from '../../../lib/dates';
import type { SetupDraft } from '../../../lib/setup/draft';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';

type Recovery = NonNullable<SetupDraft['recovery']>;

const DISTANCES: readonly { id: StandardDistance; label: string }[] = [
  { id: '5k', label: '5K' },
  { id: '10k', label: '10K' },
  { id: 'half', label: 'Half marathon' },
  { id: 'marathon', label: 'Marathon' },
];

export const RecoveryStep: FC<StepProps> = ({ draft, update }) => {
  const recovery: Recovery = draft.recovery ?? {};

  return (
    <div className="setup-fields">
      <ChoiceGroup label="Distance">
        {DISTANCES.map(({ id, label }) => (
          <ChoiceRow
            key={id}
            variant="line"
            label={label}
            selected={recovery.distance === id}
            onSelect={() => update({ recovery: { ...recovery, distance: id } })}
          />
        ))}
      </ChoiceGroup>
      <label className="setup-field">
        <span className="setup-label">Race date</span>
        <input
          className="setup-input setup-input-num"
          type="date"
          value={recovery.date ?? ''}
          onChange={(e) =>
            update({
              recovery: setAnswer(
                recovery,
                'date',
                isValidIsoDate(e.target.value) ? e.target.value : undefined,
              ),
            })
          }
        />
      </label>
    </div>
  );
};
