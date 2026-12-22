import { useState } from 'react';
import type { FC } from 'react';
import { applyOperation, fingerprint, proposalOf } from '@openrun/training';
import type { IsoDate, Proposal } from '@openrun/engine';
import type { Operation, TrainingDocument } from '@openrun/training';
import type { Text } from '@openrun/text';
import type { Sync } from '../lib/sync/controller';
import { planName } from '../lib/session';
import { changeLabel, changeOf, isRefusal } from '../lib/sync/queue';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { ChangePreview, RECHECK_TEXT, behindText } from './ChangePreview';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

const TITLE = 'Check a change again';

function waitText(n: number): string {
  if (n === 0) return '';
  if (n === 1) return ' 1 change waits behind it.';
  return ` ${n} changes wait behind it.`;
}

export const RecheckCard: FC<{ label: string; behind: number; onOpen: () => void }> = ({
  label,
  behind,
  onOpen,
}) => (
  <Notice label={TITLE} text={`“${label}” works out differently now.${waitText(behind)}`}>
    <Button onClick={onOpen}>{TITLE}</Button>
  </Notice>
);

export type Held =
  { kind: 'proposal'; proposal: Proposal } | { kind: 'start'; plan: string } | { kind: 'unknown' };

// What Apply would make of the change on the server's plan: before it (the plan the phone caught up
// to) and after it (the server's answer). Unknown when the phone's engine can't work it out there or
// gets another plan than the server did
export function heldOn(
  before: TrainingDocument,
  after: TrainingDocument,
  op: Operation,
  text: Text,
): Held {
  if (op.op === 'startPlan')
    return { kind: 'start', plan: planName(op.args.request, op.args.unit, text) };
  if (!('entry' in op)) throw new Error(`A ${op.op} change is not re-checked`);
  try {
    if (fingerprint(applyOperation(before, op).doc) !== fingerprint(after)) {
      console.warn('The change cannot be previewed on the server’s plan', 'another plan');
      return { kind: 'unknown' };
    }
    return {
      kind: 'proposal',
      proposal: proposalOf(before, op, { today: op.today }, op.waiting),
    };
  } catch (e) {
    if (!isRefusal(e)) throw e;
    console.warn('The change cannot be previewed on the server’s plan', e.name);
    return { kind: 'unknown' };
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
  today: IsoDate;
  onClose: () => void;
}> = ({ sync, behind, today, onClose }) => {
  const text = useText();
  const unit = useUnit();
  const [{ change, held }] = useState(() => {
    const found = sync.recheck();
    if (found === undefined) throw new Error('No change waits for a recheck');
    const op = found.entry.operation;
    return { change: changeOf(op), held: heldOn(found.before, found.after, op, text) };
  });
  const label = changeLabel(change, text, { unit, today });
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
      // Hold still there: the choice wasn't recorded, so retry. Hold gone: it was recorded and the
      // sync failed after it; Settings shows that
      if (sync.recheck() !== undefined) {
        setBusy(false);
        setError(FAILED[choice]);
        return;
      }
    }
    onClose();
  };
  const apply = () => void run('apply');
  const drop = () => void run('drop');

  if (held.kind === 'proposal') {
    return (
      <ChangePreview
        proposal={held.proposal}
        label={label}
        onApply={apply}
        onCancel={onClose}
        recheck={{ behind, busy, error, onDrop: drop }}
      />
    );
  }
  return (
    <SheetForm
      title={label}
      onClose={busy ? undefined : onClose}
      error={error}
      actions={
        <>
          {held.kind === 'start' && (
            <Button disabled={busy} onClick={apply}>
              Apply
            </Button>
          )}
          <Button kind="quiet" disabled={busy} onClick={drop}>
            Drop it
          </Button>
        </>
      }
    >
      {held.kind === 'start' ? (
        <>
          <p className="preview-warnings">{RECHECK_TEXT}</p>
          <p className="body">This starts {held.plan} in place of the plan on your server.</p>
        </>
      ) : (
        <p className="preview-warnings">
          Your plan changed on another device since you made this. This change can&apos;t be shown
          on your server&apos;s plan.
        </p>
      )}
      {behind > 0 && <p className="sheet-note">{behindText(behind)}</p>}
    </SheetForm>
  );
};
