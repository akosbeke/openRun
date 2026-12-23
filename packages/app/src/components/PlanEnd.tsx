import { useId } from 'react';
import type { ReactNode } from 'react';
import type { DistanceUnit, IsoDate, PaceZones, Plan } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import type { Text } from '@plansays/text';
import { followerStart } from '@plansays/training';
import type { ArchivedPlan, ChainState } from '@plansays/training';
import type { ArchiveList } from '../lib/archiveStore';
import { toHash } from '../lib/route';
import { planDates } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { Button } from './ui/Button';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

export type Chain = Pick<ChainState, 'next' | 'nextError' | 'extendError' | 'lined'>;

function Group({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section className="plan-group" aria-labelledby={headingId}>
      <h3 id={headingId} className="plan-group-title">
        {title}
      </h3>
      {children}
    </section>
  );
}

const Status = ({ text }: { text: string }) => (
  <p role="status" className="plan-text">
    {unbroken(text)}
  </p>
);

function nextText(
  { plan, lined }: NonNullable<Chain['next']>,
  unit: DistanceUnit,
  text: Text,
): string {
  const words = text.plan.next;
  if (plan.request.kind === 'recovery') return words.recovery(plan.weeks.length);
  if (!lined && plan.openEnded) return words.easyRunning;
  return words.starts(plan.request, plan.request.startDate, unit);
}

function NextPlan({
  plan,
  date,
  chain: { next, nextError, extendError, lined },
  onLineUp,
  onRemoveLined,
}: {
  plan: Plan;
  date: IsoDate;
  chain: Chain;
  onLineUp: (() => void) | undefined;
  onRemoveLined: () => void;
}) {
  const unit = useUnit();
  const text = useText();
  const words = text.plan.next;
  // Behind a race plan the lined-up plan is not built yet; it starts after the recovery
  const waiting = next?.lined ? undefined : lined;
  return (
    <Group title={words.heading}>
      {next && <Row title={nextText(next, unit, text)} href={toHash({ name: 'next' }, date)} />}
      {waiting && (
        <Row
          title={words.starts(waiting, followerStart(plan, next?.plan) ?? waiting.startDate, unit)}
        />
      )}
      {nextError !== undefined && <Status text={words.notBuilt(nextError, unit)} />}
      {extendError !== undefined && <Status text={words.notExtended(extendError, unit)} />}
      {lined ? (
        <div className="plan-buttons">
          {onLineUp && (
            <Button kind="quiet" onClick={onLineUp}>
              {words.change}
            </Button>
          )}
          <Button kind="quiet" onClick={onRemoveLined}>
            {text.shared.remove}
          </Button>
        </div>
      ) : (
        onLineUp && <Row title={words.setUp} onClick={onLineUp} />
      )}
    </Group>
  );
}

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
  const { entries, dropped, indexReadable } = archive;
  const notice = !indexReadable
    ? text.plan.past.noneRead
    : dropped > 0
      ? text.plan.past.someNotRead
      : undefined;
  return (
    <>
      {notice !== undefined && <Status text={notice} />}
      <ul className="rows">
        {entries.map((entry) => (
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

function PastPlans({ archive, date }: { archive: ArchiveList; date: IsoDate }) {
  const { past } = useText().plan;
  if (!hasPastPlans(archive)) return null;
  return (
    <Group title={past.heading}>
      <PastPlanRows archive={archive} date={date} />
    </Group>
  );
}

export const YourPlans = ({
  plan,
  date,
  chain,
  archive,
  onNewPlan,
  onLineUp,
  onRemoveLined,
}: {
  plan: Plan;
  date: IsoDate;
  chain: Chain;
  archive: ArchiveList;
  onNewPlan: (() => void) | undefined;
  onLineUp: (() => void) | undefined;
  onRemoveLined: () => void;
}) => {
  const words = useText().plan;
  return (
    <Panel title={words.yourPlans} label={words.yourPlans}>
      <NextPlan
        plan={plan}
        date={date}
        chain={chain}
        onLineUp={onLineUp}
        onRemoveLined={onRemoveLined}
      />
      <PastPlans archive={archive} date={date} />
      {onNewPlan && (
        <>
          <Row title={words.newPlan} onClick={onNewPlan} />
          {/* The developer view */}
          {!__DEMO__ && <Row title={words.plans} href={toHash({ name: 'plans' }, date)} />}
        </>
      )}
    </Panel>
  );
};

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
        <p className="plan-text">
          {vdot === undefined ? words.noPaces : words.vdot(vdot, vdotEstimated === true)}
        </p>
        {plan.warnings.length > 0 && (
          <>
            <h3 className="plan-group-title">{words.warnings}</h3>
            <ul>
              {text.warnings(plan.warnings, unit).map((line, i) => (
                <li key={i} className="plan-text">
                  {unbroken(line)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </>
  );
}
