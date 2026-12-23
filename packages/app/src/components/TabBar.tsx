import type { IsoDate } from '@plansays/engine';
import { tapHaptic } from '../lib/haptics';
import { scrollToTop } from '../lib/navigation';
import { toHash } from '../lib/route';
import type { Route } from '../lib/route';
import { useText } from '../lib/text';
import { Icon } from './ui/Icon';

type Tab = Extract<Route['name'], 'today' | 'plan' | 'activity'>;

const TABS: readonly Tab[] = ['today', 'plan', 'activity'];

// As in native apps, the tab already open takes its page back to the top
function tapToTop() {
  tapHaptic();
  scrollToTop();
}

// active: undefined on a page that is no tab, which has the navigation on a wide screen only
export function TabBar({ active, date }: { active: Tab | undefined; date: IsoDate }) {
  const { shared, shell } = useText();
  return (
    <nav className="tabbar" aria-label={shell.tabs}>
      {TABS.map((name) => (
        <a
          key={name}
          href={toHash({ name }, date)}
          aria-current={active === name ? 'page' : undefined}
          onClick={active === name ? tapToTop : tapHaptic}
        >
          <Icon name={name} size={24} />
          {shared.place[name]}
        </a>
      ))}
    </nav>
  );
}
