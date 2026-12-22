import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Text } from '@openrun/text';
import { minutesSince } from '../lib/dates';
import { EXPORT_NOTES } from '../lib/export/useSheetExport';
import type { ConnectFlow } from '../lib/sync/appSync';
import type { ConnectResult } from '../lib/sync/connect';
import type { Sync, SyncStatus } from '../lib/sync/controller';
import type { Summary, SyncState } from '../lib/sync/types';
import { readStorage } from '../lib/storage';
import { ConnectSheet, FAILED } from './ConnectSheet';
import type { Connected } from './ConnectSheet';
import { DisconnectSheet } from './DisconnectSheet';
import { KeepWhichSheet } from './KeepWhichSheet';
import { StatusNotes, restoreNote } from './RestoreRow';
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
type StatusRow = {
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

const changes = (n: number) => (n === 0 ? 'No changes' : `${n} ${n === 1 ? 'change' : 'changes'}`);

export function statusRow(status: SyncStatus, now: Date, text: Text): StatusRow {
  switch (status.kind) {
    case 'upToDate':
      return {
        title: 'Up to date',
        ...(status.at !== undefined && {
          sub: `Synced ${text.shared.ago(minutesSince(status.at, now))}`,
        }),
        tone: 'good',
        action: 'syncNow',
      };
    case 'waiting':
      return status.offline
        ? {
            title: `${changes(status.count)} waiting`,
            sub:
              status.count === 0
                ? "Can't reach the server."
                : "Can't reach the server. Your changes are safe on this phone.",
            tone: 'warn',
            action: 'tryAgain',
          }
        : { title: `${changes(status.count)} waiting`, tone: 'warn', action: 'syncNow' };
    case 'recheck':
      return {
        title: `${changes(status.behind + 1)} waiting`,
        sub: 'Check a change again on Today.',
        tone: 'warn',
      };
    case 'updateServer':
      return {
        title: 'Update your openRun server',
        sub:
          status.count === 0
            ? 'Syncing starts again once your server runs a newer openRun.'
            : `${changes(status.count)} ${status.count === 1 ? 'waits' : 'wait'} until your server runs a newer openRun.`,
        tone: 'warn',
        action: 'tryAgain',
      };
    case 'updateApp':
      return {
        title: 'Update openRun',
        sub: 'Your server needs a newer app. Changes wait on this phone.',
        tone: 'warn',
      };
    case 'tooLarge':
      return { title: "Can't sync a change", sub: "It's too large for your server.", tone: 'warn' };
    case 'broken':
      return {
        title: "Can't sync",
        sub: 'Something went wrong sending a change. It stays on this phone.',
        tone: 'warn',
        action: 'tryAgain',
      };
    case 'stopped':
      return {
        title: "Can't sync",
        sub: 'Something went wrong syncing. Your changes stay on this phone.',
        tone: 'warn',
        action: 'tryAgain',
      };
    case 'disconnected':
      return {
        title: 'Disconnected',
        sub: "This phone's key was removed on the server. Your training stays here.",
        tone: 'off',
        action: 'connect',
      };
    case 'choose':
      return {
        title: 'Which training to keep?',
        sub: "Your server's training was replaced on another device.",
        tone: 'warn',
        action: 'choose',
      };
  }
}

const ACTION_LABELS = {
  syncNow: 'Sync now',
  tryAgain: 'Try again',
  connect: 'Connect',
  choose: 'Choose',
} as const;

const hostOf = (address: string) => new URL(address).host;

// iPhone only. An unreadable sync state leaves sync off, so it shows as not connected
export function ServerGroup({ server }: { server: ServerSync }): ReactNode {
  const text = useText();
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
        <Group note="A server you run keeps your training, so your AI assistant and a browser can use it too.">
          <Row
            title="Connect a server"
            sub="Optional. Without one, everything stays on this phone."
            disabled={unreadable}
            onClick={() => setOpen({ kind: 'connect' })}
          />
        </Group>
      ) : (
        <Group note="Syncs when openRun opens and after each change. Theme, text size and Watch settings stay on this phone.">
          <Row
            title={hostOf(address)}
            {...(account !== undefined && { sub: `Signed in as ${account}` })}
          />
          <Row
            title={row.title}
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
                    {ACTION_LABELS[action]}
                  </Button>
                )}
              </>
            }
          />
          <Row title="Disconnect" onClick={() => setOpen({ kind: 'disconnect' })} />
        </Group>
      )}
      <StatusNotes notes={[restoreNote(undefined), gaps ? EXPORT_NOTES.gaps : undefined]} />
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
          cancelFailed={open.connected ? "Couldn't disconnect. Try again." : FAILED}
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
