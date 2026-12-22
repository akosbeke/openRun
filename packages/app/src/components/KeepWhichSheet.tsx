import { useState } from 'react';
import type { FC } from 'react';
import type { Text } from '@openrun/text';
import { minutesSince } from '../lib/dates';
import type { ConnectResult } from '../lib/sync/connect';
import type { Summary, SyncState } from '../lib/sync/types';
import { useText } from '../lib/text';
import { FAILED } from './ConnectSheet';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Row } from './ui/Row';

type Side = 'phone' | 'server';

function line(s: Summary, now: Date, text: Text): string {
  const plan = [
    s.plan && text.shared.planName(s.plan.request, s.plan.unit),
    s.race && text.format.date(s.race, 'long'),
  ]
    .filter(Boolean)
    .join(', ');
  return [
    plan,
    `${s.runs} ${s.runs === 1 ? 'run' : 'runs'}`,
    s.updatedAt !== undefined && `changed ${text.shared.ago(minutesSince(s.updatedAt, now))}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

// choose: saves the side not kept as a file, then replaces it. onClose: closing it without an
// answer, which cancels when not given. Locked while a choice or the cancel runs
export const KeepWhichSheet: FC<{
  phone: Summary;
  server: Summary;
  choose: (keep: Side) => Promise<ConnectResult>;
  onConnected: (state: SyncState) => void;
  onCancel: () => Promise<void>;
  // What a failed onCancel says
  cancelFailed: string;
  onClose?: () => void;
}> = ({ phone, server, choose, onConnected, onCancel, cancelFailed, onClose }) => {
  const [busy, setBusy] = useState<Side | 'cancel'>();
  const [error, setError] = useState<string>();
  const now = new Date();
  const text = useText();

  const pick = async (keep: Side) => {
    setBusy(keep);
    setError(undefined);
    let result: ConnectResult;
    try {
      result = await choose(keep);
    } catch (e) {
      console.error('The choice failed', e instanceof Error ? e.name : typeof e);
      result = { kind: 'failed', message: FAILED };
    }
    if (result.kind === 'connected') {
      onConnected(result.state);
      return;
    }
    setBusy(undefined);
    if (result.kind === 'failed') setError(result.message);
  };

  const cancel = async () => {
    setBusy('cancel');
    try {
      await onCancel();
    } catch (e) {
      console.error('Cancelling the choice failed', e instanceof Error ? e.name : typeof e);
      setBusy(undefined);
      setError(cancelFailed);
    }
  };

  const sides: readonly { side: Side; title: string; summary: Summary; replaces: string }[] = [
    {
      side: 'phone',
      title: "This phone's",
      summary: phone,
      replaces: "Replaces what's on the server.",
    },
    {
      side: 'server',
      title: "The server's",
      summary: server,
      replaces: "Replaces what's on this phone.",
    },
  ];

  return (
    <SheetForm
      title="Which training to keep?"
      sub="This phone and your server both have training. One replaces the other."
      onClose={busy === undefined ? (onClose ?? (() => void cancel())) : undefined}
      error={error}
      actions={
        <Button kind="quiet" disabled={busy !== undefined} onClick={() => void cancel()}>
          {text.shared.cancel}
        </Button>
      }
    >
      <ul className="rows">
        {sides.map(({ side, title, summary, replaces }) => (
          <li key={side}>
            <Row
              title={title}
              sub={
                <>
                  <span className="row-sub-line">{line(summary, now, text)}</span>
                  <span className="row-sub-line">{replaces}</span>
                </>
              }
              value={busy === side ? 'Working…' : undefined}
              disabled={busy !== undefined}
              onClick={() => void pick(side)}
            />
          </li>
        ))}
      </ul>
      <p className="sheet-note">
        The one you don&apos;t keep is saved as an export file first, through the share sheet.
      </p>
    </SheetForm>
  );
};
