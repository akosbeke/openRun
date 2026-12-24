import type { FC } from 'react';
import { unbroken } from '@plansays/text';
import type { LostData } from '@plansays/text';
import type { Missing } from '../lib/export/collect';
import { localToday } from '../lib/dates';
import type { RestoreSummary } from '../lib/restore/merge';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// How many of each kind can't be read. The line of the plan says when that can't
function countLost(missing: readonly Missing[]): Partial<Record<LostData, number>> {
  const counts: Partial<Record<LostData, number>> = {};
  for (const { kind, count = 1 } of missing) {
    if (kind !== 'plan' && kind !== 'storedFiles') counts[kind] = (counts[kind] ?? 0) + count;
  }
  return counts;
}

export const Line: FC<{ label: string; lines: readonly string[] }> = ({ label, lines }) => (
  <>
    <dt className="restore-label">{label}</dt>
    <dd className="restore-lines">
      {lines.map((text, i) => (
        <p key={i} className="restore-value body">
          {unbroken(text)}
        </p>
      ))}
    </dd>
  </>
);

export const RestoreSheet: FC<{
  summary: RestoreSummary;
  restoring: boolean;
  exporting: boolean;
  exportNote: string | undefined;
  canExport: boolean;
  onExport: () => void;
  onRestore: () => void;
  onCancel: () => void;
}> = ({ summary, restoring, exporting, exportNote, canExport, onExport, onRestore, onCancel }) => {
  const unit = useUnit();
  const { data, shared } = useText();
  const words = data.restore;
  const busy = restoring || exporting;

  const { plan, toPastPlans, activitiesAdded, activitiesUnreadableHere } = summary;
  const planLines = [
    plan.kind === 'restored' ? words.plan(plan, unit) : words.noPlan(plan.kind, plan.planHere),
    ...(toPastPlans ? [words.toPastPlans(toPastPlans, unit)] : []),
  ];
  const lost = countLost(summary.unreadable);

  return (
    <SheetForm
      title={words.title}
      {...(summary.savedAt !== undefined && {
        sub: words.saved(localToday(new Date(summary.savedAt))),
      })}
      onClose={busy ? undefined : onCancel}
      actions={
        <>
          <Button disabled={busy} onClick={onRestore}>
            {restoring ? words.restoring : words.confirm}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <dl className="restore-list">
        <Line label={words.label.plan} lines={planLines} />
        {summary.pastPlansAdded > 0 && (
          <Line label={words.label.pastPlans} lines={[words.pastPlans(summary.pastPlansAdded)]} />
        )}
        <Line label={words.label.runs} lines={[words.runs(summary.runsAdded, summary.runsHere)]} />
        {(activitiesAdded > 0 || activitiesUnreadableHere) && (
          <Line
            label={words.label.activities}
            lines={[words.activities(activitiesAdded, activitiesUnreadableHere)]}
          />
        )}
        {summary.startTimesChanged > 0 && (
          <Line
            label={words.label.startTimes}
            lines={[words.startTimes(summary.startTimesChanged)]}
          />
        )}
        {summary.unlogged > 0 && (
          <Line label={words.label.unlogged} lines={[words.unlogged(summary.unlogged)]} />
        )}
        {Object.keys(lost).length > 0 && (
          <Line label={words.label.lost} lines={[words.lost(lost)]} />
        )}
      </dl>
      {summary.incomplete && <p className="setup-hint">{words.incomplete}</p>}
      <div role="status">{exportNote && <p className="sheet-message">{exportNote}</p>}</div>
      {canExport && (
        <Button kind="quiet" disabled={busy} onClick={onExport}>
          {exporting ? data.exports.preparing : data.exports.current}
        </Button>
      )}
    </SheetForm>
  );
};
