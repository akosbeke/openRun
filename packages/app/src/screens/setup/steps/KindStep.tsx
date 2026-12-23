import type { FC } from 'react';
import type { PlanKind } from '@plansays/engine';
import { useText } from '../../../lib/text';
import { ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';

const KINDS: readonly PlanKind[] = ['race', 'runWalk', 'base', 'recovery'];

// Other kinds' answers stay in the draft; the setup lib ignores answers off the chosen path.
// The style is cleared because its recommendation depends on the kind.
export const KindStep: FC<StepProps> = ({ draft, update }) => {
  const { setup } = useText();
  return (
    <div className="setup-fields">
      <div className="choice-list">
        {KINDS.map((kind) => (
          <ChoiceRow
            key={kind}
            {...setup.kind[kind]}
            selected={draft.kind === kind}
            onSelect={() => {
              if (kind !== draft.kind) update({ kind, style: undefined });
            }}
          />
        ))}
      </div>
    </div>
  );
};
