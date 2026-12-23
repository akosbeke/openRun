import type { Sync, SyncStatus } from '../lib/sync/controller';
import { useLanguageSetting, useText } from '../lib/text';
import { Button } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Row } from '../components/ui/Row';
import { accountPage } from './pages';
import { actionLabel, act, servedRow } from './status';

// The group in Settings of a page that the server serves. The account's own pages do the rest
export function ServedGroup({
  sync,
  status,
  unsent,
}: {
  sync: Pick<Sync, 'connection' | 'syncNow'>;
  status: SyncStatus;
  unsent: number;
}) {
  const text = useText();
  const { locale } = useLanguageSetting();
  const { signedInAs, web } = text.data.server;
  const account = sync.connection()?.account;
  const { title, sub, tone, action } = servedRow(status, unsent, new Date(), text);
  return (
    <Group label={text.shared.place.server} note={web.note}>
      {account !== undefined && <Row title={signedInAs(account)} />}
      <Row
        title={title}
        ownWords
        sub={sub}
        end={
          <>
            <span className="status-dot" data-tone={tone} aria-hidden="true" />
            {action !== undefined && (
              <Button kind="quiet" onClick={() => act(action, sync)}>
                {actionLabel(action, text)}
              </Button>
            )}
          </>
        }
      />
      <Row title={web.account.title} ownWords sub={web.account.sub} href={accountPage(locale)} />
    </Group>
  );
}
