import type { DistanceUnit, IsoDate, PaceZones, Plan } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import type { Text } from '@plansays/text';
import type { ArchivedPlan, ChainState } from '@plansays/training';
import type { ArchiveList } from '../lib/archiveStore';
import { toHash } from '../lib/route';
import { planDates } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

export type Chain = Pick<ChainState, 'next' | 'nextError' | 'extendError' | 'lined'>;

type NextWords = Pick<Text['plan']['next'], 'recovery' | 'easyRunning' | 'starts'>;

// The next plan in the words of the place that names it
export function nextText(
  { plan: { request, weeks, openEnded }, lined }: NonNullable<Chain['next']>,
  unit: DistanceUnit,
  words: NextWords,
): string {
  if (request.kind === 'recovery') return words.recovery(weeks.length);
  if (!lined && openEnded) return words.easyRunning;
  return words.starts(request, request.startDate, unit);
}

const unreadNotice = (
  { dropped, indexReadable }: ArchiveList,
  { noneRead, someNotRead }: Text['plan']['past'],
): string | undefined => {
  if (!indexReadable) return noneRead;
  return dropped > 0 ? someNotRead : undefined;
};

// What Your plans says under its name on Plan: first what went wrong, so it isn't missed there
export function plansSummary(
  { next, nextError, extendError }: Chain,
  archive: ArchiveList,
  unit: DistanceUnit,
  { plan: { next: problems, past, rows } }: Text,
): string {
  if (nextError !== undefined) return problems.notBuilt(nextError, unit);
  if (extendError !== undefined) return problems.notExtended(extendError, unit);
  const unread = unreadNotice(archive, past);
  if (unread !== undefined) return unread;
  if (next === undefined) return rows.plans;
  return nextText(next, unit, {
    recovery: rows.nextRecovery,
    easyRunning: rows.nextEasyRunning,
    starts: rows.nextStarts,
  });
}

export const Status = ({ text }: { text: string }) => (
  <p role="status" className="plan-text">
    {unbroken(text)}
  </p>
);

// Planned distance of the runs logged done, and of all runs
function runDistance(plan: Plan): { doneM: number; plannedM: number } {
  const done = new Set(plan.log?.filter((l) => l.status === 'done').map((l) => l.sessionId));
  let doneM = 0;
  let plannedM = 0;
  for (const s of plan.weeks.flatMap((w) => w.sessions)) {
    if (s.kind !== 'run' || s.estimatedDistanceM === undefined) continue;
    plannedM += s.estimatedDistanceM;
    if (done.has(s.id)) doneM += s.estimatedDistanceM;
  }
  return { doneM, plannedM };
}

function pastText(
  { plan, outcome, raceResult, end }: ArchivedPlan,
  unit: DistanceUnit,
  text: Text,
): string {
  const { doneM, plannedM } = runDistance(plan);
  const { past } = text.plan;
  return [
    planDates(plan, text, end),
    past.outcome[outcome],
    ...(plannedM > 0 ? [past.distanceDone(doneM, plannedM, unit)] : []),
    ...(raceResult ? [past.raceTime(raceResult.timeS)] : []),
  ].join(' · ');
}

export const hasPastPlans = ({ entries, dropped, indexReadable }: ArchiveList) =>
  entries.length > 0 || dropped > 0 || !indexReadable;

export function PastPlanRows({ archive, date }: { archive: ArchiveList; date: IsoDate }) {
  const unit = useUnit();
  const text = useText();
  const notice = unreadNotice(archive, text.plan.past);
  return (
    <>
      {notice !== undefined && <Status text={notice} />}
      <ul className="rows">
        {archive.entries.map((entry) => (
          <li key={entry.id}>
            <Row
              title={text.shared.planName(entry.plan.request, unit)}
              ownWords={entry.plan.request.kind !== 'race'}
              sub={pastText(entry, unit, text)}
              href={toHash({ name: 'past', id: entry.id }, date)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

const ZonePanel = ({
  title,
  className = '',
  rows,
}: {
  title: string;
  className?: string;
  rows: readonly { key: string; name: string; value: string }[];
}) => (
  <Panel title={title} label={title}>
    <table className={`table plan-zones ${className}`} aria-label={title}>
      <tbody>
        {rows.map(({ key, name, value }) => (
          <tr key={key}>
            <th scope="row">{name}</th>
            <td className="table-faint">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </Panel>
);

const PACE_ZONES: readonly (keyof PaceZones)[] = [
  'easyCeiling',
  'marathon',
  'threshold',
  'interval',
  'repetition',
];

export function PlanDetails({ plan }: { plan: Plan }) {
  const unit = useUnit();
  const text = useText();
  const words = text.plan.details;
  const { vdot, vdotEstimated, paces, hrZones } = plan.profile;
  const { paceWithUnit, paceCeiling, heartRateRange } = text.format.unbroken;
  return (
    <>
      {paces && (
        <ZonePanel
          title={words.paceZones}
          rows={PACE_ZONES.map((zone) => ({
            key: zone,
            name: words.paceZone[zone],
            value: (zone === 'easyCeiling' ? paceCeiling : paceWithUnit)(paces[zone], unit),
          }))}
        />
      )}
      {hrZones && (
        <ZonePanel
          title={words.hrZones}
          className="table-tight plan-hr-zones"
          rows={hrZones.map((zone, i) => ({
            key: String(i),
            name: words.hrZone(i + 1),
            value: heartRateRange(zone.min, zone.max),
          }))}
        />
      )}
      <Panel title={words.heading} label={words.heading}>
        {plan.warnings.length > 0 && (
          <ul>
            {text.warnings(plan.warnings, unit).map((line, i) => (
              <li key={i} className="plan-text">
                {unbroken(line)}
              </li>
            ))}
          </ul>
        )}
        <p className="plan-text">
          {unbroken(vdot === undefined ? words.noPaces : words.vdot(vdot, vdotEstimated === true))}
        </p>
      </Panel>
    </>
  );
}
