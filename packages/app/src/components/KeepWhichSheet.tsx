import { useState } from 'react';
import type { FC } from 'react';
import { unbroken } from '@plansays/text';
import type { ConnectProblem } from '@plansays/text';
import { minutesSince } from '../lib/dates';
import type { ConnectResult } from '../lib/sync/connect';
import type { Summary, SyncState } from '../lib/sync/types';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Row } from './ui/Row';

type Side = 'phone' | 'server';
const SIDES: readonly Side[] = ['phone', 'server'];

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
  const [error, setError] = useState<ConnectProblem | 'cancel'>();
  const now = new Date();
  const { data, shared } = useText();
  const words = data.server.keepWhich;
  const has = (s: Summary) =>
    words.has(s, s.updatedAt === undefined ? undefined : minutesSince(s.updatedAt, now));
  const problem = error === 'cancel' ? cancelFailed : error && data.server.connect.problem[error];

  const pick = async (keep: Side) => {
    setBusy(keep);
    setError(undefined);
    let result: ConnectResult;
    try {
      result = await choose(keep);
    } catch (e) {
      console.error('The choice failed', e instanceof Error ? e.name : typeof e);
      result = { kind: 'failed', problem: 'unknown' };
    }
    if (result.kind === 'connected') {
      onConnected(result.state);
      return;
    }
    setBusy(undefined);
    if (result.kind === 'failed') setError(result.problem);
  };

  const cancel = async () => {
    setBusy('cancel');
    try {
      await onCancel();
    } catch (e) {
      console.error('Cancelling the choice failed', e instanceof Error ? e.name : typeof e);
      setBusy(undefined);
      setError('cancel');
    }
  };

  return (
    <SheetForm
      title={words.title}
      sub={words.sub}
      onClose={busy === undefined ? (onClose ?? (() => void cancel())) : undefined}
      error={problem}
      actions={
        <Button kind="quiet" disabled={busy !== undefined} onClick={() => void cancel()}>
          {shared.cancel}
        </Button>
      }
    >
      <ul className="rows">
        {SIDES.map((side) => (
          <li key={side}>
            <Row
              title={words.side[side].title}
              sub={
                <>
                  <span className="row-sub-line">{unbroken(has({ phone, server }[side]))}</span>
                  <span className="row-sub-line">{words.side[side].replaces}</span>
                </>
              }
              value={busy === side ? words.working : undefined}
              disabled={busy !== undefined}
              onClick={() => void pick(side)}
            />
          </li>
        ))}
      </ul>
      <p className="sheet-note">{words.note}</p>
    </SheetForm>
  );
};
