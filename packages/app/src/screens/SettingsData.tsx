import type { IsoDate } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { ExportRows } from '../components/ExportRows';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { toHash } from '../lib/route';

export function SettingsData({
  date,
  version,
  serverAddress,
}: {
  date: IsoDate;
  version: string;
  serverAddress?: string | undefined;
}) {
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
        title="Your data"
      />
      <ExportRows version={version} serverAddress={serverAddress} titled={false} />
    </div>
  );
}
