import type { StrengthItem } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { OWN_WORDS } from '../lib/ownWords';
import { useText } from '../lib/text';
import { Panel } from './ui/Panel';

export function StrengthBlock({ items }: { items: readonly StrengthItem[] }) {
  const words = useText().plan.session;
  return (
    <Panel>
      <ul className={`checklist ${OWN_WORDS}`}>
        <li>{unbroken(words.strengthWarmUp)}</li>
        {items.map((item) => (
          <li key={item.exerciseId}>{words.strengthItem(item, { unbroken: true })}</li>
        ))}
      </ul>
    </Panel>
  );
}
