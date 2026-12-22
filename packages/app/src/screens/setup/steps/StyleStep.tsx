import { useEffect } from 'react';
import type { FC } from 'react';
import { recommendStyle } from '@openrun/engine';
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
      <p className="setup-hint">{text.reason(reason, unit)}</p>
      <ChoiceGroup label="Weekly distance">
        {VOLUMES.map(({ value, label, detail }) => (
          <ChoiceRow
            key={value}
            label={label}
            detail={detail}
            tag={value === recommended.volume ? 'Recommended' : undefined}
            selected={shown.volume === value}
            onSelect={() => update({ style: { ...shown, volume: value } })}
          />
        ))}
      </ChoiceGroup>
      <ChoiceGroup label="Difficulty">
        {DIFFICULTIES.map(({ value, label, detail }) => (
          <ChoiceRow
            key={value}
            label={label}
            detail={detail}
            tag={value === recommended.difficulty ? 'Recommended' : undefined}
            selected={shown.difficulty === value}
            onSelect={() => update({ style: { ...shown, difficulty: value } })}
          />
        ))}
      </ChoiceGroup>
    </div>
  );
};
