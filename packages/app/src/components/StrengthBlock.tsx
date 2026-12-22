import type { StrengthItem } from '@openrun/engine';
import { useText } from '../lib/text';
import { Panel } from './ui/Panel';

export function StrengthBlock({ items }: { items: readonly StrengthItem[] }) {
  const words = useText().plan.session;
  return (
    <Panel>
      <ul className="checklist">
        <li>{words.strengthWarmUp}</li>
        {items.map((item) => (
          <li key={item.exerciseId}>{words.strengthItem(item, { unbroken: true })}</li>
        ))}
      </ul>
    </Panel>
  );
}
