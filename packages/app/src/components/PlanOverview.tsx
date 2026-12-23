import { daysBetween, logFor } from '@plansays/engine';
import type { IsoDate, Plan, RaceSession, Week } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import type { Amount, Text } from '@plansays/text';
import { raceSession } from '../lib/dates';
import { fitnessSourceLines } from '../lib/raceStats';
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

type Volume = { size: number; amount: Amount };

function volumeOf(plan: Plan): (w: Week) => Volume {
  // A plan can switch from time to distance (run/walk lead-in), so distance is used only when every week has it.
  const byDistance = plan.weeks.every((w) => w.plannedDistanceM !== undefined);
  return ({ plannedDistanceM = 0, plannedDurationS }) =>
    byDistance
      ? { size: plannedDistanceM, amount: { metres: plannedDistanceM } }
      : { size: plannedDurationS, amount: { seconds: plannedDurationS } };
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
  const {
    phaseName,
    plan: { overview },
  } = useText();
  // A plan that starts mid-week has a week 0
  const column = (week: number) => week - (plan.weeks[0]?.index ?? 1) + 1;
  const width = ((endWeek - startWeek + 1) / plan.weeks.length) * CHART_WIDTH;
  const full = phaseName[name];
  const fits = full.length * PHASE_CHAR_WIDTH + PHASE_GAP <= width;
  return (
    <span
      className="chart-phase"
      style={{ gridColumn: `${column(startWeek)} / ${column(endWeek) + 1}` }}
    >
      <span aria-hidden="true">{fits ? full : overview.phaseLetter[name]}</span>
      <span className="visually-hidden">{overview.phase(name, startWeek, endWeek)}</span>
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
  const unit = useUnit();
  const { overview } = useText().plan;
  const volume = volumeOf(plan);
  const max = Math.max(1, ...plan.weeks.map((w) => volume(w).size));
  const barHeight = (w: Week) => Math.max(BAR_MIN, Math.round((volume(w).size / max) * BAR_MAX));
  const hasNumber = numbered(plan.weeks.length, current);
  const last = plan.weeks.at(-1);
  return (
    <div
      className="chart"
      role="group"
      aria-label={overview.weeks}
      style={{ gridTemplateColumns: `repeat(${plan.weeks.length}, minmax(0, 1fr))` }}
    >
      {plan.weeks.map((w, i) => {
        const share = doneShare(plan, w);
        const column = {
          className: 'chart-week',
          style: { gridColumn: i + 1 },
          'aria-label': overview.week(w.index, volume(w).amount, unit),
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
          aria-label={overview.race}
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
  { format, plan: { overview, session }, shared }: Text,
) => [
  shared.raceCountdown(daysBetween(today, date)),
  ...(forecast
    ? [
        {
          label: session.figure.estimatedFinish,
          value: format.raceRangeParts(forecast.fastS, forecast.slowS),
        },
      ]
    : []),
  ...(goalTimeS !== undefined
    ? [{ label: overview.yourGoal, value: format.raceTimeParts(goalTimeS) }]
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
        title={text.plan.session.figure.fitnessToday}
        sub={fitnessSourceLines(plan, today, unit, text).map((line, i) => (
          <span key={i} className="row-sub-line">
            {unbroken(line)}{' '}
          </span>
        ))}
        value={text.format.raceTime(race.targetTimeS)}
        {...(fitnessHref !== undefined && { href: fitnessHref })}
      />
    </Panel>
  );
}
