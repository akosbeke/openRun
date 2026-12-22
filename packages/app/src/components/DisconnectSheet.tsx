import { useState } from 'react';
import type { FC } from 'react';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

export const DisconnectSheet: FC<{
  host: string;
  // Changes not on the server yet
  waiting: number;
  onDisconnect: () => Promise<void>;
  onCancel: () => void;
}> = ({ host, waiting, onDisconnect, onCancel }) => {
  const { data, shared } = useText();
  const words = data.server.disconnect;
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
      title={words.title(host)}
      sub={words.sub}
      onClose={busy ? undefined : onCancel}
      error={failed ? words.failed : undefined}
      actions={
        <>
          <Button disabled={busy} onClick={() => void disconnect()}>
            {busy ? words.disconnecting : words.action}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      {waiting > 0 && <p className="setup-hint">{words.waiting(waiting)}</p>}
      <p className="sheet-note">{words.note}</p>
    </SheetForm>
  );
};
