import { logFor } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, RaceSession, Week } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { daysBetween, raceSession } from '../lib/dates';
import { fitnessSourceLines } from '../lib/raceStats';
import { PHASE_NAMES } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { Figures } from './ui/Figures';
import { Icon } from './ui/Icon';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

const BAR_MAX = 96;
const BAR_MIN = 8;
// A phase name that doesn't fit its weeks becomes its first letter. The widths are estimated, not
// measured, for the tightest case: a phone 360 wide and Inter, the widest font
const CHART_WIDTH = 296;
const PHASE_CHAR_WIDTH = 7.2;
// Space before the next name
const PHASE_GAP = 6;

type Volume = { size: number; text: string };

function volumeOf(plan: Plan, unit: DistanceUnit, { format }: Text): (w: Week) => Volume {
  // A plan can switch from time to distance (run/walk lead-in), so distance is used only when every week has it.
  const byDistance = plan.weeks.every((w) => w.plannedDistanceM !== undefined);
  return ({ plannedDistanceM = 0, plannedDurationS }) =>
    byDistance
      ? { size: plannedDistanceM, text: format.distance(plannedDistanceM, unit) }
      : { size: plannedDurationS, text: format.duration(plannedDurationS) };
}

function doneShare(plan: Plan, week: Week): number {
  const runs = week.sessions.filter((s) => s.kind === 'run');
  const done = runs.filter((s) => logFor(plan, s.id)?.status === 'done');
  return runs.length === 0 ? 0 : done.length / runs.length;
}

// Which weeks of a long plan have their number: the current one always, and then none too close to it
function numbered(count: number, current: number | undefined): (w: Week, i: number) => boolean {
  const step = count >= 25 ? 3 : count >= 17 ? 2 : 1;
  return ({ index }, i) =>
    index === current ||
    (i % step === 0 && (current === undefined || Math.abs(index - current) >= step));
}

function Phase({
  phase: { name, startWeek, endWeek },
  plan,
}: {
  phase: Plan['phases'][number];
  plan: Plan;
}) {
  // A plan that starts mid-week has a week 0
  const column = (week: number) => week - (plan.weeks[0]?.index ?? 1) + 1;
  const width = ((endWeek - startWeek + 1) / plan.weeks.length) * CHART_WIDTH;
  const full = PHASE_NAMES[name];
  const fits = full.length * PHASE_CHAR_WIDTH + PHASE_GAP <= width;
  const weeks = startWeek === endWeek ? `week ${startWeek}` : `weeks ${startWeek} to ${endWeek}`;
  return (
    <span
      className="chart-phase"
      style={{ gridColumn: `${column(startWeek)} / ${column(endWeek) + 1}` }}
    >
      <span aria-hidden="true">{fits ? full : full.charAt(0)}</span>
      <span className="visually-hidden">{`${full}, ${weeks}`}</span>
    </span>
  );
}

function VolumeChart({
  plan,
  current,
  onWeek,
}: {
  plan: Plan;
  current: number | undefined;
  onWeek: ((index: number) => void) | undefined;
}) {
  const volume = volumeOf(plan, useUnit(), useText());
  const max = Math.max(1, ...plan.weeks.map((w) => volume(w).size));
  const barHeight = (w: Week) => Math.max(BAR_MIN, Math.round((volume(w).size / max) * BAR_MAX));
  const hasNumber = numbered(plan.weeks.length, current);
  const last = plan.weeks.at(-1);
  return (
    <div
      className="chart"
      role="group"
      aria-label="Weeks"
      style={{ gridTemplateColumns: `repeat(${plan.weeks.length}, minmax(0, 1fr))` }}
    >
      {plan.weeks.map((w, i) => {
        const share = doneShare(plan, w);
        const column = {
          className: 'chart-week',
          style: { gridColumn: i + 1 },
          'aria-label': `Week ${w.index}, ${volume(w).text}`,
          'aria-current': w.index === current ? ('true' as const) : undefined,
        };
        const content = (
          <>
            <span className="chart-bar" style={{ height: barHeight(w) }}>
              {share > 0 && <span className="chart-done" style={{ height: `${share * 100}%` }} />}
            </span>
            <span className="chart-number">{hasNumber(w, i) && w.index}</span>
          </>
        );
        return onWeek ? (
          <button key={w.index} type="button" {...column} onClick={() => onWeek(w.index)}>
            {content}
          </button>
        ) : (
          <div key={w.index} role="img" {...column}>
            {content}
          </div>
        );
      })}
      {last && raceSession(plan) && (
        <span
          className="chart-flag"
          role="img"
          aria-label="Race"
          style={{ paddingBottom: barHeight(last) }}
        >
          <Icon name="flag" size={18} />
        </span>
      )}
      {plan.phases.map((phase) => (
        <Phase key={phase.name + phase.startWeek} phase={phase} plan={plan} />
      ))}
    </div>
  );
}

const raceFigures = (
  { date, forecast, goalTimeS }: RaceSession,
  today: IsoDate,
  { format, shared }: Text,
) => [
  shared.raceCountdown(daysBetween(today, date)),
  ...(forecast
    ? [{ label: 'Estimated finish', value: format.raceRangeParts(forecast.fastS, forecast.slowS) }]
    : []),
  ...(goalTimeS !== undefined
    ? [{ label: 'Your goal', value: format.raceTimeParts(goalTimeS) }]
    : []),
];

// shown: the part of the plan before its follower takes over; today left out: a read-only plan,
// with the chart only; onWeek left out: the weeks open nothing
export function PlanOverview({
  plan,
  shown,
  current,
  today,
  fitnessHref,
  onWeek,
}: {
  plan: Plan;
  shown: Plan;
  current: number | undefined;
  today?: IsoDate;
  fitnessHref?: string;
  onWeek?: (index: number) => void;
}) {
  const unit = useUnit();
  const text = useText();
  const race = raceSession(plan);
  const chart = <VolumeChart plan={shown} current={current} onWeek={onWeek} />;
  if (today === undefined || !race) return <Panel>{chart}</Panel>;
  return (
    <Panel>
      <Figures figures={raceFigures(race, today, text)} />
      {chart}
      <Row
        title="Fitness today"
        sub={fitnessSourceLines(plan, today, unit, text).map((line) => (
          <span key={line} className="row-sub-line">
            {line}{' '}
          </span>
        ))}
        value={text.format.raceTime(race.targetTimeS)}
        {...(fitnessHref !== undefined && { href: fitnessHref })}
      />
    </Panel>
  );
}
