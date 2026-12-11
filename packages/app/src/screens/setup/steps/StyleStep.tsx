import { useEffect } from 'react';
import type { FC } from 'react';
import { explain, recommendStyle } from '@openrun/engine';
import type { Style } from '@openrun/engine';
import { draftToRequest } from '../../../lib/setup/draft';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';

const VOLUMES: readonly { value: Style['volume']; label: string; detail: string }[] = [
  { value: 'steady', label: 'Steady', detail: 'Stays close to what you run now.' },
  {
    value: 'progressive',
    label: 'Progressive',
    detail: 'Grows towards race day, with easier weeks between.',
  },
];

const DIFFICULTIES: readonly { value: Style['difficulty']; label: string; detail: string }[] = [
  { value: 'comfortable', label: 'Comfortable', detail: 'Gentler sessions, more easy running.' },
  { value: 'balanced', label: 'Balanced', detail: 'About one hard session a week.' },
  {
    value: 'challenging',
    label: 'Challenging',
    detail: 'Two hard sessions every other week.',
  },
];

export const StyleStep: FC<StepProps> = ({ draft, update }) => {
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
      <p className="setup-hint">{explain(reason)}</p>
      <ChoiceGroup label="Weekly distance">
        {VOLUMES.map(({ value, label, detail }) => (
          <ChoiceRow
            key={value}
            variant="line"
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
            variant="line"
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
