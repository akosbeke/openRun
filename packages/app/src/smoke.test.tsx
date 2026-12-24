import { cleanup, render } from '@testing-library/react';
import type { IsoDate, Plan } from '@plansays/engine';
import { vi } from 'vitest';
import { addDays, planRange } from './lib/dates';
import { fixturePlans } from './test/plans';
import { PlanScreen } from './screens/PlanScreen';
import { Today } from './screens/Today';
import { Workout } from './screens/Workout';

const go = vi.fn();

function expectCleanOutput(ui: React.ReactElement) {
  render(ui);
  const text = document.body.textContent;
  cleanup();
  expect(text).not.toContain('undefined');
  expect(text).not.toContain('NaN');
}

const allDates = (plan: Plan): IsoDate[] => {
  const { start, end } = planRange(plan);
  const dates: IsoDate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
  return dates;
};

describe.each(Object.entries(fixturePlans))('fixture %s', (_id, plan) => {
  const { start } = planRange(plan);

  it('renders the Plan screen', () => {
    expectCleanOutput(
      <PlanScreen
        activities={[]}
        plan={plan}
        date={start}
        today={start}
        pendingIds={[]}
        history={[]}
        onNewPlan={() => undefined}
        onUndo={() => undefined}
        propose={() => undefined}
        chain={{}}
        archive={{ entries: [], dropped: 0, indexReadable: true }}
        onLineUp={() => undefined}
        onRemoveLined={() => undefined}
      />,
    );
  });

  it('renders Today on every date in the plan', () => {
    for (const date of allDates(plan)) {
      expectCleanOutput(
        <Today
          plan={plan}
          date={date}
          today={date}
          runs={[]}
          activities={[]}
          hr={{}}
          pendingIds={[]}
          pendingTreadmill={[]}
          indoor={[]}
          go={go}
          propose={vi.fn()}
          onDismiss={vi.fn()}
          onLog={vi.fn()}
          watch={{ kind: 'idle' }}
          onTurnOn={vi.fn()}
          importSettled
          counted={[]}
          takenRunIds={new Set()}
          onLink={vi.fn()}
        />,
      );
    }
  });

  it('renders every session in Workout', () => {
    for (const week of plan.weeks) {
      for (const session of week.sessions) {
        expectCleanOutput(
          <Workout
            plan={plan}
            date={session.date}
            id={session.id}
            today={session.date}
            propose={vi.fn()}
            onStartTime={vi.fn()}
            go={go}
            indoor={[]}
            pendingTreadmill={[]}
            runs={[]}
            counted={[]}
            takenRunIds={new Set()}
            onLink={vi.fn()}
            activities={[]}
            setTreadmill={vi.fn()}
            onLog={vi.fn()}
            watch={{ kind: 'idle' }}
            onTurnOn={vi.fn()}
          />,
        );
      }
    }
  });
});
