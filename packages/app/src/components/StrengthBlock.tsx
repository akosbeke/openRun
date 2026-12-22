import type { StrengthItem } from '@openrun/engine';
import { unbroken } from '../lib/format';
import { strengthItemText } from '../lib/session';
import { useText } from '../lib/text';
import { Panel } from './ui/Panel';

export function StrengthBlock({ items }: { items: readonly StrengthItem[] }) {
  const text = useText();
  return (
    <Panel>
      <ul className="checklist">
        <li>Warm up: 5 min easy cardio and leg swings.</li>
        {items.map((item) => (
          <li key={item.exerciseId}>{unbroken(strengthItemText(item, text))}</li>
        ))}
      </ul>
    </Panel>
  );
}
