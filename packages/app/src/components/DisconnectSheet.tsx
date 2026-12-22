import { useState } from 'react';
import type { FC } from 'react';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

const waitingText = (n: number) =>
  n === 1
    ? "1 change hasn't reached the server. It stays on this phone only."
    : `${n} changes haven't reached the server. They stay on this phone only.`;

export const DisconnectSheet: FC<{
  host: string;
  // Changes not on the server yet
  waiting: number;
  onDisconnect: () => Promise<void>;
  onCancel: () => void;
}> = ({ host, waiting, onDisconnect, onCancel }) => {
  const { shared } = useText();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const disconnect = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await onDisconnect();
    } catch (e) {
      console.error('Could not disconnect', e instanceof Error ? e.name : typeof e);
      setBusy(false);
      setFailed(true);
    }
  };

  return (
    <SheetForm
      title={`Disconnect from ${host}?`}
      sub="Your training stays on this phone, and changes stay here from now on. The server keeps its copy."
      onClose={busy ? undefined : onCancel}
      error={failed ? "Couldn't disconnect. Try again." : undefined}
      actions={
        <>
          <Button disabled={busy} onClick={() => void disconnect()}>
            {busy ? 'Disconnecting…' : 'Disconnect'}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      {waiting > 0 && <p className="setup-hint">{waitingText(waiting)}</p>}
      <p className="sheet-note">
        To remove this phone&apos;s key from the server, use your account page there.
      </p>
    </SheetForm>
  );
};
