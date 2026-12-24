import { useImperativeHandle, useState } from 'react';
import type { Ref } from 'react';
import { flushSync } from 'react-dom';
import { chainEnd } from '@plansays/engine';
import type { Week } from '@plansays/engine';
import { keepHere, keptHere } from '../lib/navigation';
import { useText } from '../lib/text';
import { WeekPanel, lastDay, scrollToWeek, useSessionDrag } from './WeekPanel';
import type { WeeksDrag, WeeksProps } from './WeekPanel';
import { Icon } from './ui/Icon';

const OPEN = 'earlierWeeks';

// show: opens the earlier weeks if the week is one of them, then scrolls to it
export type WeeksHandle = { show: (index: number) => void };

// Every week of the plan, with the ones that are over behind a button
export function PlanWeeks({
  readOnly = false,
  drag,
  ref,
  ...props
}: WeeksProps & { readOnly?: boolean; drag?: WeeksDrag; ref?: Ref<WeeksHandle> }) {
  const { plan, ctx, until } = props;
  const text = useText();
  const [open, setOpen] = useState(() => keptHere(OPEN));
  const setKept = (next: boolean) => {
    keepHere(OPEN, next);
    setOpen(next);
  };
  const { weeks, dragging } = useSessionDrag(props, drag);
  // Nothing is folded once the plan is over
  const folds = !readOnly && ctx.today <= (until ?? chainEnd(plan));
  const isOver = (week: Week) => folds && lastDay(week, until) < ctx.today;
  const earlier = plan.weeks.filter(isOver);
  useImperativeHandle(ref, () => ({
    show: (index) => {
      if (!open && earlier.some((w) => w.index === index)) flushSync(() => setKept(true));
      scrollToWeek(index, 'start');
    },
  }));
  return (
    <div ref={weeks} className="plan-weeks">
      {earlier.length > 0 && (
        <button
          type="button"
          className="button plan-earlier"
          aria-expanded={open}
          onClick={() => setKept(!open)}
        >
          {text.plan.week.earlier(earlier.length)}
          <Icon name="chevron" size={20} />
        </button>
      )}
      {(open ? plan.weeks : plan.weeks.filter((w) => !isOver(w))).map((week) => (
        <WeekPanel
          key={week.index}
          {...props}
          week={week}
          readOnly={readOnly}
          dragging={dragging}
        />
      ))}
    </div>
  );
}
