import type { IsoDate } from '@plansays/engine';
import { BackLink } from '../components/BackLink';
import { ServerGroup } from '../components/ServerGroup';
import type { ServerSync } from '../components/ServerGroup';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

export function SettingsServer({ date, server }: { date: IsoDate; server: ServerSync }) {
  const { shared } = useText();
  return (
    <div className="settings">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'settings' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.server}
      />
      <ServerGroup server={server} />
    </div>
  );
}
