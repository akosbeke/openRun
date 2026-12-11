import type { IsoDate } from '@openrun/engine';
import { toHash } from '../lib/route';
import type { Go } from '../useHashRoute';

type Tab = 'today' | 'plan';

const TABS: readonly { name: Tab; text: string }[] = [
  { name: 'today', text: 'Today' },
  { name: 'plan', text: 'Plan' },
];

export function TabBar({ active, date, go }: { active: Tab | null; date: IsoDate; go: Go }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ name, text }) => (
        <a
          key={name}
          href={toHash({ name }, date)}
          aria-current={active === name ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            go({ name }, date);
          }}
        >
          {text}
        </a>
      ))}
    </nav>
  );
}
