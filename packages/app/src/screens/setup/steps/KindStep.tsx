import type { FC } from 'react';
import type { PlanKind } from '@openrun/engine';
import { UnitControl } from '../../../components/UnitControl';
import { Panel } from '../../../components/ui/Panel';
import { useUnit } from '../../../lib/unit';
import { ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';

const KINDS: readonly { kind: PlanKind; label: string; detail: string }[] = [
  { kind: 'race', label: 'Train for a race', detail: 'A date and a distance to aim for.' },
  {
    kind: 'runWalk',
    label: 'Start running',
    detail: 'Run/walk intervals until you can run 30 minutes.',
  },
  {
    kind: 'base',
    label: 'Build a base',
    detail: 'Mostly easy running, no race. Good between goals.',
  },
  { kind: 'recovery', label: 'Recover', detail: 'Calm, easy weeks after a race.' },
];

// Other kinds' answers stay in the draft; the setup lib ignores answers off the chosen path.
// The style is cleared because its recommendation depends on the kind.
export const KindStep: FC<StepProps> = ({ draft, update, onUnit }) => {
  const unit = useUnit();
  return (
    <div className="setup-fields">
      {onUnit && (
        <Panel>
          <UnitControl unit={unit} onUnit={onUnit} />
        </Panel>
      )}
      <div className="choice-list">
        {KINDS.map(({ kind, label, detail }) => (
          <ChoiceRow
            key={kind}
            label={label}
            detail={detail}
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
