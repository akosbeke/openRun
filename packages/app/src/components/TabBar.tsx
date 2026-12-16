import type { IsoDate } from '@openrun/engine';
import { tapHaptic } from '../lib/haptics';
import { toHash } from '../lib/route';
import type { Route } from '../lib/route';
import { Icon } from './ui/Icon';

type Tab = Extract<Route['name'], 'today' | 'plan' | 'activity'>;

const TABS: readonly { name: Tab; text: string }[] = [
  { name: 'today', text: 'Today' },
  { name: 'plan', text: 'Plan' },
  { name: 'activity', text: 'Activity' },
];

export function TabBar({ active, date }: { active: Tab; date: IsoDate }) {
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ name, text }) => (
        <a
          key={name}
          href={toHash({ name }, date)}
          aria-current={active === name ? 'page' : undefined}
          onClick={active === name ? undefined : tapHaptic}
        >
          <Icon name={name} size={24} />
          {text}
        </a>
      ))}
    </nav>
  );
}
