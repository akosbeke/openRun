import { useEffect } from 'react';
import type { Week } from '@plansays/engine';
import { useText } from '../lib/text';
import { WeekPanel, useSessionDrag } from './WeekPanel';
import type { WeeksDrag, WeeksProps } from './WeekPanel';
import { Button } from './ui/Button';
import { Icon } from './ui/Icon';

// One week of the plan, with the way to the others. allWeeks: the address of their page
export function PlanWeek({
  week,
  drag,
  onWeek,
  allWeeks,
  ...props
}: WeeksProps & {
  week: Week;
  drag: WeeksDrag;
  onWeek: (index: number) => void;
  allWeeks: string;
}) {
  const { shared } = useText();
  const { weeks, dragging, forgetDrop } = useSessionDrag(props, drag);
  // Why a move was refused goes with the week it was in
  useEffect(forgetDrop, [forgetDrop, week.startDate]);
  const at = props.plan.weeks.indexOf(week);
  const to = (other: Week | undefined) => other && (() => onWeek(other.index));
  return (
    <div ref={weeks} className="plan-weeks">
      <WeekPanel
        {...props}
        week={week}
        dragging={dragging}
        steps={{
          onPrevious: to(props.plan.weeks[at - 1]),
          onNext: to(props.plan.weeks[at + 1]),
        }}
      >
        <Button kind="quiet" href={allWeeks}>
          <Icon name="plan" size={20} />
          {shared.place.weeks}
        </Button>
      </WeekPanel>
    </div>
  );
}
