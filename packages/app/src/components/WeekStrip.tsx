import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent, Ref, TouchEvent } from 'react';
import type { IsoDate, Session } from '@plansays/engine';
import { addDays, sessionsOn } from '../lib/dates';
import {
  barHeight,
  barLook,
  dayLabel,
  isOutside,
  sessionSeconds,
  sessionState,
} from '../lib/dayState';
import type { DayContext } from '../lib/dayState';
import { focusOn } from '../lib/pageFocus';
import { dayEffort } from '../lib/session';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { IconButton } from './ui/Button';
import { Icon } from './ui/Icon';

// iOS 18 has no scrollend event, so a pause in the scroll events marks the end of a swipe
const SETTLE_MS = 100;

const ARROW_DAYS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 };

function mondayOf(date: IsoDate): IsoDate {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

type BarStyle = CSSProperties & { '--bar-colour': string };

function Bar({ session, longest, ctx }: { session: Session; longest: number; ctx: DayContext }) {
  const state = sessionState(session, ctx);
  const isStrength = session.kind === 'strength';
  // A planned activity has no effort colour, but a length like a run
  const style: BarStyle = isStrength
    ? { '--bar-colour': 'var(--ink)' }
    : {
        '--bar-colour':
          session.kind === 'activity'
            ? 'var(--ink-2)'
            : `var(--effort-${dayEffort(session, ctx.plan.profile)})`,
        height: barHeight(sessionSeconds(session), longest),
      };
  return (
    <span
      className={`week-bar week-bar-${barLook(state)}${isStrength ? ' week-bar-strength' : ''}`}
      style={style}
    >
      {state === 'done' && <Icon name="check" size={16} />}
    </span>
  );
}

function WeekPage({
  monday,
  date,
  shown,
  ctx,
  onPick,
  onKeyDown,
}: {
  monday: IsoDate;
  date: IsoDate;
  shown: boolean;
  ctx: DayContext;
  onPick: (date: IsoDate) => void;
  onKeyDown: (e: KeyboardEvent, day: IsoDate) => void;
}) {
  const unit = useUnit();
  const text = useText();
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return { day, sessions: sessionsOn(ctx.plan, day) };
  });
  // Strength bars have one height, so they don't count for the scale
  const longest = Math.max(
    0,
    ...week.flatMap((d) => d.sessions.filter((s) => s.kind !== 'strength').map(sessionSeconds)),
  );
  return (
    <div
      className="week-page"
      inert={!shown}
      {...(shown && { role: 'group', 'aria-label': text.plan.today.week })}
    >
      {week.map(({ day, sessions }) => (
        <button
          key={day}
          type="button"
          className="week-day"
          aria-label={dayLabel(day, sessions, ctx, unit, text)}
          aria-pressed={day === date}
          aria-current={day === ctx.today ? 'date' : undefined}
          onClick={() => onPick(day)}
          onKeyDown={(e) => onKeyDown(e, day)}
        >
          {sessions.length === 0 && !isOutside(day, ctx) && <span className="week-rest" />}
          {sessions.map((s) => (
            <Bar key={s.id} session={s} longest={longest} ctx={ctx} />
          ))}
          <span className="week-number">{text.format.date(day, 'day')}</span>
        </button>
      ))}
    </div>
  );
}

export type WeekHandle = { pickAndFocus: (date: IsoDate) => void };

export function WeekStrip({
  ref,
  ctx,
  date,
  onPick,
}: {
  ref?: Ref<WeekHandle>;
  ctx: DayContext;
  date: IsoDate;
  onPick: (date: IsoDate) => void;
}) {
  const { today: words } = useText().plan;
  const monday = mondayOf(date);
  const scroller = useRef<HTMLDivElement>(null);
  const settling = useRef<number>(undefined);
  const touching = useRef(false);
  const focusShownDay = useRef(false);

  // Before paint, so the new middle page takes the place of the one swiped to without a jump
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.clientWidth;
  }, [monday]);

  // The scroll position stays as the width changes, which would look like a swipe to another week
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(settling.current);
      el.scrollLeft = el.clientWidth;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const focusShown = () => {
    const shown = scroller.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (shown) focusOn(shown);
  };
  useLayoutEffect(() => {
    if (!focusShownDay.current) return;
    focusShownDay.current = false;
    focusShown();
  }, [date]);

  useEffect(() => () => window.clearTimeout(settling.current), []);

  const settle = () => {
    const el = scroller.current;
    if (!el || touching.current) return;
    const moved = el.scrollLeft - el.clientWidth;
    const onNeighbour = Math.abs(Math.abs(moved) - el.clientWidth) <= 2;
    if (moved !== 0 && onNeighbour) onPick(addDays(date, 7 * Math.sign(moved)));
  };
  // The date can change during the pause, so the timer takes the settle of the last render
  const latestSettle = useRef(settle);
  useLayoutEffect(() => {
    latestSettle.current = settle;
  });
  const settleSoon = () => {
    window.clearTimeout(settling.current);
    settling.current = window.setTimeout(() => latestSettle.current(), SETTLE_MS);
  };
  const onTouch = (e: TouchEvent) => {
    // A quick second swipe starts before the pause is over; without this it would run into the end
    if (e.type === 'touchstart') settle();
    touching.current = e.touches.length > 0;
    if (!touching.current) settleSoon();
  };
  const pickAndFocus = (target: IsoDate) => {
    if (target === date) {
      focusShown();
      return;
    }
    focusShownDay.current = true;
    onPick(target);
  };
  useImperativeHandle(ref, () => ({ pickAndFocus }));
  const onKeyDown = (e: KeyboardEvent, day: IsoDate) => {
    const step = ARROW_DAYS[e.key];
    if (step === undefined || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    pickAndFocus(addDays(day, step));
  };

  return (
    <div className="week">
      <IconButton
        icon="back"
        label={words.previousWeek}
        onClick={() => onPick(addDays(date, -7))}
      />
      <div
        ref={scroller}
        className="week-pages"
        onScroll={settleSoon}
        onTouchStart={onTouch}
        onTouchEnd={onTouch}
        onTouchCancel={onTouch}
      >
        {[-7, 0, 7].map((offset) => {
          const start = addDays(monday, offset);
          return (
            <WeekPage
              key={start}
              monday={start}
              date={date}
              shown={offset === 0}
              ctx={ctx}
              onPick={onPick}
              onKeyDown={onKeyDown}
            />
          );
        })}
      </div>
      <IconButton icon="chevron" label={words.nextWeek} onClick={() => onPick(addDays(date, 7))} />
    </div>
  );
}
