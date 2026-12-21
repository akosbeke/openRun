import type { IsoDate } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { ServerGroup } from '../components/ServerGroup';
import type { ServerSync } from '../components/ServerGroup';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { toHash } from '../lib/route';

export function SettingsServer({ date, server }: { date: IsoDate; server: ServerSync }) {
  return (
    <div className="settings">
      <PageHeader
        back={
          <BackLink
            className="icon-button"
            href={toHash({ name: 'settings' }, date)}
            label="Settings"
          >
            <Icon name="back" />
          </BackLink>
        }
        title="Your server"
      />
      <ServerGroup server={server} titled={false} />
    </div>
  );
}
