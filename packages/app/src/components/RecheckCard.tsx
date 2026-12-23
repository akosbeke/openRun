import { useState } from 'react';
import type { FC } from 'react';
import { applyOperation, fingerprint, proposalOf } from '@plansays/training';
import type { DistanceUnit, IsoDate, PlanRequest, Proposal } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import type { SyncedChange } from '@plansays/text';
import type { Operation, TrainingDocument } from '@plansays/training';
import type { Sync } from '../lib/sync/controller';
import { changeOf, isRefusal } from '../lib/sync/queue';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { ChangePreview } from './ChangePreview';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

export const RecheckCard: FC<{
  change: SyncedChange;
  behind: number;
  today: IsoDate;
  onOpen: () => void;
}> = ({ change, behind, today, onOpen }) => {
  const { title, notice } = useText().data.server.recheck;
  const unit = useUnit();
  return (
    <Notice label={title} text={notice(change, behind, { unit, today })}>
      <Button onClick={onOpen}>{title}</Button>
    </Notice>
  );
};

export type Held =
  | { kind: 'proposal'; proposal: Proposal }
  | { kind: 'start'; request: PlanRequest; unit: DistanceUnit }
  | { kind: 'unknown' };

// What Apply would make of the change on the server's plan: before it (the plan the phone caught up
// to) and after it (the server's answer). Unknown when the phone's engine can't work it out there or
// gets another plan than the server did
export function heldOn(before: TrainingDocument, after: TrainingDocument, op: Operation): Held {
  if (op.op === 'startPlan') return { kind: 'start', request: op.args.request, unit: op.args.unit };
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

// Nothing is applied here until the controller's call succeeds
export const RecheckPreview: FC<{
  sync: Pick<Sync, 'recheck' | 'applyRecheck' | 'dropRecheck'>;
  behind: number;
  today: IsoDate;
  onClose: () => void;
}> = ({ sync, behind, today, onClose }) => {
  const { adjust, data } = useText();
  const words = data.server.recheck;
  const { apply: applyLabel, recheck: preview } = adjust.proposal;
  const unit = useUnit();
  const [{ change, held }] = useState(() => {
    const found = sync.recheck();
    if (found === undefined) throw new Error('No change waits for a recheck');
    const op = found.entry.operation;
    return { change: changeOf(op), held: heldOn(found.before, found.after, op) };
  });
  const label = data.changeName(change, { unit, today });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'apply' | 'drop'>();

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
        setError(choice);
        return;
      }
    }
    onClose();
  };
  const failed = error && words.failed[error];
  const apply = () => void run('apply');
  const drop = () => void run('drop');

  if (held.kind === 'proposal') {
    return (
      <ChangePreview
        proposal={held.proposal}
        label={label}
        onApply={apply}
        onCancel={onClose}
        recheck={{ behind, busy, error: failed, onDrop: drop }}
      />
    );
  }
  return (
    <SheetForm
      title={label}
      onClose={busy ? undefined : onClose}
      error={failed}
      actions={
        <>
          {held.kind === 'start' && (
            <Button disabled={busy} onClick={apply}>
              {applyLabel}
            </Button>
          )}
          <Button kind="quiet" disabled={busy} onClick={drop}>
            {preview.drop}
          </Button>
        </>
      }
    >
      {held.kind === 'start' ? (
        <>
          <p className="preview-warnings">{preview.why}</p>
          <p className="body">{unbroken(words.start(held.request, held.unit))}</p>
        </>
      ) : (
        <p className="preview-warnings">{words.notShown}</p>
      )}
      {behind > 0 && <p className="sheet-note">{preview.behind(behind)}</p>}
    </SheetForm>
  );
};
