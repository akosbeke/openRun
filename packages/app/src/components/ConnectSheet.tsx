import { useId, useState } from 'react';
import type { FC } from 'react';
import type { ConnectProblem } from '@plansays/text';
import type { ConnectResult } from '../lib/sync/connect';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

const SCHEME = 'https://';

export type Connected = Extract<ConnectResult, { kind: 'connected' | 'choose' }>;

// Locked from Continue until the connect ends, sign-in included. onResult: connected, or both
// sides have training
export const ConnectSheet: FC<{
  address?: string;
  connect: (address: string) => Promise<ConnectResult>;
  onResult: (result: Connected) => void;
  onClose: () => void;
}> = ({ address = '', connect, onResult, onClose }) => {
  const [typed, setTyped] = useState(address);
  const { data, shared } = useText();
  const words = data.server.connect;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ConnectProblem>();
  const noteId = useId();

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    let result: ConnectResult;
    try {
      result = await connect(typed.trim());
    } catch (e) {
      // The name only: a message can carry the key
      console.error('The connect failed', e instanceof Error ? e.name : typeof e);
      result = { kind: 'failed', problem: 'unknown' };
    }
    if (result.kind === 'connected' || result.kind === 'choose') {
      onResult(result);
      return;
    }
    setBusy(false);
    if (result.kind === 'failed') setError(result.problem);
  };

  return (
    <SheetForm
      title={words.title}
      sub={words.sub}
      onClose={busy ? undefined : onClose}
      error={error && words.problem[error]}
      actions={
        <>
          <Button disabled={busy || typed.trim() === ''} onClick={() => void submit()}>
            {busy ? words.connecting : shared.continue}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <div className="setup-field">
          <label className="setup-field">
            <span className="setup-label">{words.address}</span>
            <input
              className="setup-input"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder={SCHEME}
              aria-describedby={noteId}
              disabled={busy}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(undefined);
              }}
            />
          </label>
          <span id={noteId} className="setup-hint">
            {words.addressHint}
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
