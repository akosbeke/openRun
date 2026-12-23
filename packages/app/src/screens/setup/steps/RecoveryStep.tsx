import type { FC } from 'react';
import { STANDARD_DISTANCES } from '@plansays/engine';
import { isValidIsoDate } from '../../../lib/dates';
import type { SetupDraft } from '../../../lib/setup/draft';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';
import { useText } from '../../../lib/text';

type Recovery = NonNullable<SetupDraft['recovery']>;

export const RecoveryStep: FC<StepProps> = ({ draft, update }) => {
  const { setup, shared } = useText();
  const recovery: Recovery = draft.recovery ?? {};
  const set = <K extends keyof Recovery>(key: K, value: Recovery[K] | undefined) =>
    update({ recovery: setAnswer(recovery, key, value) });

  return (
    <div className="setup-fields">
      <ChoiceGroup label={setup.recovery.distance}>
        {STANDARD_DISTANCES.map((id) => (
          <ChoiceRow
            key={id}
            label={shared.distanceTitle[id]}
            selected={recovery.distance === id}
            onSelect={() => set('distance', id)}
          />
        ))}
      </ChoiceGroup>
      <label className="setup-field">
        <span className="setup-label">{setup.recovery.date}</span>
        <input
          className="setup-input setup-input-num"
          type="date"
          value={recovery.date ?? ''}
          onChange={(e) => set('date', isValidIsoDate(e.target.value) ? e.target.value : undefined)}
        />
      </label>
    </div>
  );
};
