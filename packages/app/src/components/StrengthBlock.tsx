import type { StrengthItem } from '@openrun/engine';
import { unbroken } from '../lib/format';
import { strengthItemText } from '../lib/session';
import { Panel } from './ui/Panel';

export const StrengthBlock = ({ items }: { items: readonly StrengthItem[] }) => (
  <Panel>
    <ul className="checklist">
      <li>Warm up: 5 min easy cardio and leg swings.</li>
      {items.map((item) => (
        <li key={item.exerciseId}>{unbroken(strengthItemText(item))}</li>
      ))}
    </ul>
  </Panel>
);
