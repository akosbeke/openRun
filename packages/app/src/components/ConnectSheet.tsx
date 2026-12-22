import { useId, useState } from 'react';
import type { FC } from 'react';
import type { ConnectResult } from '../lib/sync/connect';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

export const FAILED = "Couldn't connect. Try again.";

export type Connected = Extract<ConnectResult, { kind: 'connected' | 'choose' }>;

// Locked from Continue until the connect ends, sign-in included. onResult: connected, or both
// sides have training
export const ConnectSheet: FC<{
  address?: string;
  connect: (address: string) => Promise<ConnectResult>;
  onResult: (result: Connected) => void;
  onClose: () => void;
}> = ({ address = '', connect, onResult, onClose }) => {
  const [text, setText] = useState(address);
  const { shared } = useText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const noteId = useId();

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    let result: ConnectResult;
    try {
      result = await connect(text.trim());
    } catch (e) {
      // The name only: a message can carry the key
      console.error('The connect failed', e instanceof Error ? e.name : typeof e);
      result = { kind: 'failed', message: FAILED };
    }
    if (result.kind === 'connected' || result.kind === 'choose') {
      onResult(result);
      return;
    }
    setBusy(false);
    if (result.kind === 'failed') setError(result.message);
  };

  return (
    <SheetForm
      title="Connect a server"
      sub="The address of your own openRun server."
      onClose={busy ? undefined : onClose}
      error={error}
      actions={
        <>
          <Button disabled={busy || text.trim() === ''} onClick={() => void submit()}>
            {busy ? 'Connecting…' : shared.continue}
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
            <span className="setup-label">Server address</span>
            <input
              className="setup-input"
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="https://"
              aria-describedby={noteId}
              disabled={busy}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          </label>
          <span id={noteId} className="setup-hint">
            You sign in on your server&apos;s own page next. openRun never sees your password.
          </span>
        </div>
      </div>
    </SheetForm>
  );
};
