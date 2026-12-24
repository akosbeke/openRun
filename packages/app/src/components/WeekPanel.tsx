import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type {
  ActivityRecord,
  ActivitySession,
  DistanceUnit,
  IsoDate,
  Plan,
  Session,
  StrengthSession,
  Week,
} from '@plansays/engine';
import { unbroken } from '@plansays/text';
import type { SessionState, Text } from '@plansays/text';
import { daysOf, findSession, weekEnd } from '../lib/dates';
import { watchDayDrag } from '../lib/dayDrag';
import {
  dayLabel,
  mainSession,
  sessionSeconds,
  sessionState,
  startTimeText,
} from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { activitySize, sized } from '../lib/format';
import { tapHaptic } from '../lib/haptics';
import { toHash } from '../lib/route';
import { changedForActivity, dayEffort, sessionBars } from '../lib/session';
import { nameClass } from '../lib/ownWords';
import { focusOn } from '../lib/pageFocus';
import type { Propose } from '../lib/planStore';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { ActivityGlyph } from './ActivityRow';
import { moveDays } from './MoveSheet';
import { WorkoutShape } from './WorkoutShape';
import { IconButton } from './ui/Button';
import { fillProps } from './ui/EffortPanel';
import { Icon } from './ui/Icon';
import { Panel } from './ui/Panel';

// What the weeks on a page need. until: the plan's last day, when its follower takes over within the
// week
export type WeeksProps = {
  plan: Plan;
  ctx: DayContext;
  href: (id: string) => string;
  activities: readonly ActivityRecord[];
  until?: IsoDate | undefined;
};

// With it the sessions can be dragged to another day. Its plan is the whole one, as the plan shown
// can be cut at `until` and then lack the week a session was planned in
export type WeeksDrag = { plan: Plan; propose: Propose };

// What a row says under the name of its session
function rowNote(session: Session, state: SessionState, plan: Plan, text: Text) {
  const words = text.plan.session;
  if (state === 'skipped' || state === 'missed' || state === 'waiting') return words.state[state];
  if (session.kind === 'activity') return words.activityNote(state, session.effort);
  if (session.kind !== 'run') return words.note(session);
  const changed = changedForActivity(session, plan);
  return changed && words.forActivity(changed);
}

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
    const doneS = covered.reduce((sum, s) => sum + sessionSeconds(s), 0);
    return doneS > 0
      ? text.plan.week.timeDone(doneS, plannedDurationS)
      : text.format.duration(plannedDurationS);
  }
  const doneM = covered.reduce(
    (sum, s) => sum + (s.kind === 'run' ? (s.estimatedDistanceM ?? 0) : s.distanceM),
    0,
  );
  return doneM > 0
    ? text.plan.week.distanceDone(doneM, plannedDistanceM, unit)
    : text.format.distance(plannedDistanceM, unit);
}

// The activities of a day, as quiet lines
function ActivityLines({ activities }: { activities: readonly ActivityRecord[] }) {
  const unit = useUnit();
  const text = useText();
  return activities.map((a) => (
    <span key={a.id} className="plan-day-note">
      {unbroken(`${text.activityName(a.type)} · ${activitySize(a, unit, text)}`)}
    </span>
  ));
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
  const state = sessionState(session, ctx);
  const done = state === 'done';
  const startTime = startTimeText(session, ctx, text);
  const said = rowNote(session, state, ctx.plan, text);
  // As on Today, strength, an activity and a skipped run have no colour
  const colourless = session.kind === 'strength' || session.kind === 'activity';
  const effort = colourless || state === 'skipped' ? undefined : dayEffort(session, profile);
  const look = now ? fillProps('plan-day plan-day-today', effort) : { className: 'plan-day' };
  const label = text.plan.session.rowLabel(
    { session, state, startTime },
    session.kind === 'run' ? changedForActivity(session, ctx.plan) : undefined,
    activities.map((a) => sized(a, unit)),
    unit,
  );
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
        <span className={nameClass('plan-day-name', session)}>
          {unbroken(text.sessionName(session, unit))}
        </span>
        {said !== undefined && <span className="plan-day-note">{unbroken(said)}</span>}
        {startTime !== undefined && <span className="plan-day-note">{startTime}</span>}
        <ActivityLines activities={activities} />
      </span>
      <span className="plan-day-size">{unbroken(text.plan.session.size(session, unit))}</span>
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
  const content = (
    <>
      <span className="plan-day-weekday">{text.format.date(day, 'weekday')}</span>{' '}
      <span className="plan-day-rest">
        {text.plan.rest.title}
        <ActivityLines activities={activities} />
      </span>
    </>
  );
  if (!link) return <div className="plan-day">{content}</div>;
  return (
    <a
      className={now ? 'plan-day plan-day-today' : 'plan-day'}
      href={toHash({ name: 'today' }, day)}
      aria-label={dayLabel(day, [], ctx, unit, text, activities)}
      aria-current={now ? 'date' : undefined}
    >
      {content}
      <span className="plan-day-mark">
        <Icon name="chevron" size={18} />
      </span>
    </a>
  );
}

type Drag = { id: string; from: IsoDate; days: readonly IsoDate[]; over: IsoDate | undefined };

// Drags a session to another day on the page, in its own week or one beside it, which opens the
// preview of the move
export function useSessionDrag(
  { plan, ctx: { today }, until }: WeeksProps,
  { plan: wholePlan, propose }: Partial<WeeksDrag> = {},
) {
  const weeks = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const [error, setError] = useProblem();
  // The session of the last drop, whose week shows the error
  const [dropped, setDropped] = useState<string>();

  // The days a session can be dragged to; none without a drag. Worked out for the sessions on the
  // page only, and kept while one is dragged, as for a whole plan it takes a while
  const daysFor = useMemo(() => {
    const known = new Map<string, readonly IsoDate[]>();
    return (session: Session): readonly IsoDate[] => {
      if (!wholePlan || (session.kind !== 'run' && session.kind !== 'strength')) return [];
      const days = known.get(session.id) ?? moveDays(wholePlan, session, today, until);
      known.set(session.id, days);
      return days;
    };
  }, [wholePlan, today, until]);
  const lift = (id: string) => {
    const session = findSession(plan, id);
    if (!session) throw new Error(`No session ${id} in the plan`);
    tapHaptic();
    setDrag({ id, from: session.date, days: daysFor(session), over: undefined });
  };
  const drop = (id: string, toDate: IsoDate) => {
    const session = findSession(plan, id);
    if (!session || !daysFor(session).includes(toDate)) return;
    setDropped(id);
    setError(undefined);
    try {
      propose?.({ op: 'moveSession', args: { sessionId: id, toDate } });
    } catch (e) {
      setError(e);
    }
  };
  const latest = useRef({ lift, drop });
  latest.current = { lift, drop };

  const on = propose !== undefined;
  useEffect(() => {
    if (!on) return;
    if (!weeks.current) throw new Error('The weeks are not on the page');
    return watchDayDrag(weeks.current, {
      lift: (id) => latest.current.lift(id),
      over: (over) => setDrag((d) => d && (d.over === over ? d : { ...d, over })),
      drop: (id, day) => latest.current.drop(id, day),
      end: () => setDrag(undefined),
    });
  }, [on]);

  // What the row of a day shows while a session is dragged
  const dayProps = (day: IsoDate) => {
    const takes = drag === undefined || day === drag.from || drag.days.includes(day);
    const over = drag !== undefined && day !== drag.from && day === drag.over;
    return {
      'data-day': day,
      ...(takes ? over && { 'data-drop': 'over' } : { 'data-drop': 'off' }),
    };
  };
  const sessionProps = (session: Session) => ({
    ...(daysFor(session).length > 0 && { 'data-drag-id': session.id }),
    ...(drag?.id === session.id && { 'data-lifted': true }),
  });
  const errorIn = (week: Week) => (week.sessions.some((s) => s.id === dropped) ? error : undefined);
  const forgetDrop = useCallback(() => setDropped(undefined), []);
  return { weeks, dragging: { dayProps, sessionProps, errorIn }, forgetDrop };
}

type Dragging = ReturnType<typeof useSessionDrag>['dragging'];

// Where an open-ended base ends as its follower takes over within the week
export const lastDay = (week: Week, until: IsoDate | undefined): IsoDate => {
  const sunday = weekEnd(week);
  return until !== undefined && until < sunday ? until : sunday;
};

// What a scroll to a week brings on screen
const weekId = (index: number) => `week-${index}`;

// To the week before and after; undefined at the ends of the plan
type WeekSteps = { onPrevious: (() => void) | undefined; onNext: (() => void) | undefined };

// At an end of the plan the pressed button turns off, so the focus goes to the other one
function StepButtons({ onPrevious, onNext }: WeekSteps) {
  const { today } = useText().plan;
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const press = (step: () => void, pressed: typeof next, other: typeof next) => () => {
    flushSync(step);
    if (pressed.current?.disabled && other.current) focusOn(other.current);
  };
  return (
    <>
      <IconButton
        ref={previous}
        icon="back"
        label={today.previousWeek}
        onClick={onPrevious && press(onPrevious, previous, next)}
        disabled={!onPrevious}
      />
      <IconButton
        ref={next}
        icon="chevron"
        label={today.nextWeek}
        onClick={onNext && press(onNext, next, previous)}
        disabled={!onNext}
      />
    </>
  );
}

// steps: with them the head has their buttons, and the volume goes into the line under the title
export function WeekPanel({
  week,
  ctx,
  href,
  readOnly = false,
  activities,
  until,
  dragging: { dayProps, sessionProps, errorIn },
  steps,
  children,
}: Omit<WeeksProps, 'plan'> & {
  week: Week;
  readOnly?: boolean;
  dragging: Dragging;
  steps?: WeekSteps;
  children?: ReactNode;
}) {
  const unit = useUnit();
  const text = useText();
  const error = errorIn(week);
  const words = text.plan.week;
  const { index, startDate, phase, isCutback, adjustment } = week;
  const last = lastDay(week, until);
  const today = readOnly ? undefined : ctx.today;
  const dayCtx = { ...ctx, activities };
  const volume = unbroken(weekVolume(week, dayCtx, unit, text));
  const sub = [
    text.format.dateRange(startDate, last),
    text.phaseName[phase],
    isCutback && words.cutback,
    adjustment && words.adjustment[adjustment],
  ]
    .filter(Boolean)
    .join(' · ');
  const days = daysOf(week).filter((d) => d <= last);
  const id = weekId(index);
  return (
    <Panel>
      {steps ? (
        <div className="plan-week-head plan-week-steps">
          {/* Tells a screen reader the week it changed to */}
          <div id={id} className="plan-week-text" aria-live="polite" aria-atomic="true">
            <h2 className="plan-week-title">{words.title(index)}</h2>
            <p className="plan-week-sub">
              {sub} · <span className="plan-week-amount">{volume}</span>
            </p>
          </div>
          <StepButtons {...steps} />
        </div>
      ) : (
        <>
          <div className="plan-week-head">
            <h2 id={id} className="plan-week-title">
              {words.title(index)}
            </h2>
            <span className="plan-week-volume">{volume}</span>
          </div>
          <p className="plan-week-sub">{sub}</p>
        </>
      )}
      {error !== undefined && (
        <p role="alert" className="sheet-message">
          {unbroken(error)}
        </p>
      )}
      <ul className="plan-week-days" aria-label={words.days(index)}>
        {days.map((day) => {
          const sessions = week.sessions.filter((s) => s.date === day);
          const main = mainSession(sessions);
          const own = activities.filter((a) => a.date === day);
          if (main === undefined)
            return (
              <li key={day} {...dayProps(day)}>
                <RestDay
                  day={day}
                  now={day === today}
                  ctx={dayCtx}
                  link={!readOnly}
                  activities={own}
                />
              </li>
            );
          return sessions.map((s, i) => (
            <li key={s.id} {...dayProps(day)} {...sessionProps(s)}>
              <SessionDay
                session={s}
                weekday={i === 0 ? text.format.date(day, 'weekday') : undefined}
                now={day === today && s === main}
                ctx={dayCtx}
                href={href(s.id)}
                activities={i === 0 ? own : []}
              />
            </li>
          ));
        })}
      </ul>
      {children}
    </Panel>
  );
}

export function scrollToWeek(index: number, block: 'start' | 'nearest') {
  const head = document.getElementById(weekId(index));
  if (!head) throw new Error(`No head for week ${index}`);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  head.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block });
}
