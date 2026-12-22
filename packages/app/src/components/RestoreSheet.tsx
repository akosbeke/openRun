import type { FC } from 'react';
import type { Missing } from '../lib/export/collect';
import { localToday } from '../lib/dates';
import type { PlanLine, RestoreSummary } from '../lib/restore/merge';
import { planName } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

const TITLE = 'Restore from a file';

// What a kind of unreadable data is called, singular and plural; kinds with no plural are named as a whole
const UNREADABLE: readonly [Missing['kind'], string, string?][] = [
  ['run', 'run', 'runs'],
  ['activity', 'activity', 'activities'],
  ['track', 'track', 'tracks'],
  ['pastPlan', 'past plan', 'past plans'],
  ['history', 'change', 'changes'],
  ['log', 'log entry', 'log entries'],
  ['nextPlan', 'the next plan'],
  ['linedUp', 'the lined-up plan'],
  ['raceResult', 'a race result'],
  ['racePlanId', 'a race result'],
  ['fitness', 'the fitness history'],
  ['unit', 'the unit'],
  ['theme', 'the theme'],
  ['heartRate', 'the heart-rate settings'],
  ['runs', 'the runs'],
  ['activities', 'the activities'],
  ['pastPlans', 'the past plans'],
];

function unreadableText(missing: readonly Missing[]): string {
  const parts: string[] = [];
  for (const [kind, one, many] of UNREADABLE) {
    const found = missing.filter((m) => m.kind === kind);
    if (found.length === 0) continue;
    const n = found.reduce((sum, m) => sum + (m.count ?? 1), 0);
    const text = many === undefined ? one : `${n} ${n === 1 ? one : many}`;
    if (!parts.includes(text)) parts.push(text);
  }
  return parts.join(', ');
}

const runs = (n: number) => `${n} ${n === 1 ? 'run' : 'runs'}`;

export const Line: FC<{ label: string; lines: readonly string[] }> = ({ label, lines }) => (
  <>
    <dt className="restore-label">{label}</dt>
    <dd className="restore-lines">
      {lines.map((text) => (
        <p key={text} className="restore-value body">
          {text}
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
  const text = useText();
  const busy = restoring || exporting;
  const name = ({ request, end }: PlanLine) =>
    end === undefined
      ? planName(request, unit, text)
      : `${planName(request, unit, text)} · ${text.format.date(end, 'long')}`;

  const { plan, toPastPlans } = summary;
  const planLines: string[] = [];
  if (plan.kind === 'restored') planLines.push(name(plan));
  else {
    const what =
      plan.kind === 'none' ? 'This file has no plan.' : "The plan in this file can't be read.";
    planLines.push(plan.planHere ? `${what} Your plan here stays.` : what);
  }
  if (toPastPlans) planLines.push(`${name(toPastPlans)} moves to Past plans`);

  const added = `${summary.runsAdded} added`;
  const runLines = [summary.runsHere > 0 ? `${added} · ${summary.runsHere} already here` : added];
  const { activitiesAdded, activitiesUnreadableHere } = summary;
  const activityLines: string[] = [];
  if (activitiesUnreadableHere) {
    activityLines.push(
      activitiesAdded > 0
        ? `the list here can't be read and is replaced · ${activitiesAdded} added`
        : "the list here can't be read",
    );
  } else if (activitiesAdded > 0) activityLines.push(`${activitiesAdded} added`);
  const unlogged =
    summary.unlogged === 1
      ? "1 run stays in Activity, but isn't logged in the plan"
      : `${runs(summary.unlogged)} stay in Activity, but aren't logged in the plan`;
  const cannotRead = unreadableText(summary.unreadable);

  return (
    <SheetForm
      title={TITLE}
      {...(summary.savedAt !== undefined && {
        sub: `Saved ${text.format.date(localToday(new Date(summary.savedAt)), 'long')}`,
      })}
      onClose={busy ? undefined : onCancel}
      actions={
        <>
          <Button disabled={busy} onClick={onRestore}>
            {restoring ? 'Restoring…' : 'Restore'}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </>
      }
    >
      <dl className="restore-list">
        <Line label="Your plan" lines={planLines} />
        {summary.pastPlansAdded > 0 && (
          <Line label="Past plans" lines={[`${summary.pastPlansAdded} added`]} />
        )}
        <Line label="Runs" lines={runLines} />
        {activityLines.length > 0 && <Line label="Activities" lines={activityLines} />}
        {summary.unlogged > 0 && <Line label="After this file was saved" lines={[unlogged]} />}
        {cannotRead !== '' && <Line label="Can't be read" lines={[cannotRead]} />}
      </dl>
      {summary.incomplete && (
        <p className="setup-hint">Some data was already missing when this file was saved.</p>
      )}
      <div role="status">{exportNote && <p className="sheet-message">{exportNote}</p>}</div>
      {canExport && (
        <Button kind="quiet" disabled={busy} onClick={onExport}>
          {exporting ? 'Preparing…' : "Export what's here now"}
        </Button>
      )}
    </SheetForm>
  );
};
