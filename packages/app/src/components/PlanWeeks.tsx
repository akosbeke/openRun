import { useImperativeHandle, useState } from 'react';
import type { Ref } from 'react';
import { flushSync } from 'react-dom';
import { chainEnd } from '@openrun/engine';
import type {
  ActivityRecord,
  ActivitySession,
  DistanceUnit,
  IsoDate,
  Plan,
  Session,
  StrengthSession,
  Week,
} from '@openrun/engine';
import type { Text } from '@openrun/text';
import { addDays, weekEnd } from '../lib/dates';
import {
  STATE_TITLES,
  STATE_WORDS,
  dayLabel,
  mainSession,
  sessionSeconds,
  sessionState,
} from '../lib/dayState';
import type { DayContext, SessionState } from '../lib/dayState';
import { activitySize } from '../lib/format';
import { keepHere, keptHere } from '../lib/navigation';
import { toHash } from '../lib/route';
import {
  PHASE_NAMES,
  activityNote,
  dayEffort,
  forActivityNote,
  noteTitle,
  sessionBars,
  sessionRowText,
} from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { ActivityGlyph } from './ActivityRow';
import { WorkoutShape } from './WorkoutShape';
import { fillProps } from './ui/EffortPanel';
import { Icon } from './ui/Icon';
import { Panel } from './ui/Panel';

const ADJUSTMENT_NOTES = {
  shortened: 'Shortened',
  away: 'Away',
  easing: 'Easing off',
  tuneUp: 'Tune-up race',
  return: 'Building back',
};

// The states a row says in words
const SAID: readonly SessionState[] = ['skipped', 'missed', 'waiting'];

const OPEN = 'earlierWeeks';

type Counted = Exclude<Session, StrengthSession | ActivitySession>;

// A race that is over can't be logged, so it counts as covered, but only beside something done: a
// week with nothing done reads as its total, like its empty bar in the chart. Strength and
// activities are not in the total
function coveredSessions(week: Week, ctx: DayContext): Counted[] {
  const inState = (wanted: SessionState) =>
    week.sessions.filter(
      (s): s is Counted =>
        s.kind !== 'strength' && s.kind !== 'activity' && sessionState(s, ctx) === wanted,
    );
  const done = inState('done');
  if (done.length === 0) return [];
  return [...done, ...inState('past')];
}

function weekVolume(week: Week, ctx: DayContext, unit: DistanceUnit, text: Text): string {
  const covered = coveredSessions(week, ctx);
  const { plannedDistanceM, plannedDurationS } = week;
  if (plannedDistanceM === undefined) {
    const total = text.format.duration(plannedDurationS);
    const doneS = covered.reduce((sum, s) => sum + sessionSeconds(s), 0);
    return doneS > 0 ? `${text.format.duration(doneS)} of ${total}` : total;
  }
  const total = text.format.distance(plannedDistanceM, unit);
  const doneM = covered.reduce(
    (sum, s) => sum + (s.kind === 'run' ? (s.estimatedDistanceM ?? 0) : s.distanceM),
    0,
  );
  return doneM > 0 ? `${text.format.distanceNumber(doneM, unit)} of ${total}` : total;
}

// The activities of a day, as quiet lines and as words for its label
function useActivityLines(activities: readonly ActivityRecord[]) {
  const unit = useUnit();
  const text = useText();
  const parts = activities.map((a) => ({
    id: a.id,
    name: text.activityName(a.type),
    size: activitySize(a, unit, text),
  }));
  return {
    label: parts.map(({ name, size }) => `${name} ${size}`),
    lines: parts.map(({ id, name, size }) => (
      <span key={id} className="plan-day-note">{`${name} · ${size}`}</span>
    )),
  };
}

function SessionDay({
  session,
  weekday,
  now,
  ctx,
  href,
  activities,
}: {
  session: Session;
  weekday: string | undefined;
  now: boolean;
  ctx: DayContext;
  href: string;
  activities: readonly ActivityRecord[];
}) {
  const unit = useUnit();
  const text = useText();
  const { profile } = ctx.plan;
  const row = sessionRowText(session, unit, text);
  const { name, size } = row;
  const state = sessionState(session, ctx);
  const done = state === 'done';
  const word = STATE_WORDS[state];
  const note =
    session.kind === 'activity'
      ? activityNote(session, state)
      : (row.note ??
        (session.kind === 'run' ? forActivityNote(session, ctx.plan, text) : undefined));
  const said = SAID.includes(state) ? STATE_TITLES[state] : noteTitle(session, note);
  // As on Today, strength, an activity and a skipped run have no colour
  const colourless = session.kind === 'strength' || session.kind === 'activity';
  const effort = colourless || state === 'skipped' ? undefined : dayEffort(session, profile);
  const look = now ? fillProps('plan-day plan-day-today', effort) : { className: 'plan-day' };
  const logged = useActivityLines(activities);
  // An activity's note says its state already
  const label = [
    text.format.date(session.date, 'full'),
    name,
    note,
    size,
    session.kind === 'activity' ? undefined : word,
    ...logged.label,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <a {...look} href={href} aria-label={label} aria-current={now ? 'date' : undefined}>
      <span className="plan-day-weekday">{weekday}</span>
      {session.kind === 'activity' ? (
        <span className="plan-day-glyph">
          <ActivityGlyph type={session.type} size={20} />
        </span>
      ) : (
        <WorkoutShape
          bars={sessionBars(session, profile)}
          size="row"
          tone={now && effort !== undefined ? 'onFill' : 'effort'}
        />
      )}
      <span className="plan-day-text">
        <span className="plan-day-name">{name}</span>
        {said !== undefined && <span className="plan-day-note">{said}</span>}
        {logged.lines}
      </span>
      <span className="plan-day-size">{size}</span>
      <span className={done ? 'plan-day-mark plan-day-done' : 'plan-day-mark'}>
        <Icon name={done ? 'check' : 'chevron'} size={18} />
      </span>
    </a>
  );
}

// link: rest days open on Today, which shows only the current plan
function RestDay({
  day,
  now,
  ctx,
  link,
  activities,
}: {
  day: IsoDate;
  now: boolean;
  ctx: DayContext;
  link: boolean;
  activities: readonly ActivityRecord[];
}) {
  const unit = useUnit();
  const text = useText();
  const logged = useActivityLines(activities);
  const content = (
    <>
      <span className="plan-day-weekday">{text.format.date(day, 'weekday')}</span>{' '}
      <span className="plan-day-rest">
        Rest
        {logged.lines}
      </span>
    </>
  );
  if (!link) return <div className="plan-day">{content}</div>;
  return (
    <a
      className={now ? 'plan-day plan-day-today' : 'plan-day'}
      href={toHash({ name: 'today' }, day)}
      aria-label={[dayLabel(day, [], ctx, unit, text), ...logged.label].join(', ')}
      aria-current={now ? 'date' : undefined}
    >
      {content}
      <span className="plan-day-mark">
        <Icon name="chevron" size={18} />
      </span>
    </a>
  );
}

// last: its last day in the plan; today left out: no day is filled
function WeekPanel({
  week,
  last,
  today,
  ctx,
  href,
  readOnly,
  activities,
}: {
  week: Week;
  last: IsoDate;
  today: IsoDate | undefined;
  ctx: DayContext;
  href: (id: string) => string;
  readOnly: boolean;
  activities: readonly ActivityRecord[];
}) {
  const unit = useUnit();
  const text = useText();
  const { index, startDate, phase, isCutback, adjustment } = week;
  const sub = [
    text.format.dateRange(startDate, last),
    PHASE_NAMES[phase],
    isCutback && 'Cutback week',
    adjustment && ADJUSTMENT_NOTES[adjustment],
  ];
  const days = Array.from({ length: 7 }, (_, i) => addDays(startDate, i)).filter((d) => d <= last);
  return (
    <Panel>
      <div className="plan-week-head">
        <h2 id={`week-${index}`} className="plan-week-title">
          Week {index}
        </h2>
        <span className="plan-week-volume">{weekVolume(week, ctx, unit, text)}</span>
      </div>
      <p className="plan-week-sub">{sub.filter(Boolean).join(' · ')}</p>
      <ul className="plan-week-days" aria-label={`Week ${index} days`}>
        {days.map((day) => {
          const sessions = week.sessions.filter((s) => s.date === day);
          const main = mainSession(sessions);
          const own = activities.filter((a) => a.date === day);
          if (main === undefined)
            return (
              <li key={day}>
                <RestDay
                  day={day}
                  now={day === today}
                  ctx={ctx}
                  link={!readOnly}
                  activities={own}
                />
              </li>
            );
          return sessions.map((s, i) => (
            <li key={s.id}>
              <SessionDay
                session={s}
                weekday={i === 0 ? text.format.date(day, 'weekday') : undefined}
                now={day === today && s === main}
                ctx={ctx}
                href={href(s.id)}
                activities={i === 0 ? own : []}
              />
            </li>
          ));
        })}
      </ul>
    </Panel>
  );
}

function scrollToWeek(index: number) {
  const heading = document.getElementById(`week-${index}`);
  if (!heading) throw new Error(`No heading for week ${index}`);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  heading.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
}

// show: opens the earlier weeks if the week is one of them, then scrolls to it
export type WeeksHandle = { show: (index: number) => void };

// until: the plan's last day, when its follower takes over within the week
export function PlanWeeks({
  plan,
  ctx,
  href,
  activities,
  until,
  readOnly = false,
  ref,
}: {
  plan: Plan;
  ctx: DayContext;
  href: (id: string) => string;
  activities: readonly ActivityRecord[];
  until?: IsoDate | undefined;
  readOnly?: boolean;
  ref?: Ref<WeeksHandle>;
}) {
  const [open, setOpen] = useState(() => keptHere(OPEN));
  const setKept = (next: boolean) => {
    keepHere(OPEN, next);
    setOpen(next);
  };
  const lastDay = (week: Week): IsoDate => {
    const sunday = weekEnd(week);
    return until !== undefined && until < sunday ? until : sunday;
  };
  // A plan that is over has no today
  const today = readOnly || ctx.today > (until ?? chainEnd(plan)) ? undefined : ctx.today;
  const dayCtx = { ...ctx, activities };
  const isOver = (week: Week) => today !== undefined && lastDay(week) < today;
  const earlier = plan.weeks.filter(isOver);
  useImperativeHandle(ref, () => ({
    show: (index) => {
      if (!open && earlier.some((w) => w.index === index)) flushSync(() => setKept(true));
      scrollToWeek(index);
    },
  }));
  const panel = (week: Week) => (
    <WeekPanel
      key={week.index}
      week={week}
      last={lastDay(week)}
      today={today}
      ctx={dayCtx}
      href={href}
      readOnly={readOnly}
      activities={activities}
    />
  );
  return (
    <div className="plan-weeks">
      {earlier.length > 0 && (
        <button
          type="button"
          className="button plan-earlier"
          aria-expanded={open}
          onClick={() => setKept(!open)}
        >
          {earlier.length} earlier {earlier.length === 1 ? 'week' : 'weeks'}
          <Icon name="chevron" size={20} />
        </button>
      )}
      {(open ? plan.weeks : plan.weeks.filter((w) => !isOver(w))).map(panel)}
    </div>
  );
}
