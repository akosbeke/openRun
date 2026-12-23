import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Text } from '@plansays/text';
import { minutesSince } from '../lib/dates';
import type { ConnectFlow } from '../lib/sync/appSync';
import type { ConnectResult } from '../lib/sync/connect';
import type { Sync, SyncStatus } from '../lib/sync/controller';
import type { Summary, SyncState } from '../lib/sync/types';
import { readStorage } from '../lib/storage';
import { ConnectSheet } from './ConnectSheet';
import type { Connected } from './ConnectSheet';
import { DisconnectSheet } from './DisconnectSheet';
import { KeepWhichSheet } from './KeepWhichSheet';
import { StatusNotes, exportNote, restoreNote } from './RestoreRow';
import { Button } from './ui/Button';
import { Group } from './ui/Group';
import { Row } from './ui/Row';
import { useText } from '../lib/text';

export type ServerSync = {
  sync: Pick<Sync, 'connection' | 'syncNow' | 'waiting' | 'retire'> | undefined;
  status: SyncStatus | undefined;
  connect(state: SyncState): void;
  disconnect(): Promise<void>;
  // onGaps: the export of the server's training misses a track
  flow(onGaps: () => void): ConnectFlow;
};

type Tone = 'good' | 'warn' | 'off';
export type StatusRow = {
  title: string;
  sub?: string;
  tone: Tone;
  action?: 'syncNow' | 'tryAgain' | 'connect' | 'choose';
};

// One sheet at a time. choose: after a sign-in, or while connected (replaced on another device)
type Open =
  | { kind: 'connect'; address?: string }
  | { kind: 'choose'; phone: Summary; server: Summary; connected: boolean }
  | { kind: 'disconnect' };

export function statusRow(status: SyncStatus, now: Date, { data }: Text): StatusRow {
  const words = data.server.status;
  switch (status.kind) {
    case 'upToDate':
      return {
        title: words.upToDate,
        ...(status.at !== undefined && { sub: words.synced(minutesSince(status.at, now)) }),
        tone: 'good',
        action: 'syncNow',
      };
    case 'waiting': {
      const title = words.waiting(status.count);
      return status.offline
        ? { title, sub: words.offline(status.count), tone: 'warn', action: 'tryAgain' }
        : { title, tone: 'warn', action: 'syncNow' };
    }
    case 'recheck':
      return { title: words.waiting(status.behind + 1), sub: words.checkAgain, tone: 'warn' };
    case 'updateServer':
      return { ...words.updateServer(status.count), tone: 'warn', action: 'tryAgain' };
    case 'updateApp':
    case 'tooLarge':
      return { ...words[status.kind], tone: 'warn' };
    case 'broken':
    case 'stopped':
      return { ...words[status.kind], tone: 'warn', action: 'tryAgain' };
    case 'disconnected':
      return { ...words.disconnected, tone: 'off', action: 'connect' };
    case 'choose':
      return { ...words.choose, tone: 'warn', action: 'choose' };
  }
}

const hostOf = (address: string) => new URL(address).host;

// iPhone only. An unreadable sync state leaves sync off, so it shows as not connected
export function ServerGroup({ server }: { server: ServerSync }): ReactNode {
  const text = useText();
  const words = text.data.server;
  const { sync, status } = server;
  const [open, setOpen] = useState<Open>();
  const [gaps, setGaps] = useState(false);
  // Connecting could replace the server's training with only what could be read here
  const unreadable = !readStorage.loaded();
  const flow = useMemo(() => server.flow(() => setGaps(true)), [server.flow]);
  const close = () => setOpen(undefined);

  const connected = (state: SyncState) => {
    server.connect(state);
    close();
  };
  const signedIn = (result: Connected) => {
    if (result.kind === 'connected') connected(result.state);
    else setOpen({ kind: 'choose', phone: result.phone, server: result.server, connected: false });
  };

  // Replaced on another device: the old sync is retired before the choice, so it saves nothing
  // over the new one, and the changes made meanwhile go to the new one
  const chooseConnected = async (keep: 'phone' | 'server'): Promise<ConnectResult> => {
    const c = sync?.connection();
    if (sync === undefined || c === undefined) throw new Error('No connected server to choose for');
    sync.retire();
    await flow.resumeChoice(c);
    return flow.finishChoice(keep);
  };

  // An account emptied elsewhere has nothing to keep: the phone's training goes up without asking
  const emptied = !unreadable && status?.kind === 'choose' && !status.server.training;
  const uploading = useRef(false);
  // The status when the upload ends: a disconnect meanwhile stays disconnected
  const latest = useRef(status);
  useEffect(() => {
    latest.current = status;
  });
  useEffect(() => {
    if (!emptied) {
      uploading.current = false;
      return;
    }
    // Once while it is emptied: after a failure the question is shown
    if (uploading.current) return;
    uploading.current = true;
    chooseConnected('phone').then(
      (result) => {
        if (latest.current?.kind !== 'choose') return;
        if (result.kind === 'connected') server.connect(result.state);
        else console.warn('The upload to an emptied account did not finish', result.kind);
      },
      (e: unknown) =>
        console.error(
          'The upload to an emptied account failed',
          e instanceof Error ? e.name : typeof e,
        ),
    );
  });

  const address = status?.kind === 'disconnected' ? status.address : sync?.connection()?.address;
  const account = sync?.connection()?.account;
  const row = status && statusRow(status, new Date(), text);

  const action = row?.action;
  const act = (action: NonNullable<StatusRow['action']>) => {
    switch (action) {
      case 'syncNow':
      case 'tryAgain':
        // Errors reach the controller's onError
        sync?.syncNow().catch(() => undefined);
        return;
      case 'connect':
        setOpen({ kind: 'connect', ...(address !== undefined && { address }) });
        return;
      case 'choose':
        if (status?.kind === 'choose') {
          setOpen({ kind: 'choose', phone: status.phone, server: status.server, connected: true });
        }
        return;
    }
  };

  return (
    <div>
      {row === undefined || address === undefined ? (
        <Group note={words.connect.note}>
          <Row
            title={words.connect.title}
            sub={words.connect.optional}
            disabled={unreadable}
            onClick={() => setOpen({ kind: 'connect' })}
          />
        </Group>
      ) : (
        <Group note={words.note}>
          <Row
            title={hostOf(address)}
            {...(account !== undefined && { sub: words.signedInAs(account) })}
          />
          <Row
            title={row.title}
            ownWords
            sub={row.sub}
            end={
              <>
                <span className="status-dot" data-tone={row.tone} aria-hidden="true" />
                {action !== undefined && (
                  <Button
                    kind="quiet"
                    disabled={unreadable && (action === 'connect' || action === 'choose')}
                    onClick={() => act(action)}
                  >
                    {words.action[action]}
                  </Button>
                )}
              </>
            }
          />
          <Row title={words.disconnect.action} onClick={() => setOpen({ kind: 'disconnect' })} />
        </Group>
      )}
      <StatusNotes
        notes={[restoreNote(undefined, text), exportNote(gaps ? 'gaps' : undefined, text)]}
      />
      {open?.kind === 'connect' && (
        <ConnectSheet
          {...(open.address !== undefined && { address: open.address })}
          connect={flow.connect}
          onResult={signedIn}
          onClose={close}
        />
      )}
      {open?.kind === 'choose' && (
        <KeepWhichSheet
          phone={open.phone}
          server={open.server}
          choose={open.connected ? chooseConnected : flow.finishChoice}
          onConnected={connected}
          onCancel={async () => {
            await (open.connected ? server.disconnect() : flow.abandonChoice());
            close();
          }}
          cancelFailed={open.connected ? words.disconnect.failed : words.connect.cancelFailed}
          {...(open.connected && { onClose: close })}
        />
      )}
      {open?.kind === 'disconnect' && address !== undefined && (
        <DisconnectSheet
          host={hostOf(address)}
          waiting={sync?.waiting() ?? 0}
          onDisconnect={async () => {
            await server.disconnect();
            close();
          }}
          onCancel={close}
        />
      )}
    </div>
  );
}
