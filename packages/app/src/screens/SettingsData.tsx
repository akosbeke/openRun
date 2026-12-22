import type { IsoDate } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { ExportRows } from '../components/ExportRows';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

export function SettingsData({
  date,
  version,
  serverAddress,
}: {
  date: IsoDate;
  version: string;
  serverAddress?: string | undefined;
}) {
  const { shared } = useText();
  return (
    <div className="settings">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'settings' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.data}
      />
      <ExportRows version={version} serverAddress={serverAddress} />
    </div>
  );
}
