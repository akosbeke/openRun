import { useState } from 'react';
import { onFirstClick } from '../lib/navigation';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// Asks before the demo's data is cleared. onConfirm: false when nothing was deleted; on success the
// page reloads
export function DemoSheet({
  title,
  body,
  confirm,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirm: string;
  onConfirm(): Promise<boolean>;
  onClose(): void;
}) {
  const { data, demo, shared } = useText();
  const [clearing, setClearing] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async () => {
    setClearing(true);
    setFailed(false);
    if (await onConfirm()) return;
    setClearing(false);
    setFailed(true);
  };
  return (
    <SheetForm
      title={title}
      onClose={clearing ? undefined : onClose}
      actions={
        <>
          <Button disabled={clearing} onClick={onFirstClick(() => void run())}>
            {clearing ? data.remove.deleting : confirm}
          </Button>
          <Button kind="quiet" disabled={clearing} onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <p className="body">{body}</p>
      <div role="status">{failed && <p className="sheet-message">{demo.failed}</p>}</div>
    </SheetForm>
  );
}
