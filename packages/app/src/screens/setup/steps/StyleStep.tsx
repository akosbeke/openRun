import { useEffect } from 'react';
import type { FC } from 'react';
import { recommendStyle } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { draftToRequest } from '../../../lib/setup/draft';
import { useText } from '../../../lib/text';
import { useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';
import { DIFFICULTIES, VOLUMES } from '../styleOptions';

export const StyleStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const text = useText();
  // Style is the only thing the recommendation ignores, so any placeholder will do
  const { style: recommended, reason } = recommendStyle(
    draftToRequest({ ...draft, style: { volume: 'steady', difficulty: 'comfortable' } }),
  );
  const style = draft.style;

  // The recommendation is shown selected, so it is the stored answer too
  useEffect(() => {
    if (style === undefined) update({ style: recommended });
  });

  const shown = style ?? recommended;
  return (
    <div className="setup-fields">
      <p className="setup-hint">{unbroken(text.reason(reason, unit))}</p>
      <ChoiceGroup label={text.shared.style.volume}>
        {VOLUMES.map((value) => (
          <ChoiceRow
            key={value}
            {...text.shared.style.volumeOption[value]}
            tag={value === recommended.volume ? text.setup.recommended : undefined}
            selected={shown.volume === value}
            onSelect={() => update({ style: { ...shown, volume: value } })}
          />
        ))}
      </ChoiceGroup>
      <ChoiceGroup label={text.shared.style.difficulty}>
        {DIFFICULTIES.map((value) => (
          <ChoiceRow
            key={value}
            {...text.shared.style.difficultyOption[value]}
            tag={value === recommended.difficulty ? text.setup.recommended : undefined}
            selected={shown.difficulty === value}
            onSelect={() => update({ style: { ...shown, difficulty: value } })}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
};
