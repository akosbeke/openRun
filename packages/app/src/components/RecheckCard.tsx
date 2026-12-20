import { useState } from 'react';
import type { FC } from 'react';
import { proposalOf } from '@openrun/training';
import type { Proposal } from '@openrun/engine';
import type { Operation, TrainingDocument } from '@openrun/training';
import type { Sync } from '../lib/sync/controller';
import { operationLabel } from '../lib/sync/queue';
import { ChangePreview, behindText } from './ChangePreview';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

const TITLE = 'Check a change again';

const waitText = (n: number) =>
  n === 0 ? '' : n === 1 ? ' 1 change waits behind it.' : ` ${n} changes wait behind it.`;

export const RecheckCard: FC<{ label: string; behind: number; onOpen: () => void }> = ({
  label,
  behind,
  onOpen,
}) => (
  <Notice label={TITLE} text={`“${label}” works out differently now.${waitText(behind)}`}>
    <Button onClick={onOpen}>{TITLE}</Button>
  </Notice>
);

// What Apply would make of the change on the server's plan; undefined when the phone's engine
// can't work it out there
function proposalOn(document: TrainingDocument, op: Operation): Proposal | undefined {
  if (!('entry' in op)) return undefined;
  try {
    return proposalOf(document, op, { today: op.today }, op.waiting);
  } catch (e) {
    console.warn(
      'The change cannot be previewed on the server’s plan',
      e instanceof Error ? e.name : typeof e,
    );
    return undefined;
  }
}

const FAILED = {
  apply: "Couldn't apply the change. Try again.",
  drop: "Couldn't drop the change. Try again.",
};

// Nothing is applied here until the controller's call succeeds
export const RecheckPreview: FC<{
  sync: Pick<Sync, 'recheck' | 'applyRecheck' | 'dropRecheck'>;
  behind: number;
  onClose: () => void;
}> = ({ sync, behind, onClose }) => {
  const [held] = useState(() => {
    const found = sync.recheck();
    if (found === undefined) throw new Error('No change waits for a recheck');
    return {
      label: operationLabel(found.entry.operation),
      proposal: proposalOn(found.document, found.entry.operation),
    };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (choice: 'apply' | 'drop') => {
    setBusy(true);
    setError(undefined);
    try {
      await (choice === 'apply' ? sync.applyRecheck() : sync.dropRecheck());
    } catch (e) {
      console.error(
        choice === 'apply' ? 'Could not apply the change again' : 'Could not drop the change',
        e instanceof Error ? e.name : typeof e,
      );
      setBusy(false);
      setError(FAILED[choice]);
      return;
    }
    onClose();
  };
  const drop = () => void run('drop');

  if (held.proposal === undefined) {
    return (
      <SheetForm
        title={held.label}
        onClose={busy ? undefined : onClose}
        error={error}
        actions={
          <Button kind="quiet" disabled={busy} onClick={drop}>
            Drop it
          </Button>
        }
      >
        <p className="preview-warnings">
          Your plan changed on another device since you made this, and this change can&apos;t be
          previewed on it now.
        </p>
        {behind > 0 && <p className="sheet-note">{behindText(behind)}</p>}
      </SheetForm>
    );
  }
  return (
    <ChangePreview
      proposal={held.proposal}
      label={held.label}
      onApply={() => void run('apply')}
      onCancel={onClose}
      recheck={{ behind, busy, error, onDrop: drop }}
    />
  );
};
