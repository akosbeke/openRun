import { useId } from 'react';
import type { ReactNode } from 'react';
import type { DistanceUnit, IsoDate, Plan, Problem } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { followerStart } from '@openrun/training';
import type { ArchivedPlan, ChainState } from '@openrun/training';
import type { ArchiveList } from '../lib/archiveStore';
import { toHash } from '../lib/route';
import { OUTCOME_NAMES, planDates, planName } from '../lib/session';
import { wordProblem } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { warningTexts } from '../lib/warnings';
import { Button } from './ui/Button';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

export type Chain = Pick<ChainState, 'next' | 'nextError' | 'extendError' | 'lined'>;

const OWN: OwnMessages = {
  'plan-too-short': ({ params }) =>
    `Plan needs at least ${params.minWeeks} weeks, only ${params.availableWeeks} available`,
  'plan-too-long': ({ params }) =>
    `Race is too far away; latest sensible start date is ${params.start}`,
};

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
    {text}
  </p>
);

function nextText(
  { plan, lined }: NonNullable<Chain['next']>,
  unit: DistanceUnit,
  text: Text,
): string {
  if (plan.request.kind === 'recovery') {
    const n = plan.weeks.length;
    return `Recovery, ${n} ${n === 1 ? 'week' : 'weeks'}`;
  }
  if (!lined && plan.openEnded) return 'Easy running until you pick a goal';
  return `${planName(plan.request, unit, text)}, starts ${text.format.date(plan.request.startDate, 'short')}`;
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
  const because = (problem: Problem) =>
    problem.code === 'general' ? '.' : `: ${wordProblem(problem, text, unit, OWN)}`;
  // Behind a race plan the lined-up plan is not built yet; it starts after the recovery
  const waiting = next?.lined ? undefined : lined;
  return (
    <Group title="Next plan">
      {next && <Row title={nextText(next, unit, text)} href={toHash({ name: 'next' }, date)} />}
      {waiting && (
        <Row
          title={`${planName(waiting, unit, text)}, starts ${text.format.date(
            followerStart(plan, next?.plan) ?? waiting.startDate,
            'short',
          )}`}
        />
      )}
      {nextError !== undefined && (
        <Status text={`Your next plan couldn't be built${because(nextError)}`} />
      )}
      {extendError !== undefined && (
        <Status text={`Your plan couldn't be extended${because(extendError)}`} />
      )}
      {lined ? (
        <div className="plan-buttons">
          {onLineUp && (
            <Button kind="quiet" onClick={onLineUp}>
              Change
            </Button>
          )}
          <Button kind="quiet" onClick={onRemoveLined}>
            Remove
          </Button>
        </div>
      ) : (
        onLineUp && <Row title="Set up next plan" onClick={onLineUp} />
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
  return [
    planDates(plan, text, end),
    OUTCOME_NAMES[outcome],
    ...(plannedM > 0
      ? [`${text.format.distance(doneM, unit)} of ${text.format.distance(plannedM, unit)}`]
      : []),
    ...(raceResult ? [`Race ${text.format.raceTime(raceResult.timeS)}`] : []),
  ].join(' · ');
}

export const hasPastPlans = ({ entries, dropped, indexReadable }: ArchiveList) =>
  entries.length > 0 || dropped > 0 || !indexReadable;

export function PastPlanRows({ archive, date }: { archive: ArchiveList; date: IsoDate }) {
  const unit = useUnit();
  const text = useText();
  const { entries, dropped, indexReadable } = archive;
  const notice = !indexReadable
    ? "Past plans couldn't be read."
    : dropped > 0
      ? "Some past plans couldn't be read."
      : undefined;
  return (
    <>
      {notice !== undefined && <Status text={notice} />}
      <ul className="rows">
        {entries.map((entry) => (
          <li key={entry.id}>
            <Row
              title={planName(entry.plan.request, unit, text)}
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
  if (!hasPastPlans(archive)) return null;
  return (
    <Group title="Past plans">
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
}) => (
  <Panel title="Your plans" label="Your plans">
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
        <Row title="New plan" onClick={onNewPlan} />
        <Row title="Plans" href={toHash({ name: 'plans' }, date)} />
      </>
    )}
  </Panel>
);

const ZonePanel = ({
  title,
  className = 'table',
  rows,
}: {
  title: string;
  className?: string;
  rows: readonly (readonly [name: string, value: string])[];
}) => (
  <Panel title={title} label={title}>
    <table className={className} aria-label={title}>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td className="table-faint">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </Panel>
);

export function PlanDetails({ plan }: { plan: Plan }) {
  const unit = useUnit();
  const text = useText();
  const { vdot, vdotEstimated, paces, hrZones } = plan.profile;
  const pace = (sPerKm: number) => text.format.unbroken.paceWithUnit(sPerKm, unit);
  return (
    <>
      {paces && (
        <ZonePanel
          title="Pace zones"
          rows={[
            ['Easy', text.format.unbroken.paceCeiling(paces.easyCeiling, unit)],
            ['Marathon', pace(paces.marathon)],
            ['Threshold', pace(paces.threshold)],
            ['Interval', pace(paces.interval)],
            ['Repetition', pace(paces.repetition)],
          ]}
        />
      )}
      {hrZones && (
        <ZonePanel
          title="Heart rate zones"
          className="table table-tight plan-hr-zones"
          rows={hrZones.map((zone, i) => [
            `Zone ${i + 1}`,
            text.format.unbroken.heartRateRange(zone.min, zone.max),
          ])}
        />
      )}
      <Panel title="Plan details" label="Plan details">
        <p className="plan-text">
          {vdot === undefined
            ? 'Paces by effort'
            : `VDOT ${text.format.vdot(vdot)}${vdotEstimated ? ' (estimated)' : ''}`}
        </p>
        {plan.warnings.length > 0 && (
          <>
            <h3 className="plan-group-title">Warnings</h3>
            <ul>
              {warningTexts(plan.warnings, unit, text).map((line, i) => (
                <li key={i} className="plan-text">
                  {line}
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </>
  );
}
