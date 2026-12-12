import { logSession } from '@openrun/engine';
import type { RunSession } from '@openrun/engine';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { PlanTimeline } from './PlanTimeline';

const labels = (plan: (typeof fixturePlans)['benchmark']) => {
  const { container } = render(<PlanTimeline plan={plan} current={undefined} onWeek={vi.fn()} />);
  return [...container.querySelectorAll('.timeline-phase')].map((t) => ({
    text: t.firstChild?.textContent,
    title: t.querySelector('title')?.textContent,
  }));
};

describe('PlanTimeline', () => {
  it('names every phase of the benchmark in full', () => {
    expect(labels(fixturePlans.benchmark).map((l) => l.text)).toEqual(['BUILD', 'PEAK', 'TAPER']);
  });

  it('shortens a phase name that does not fit to its initial, with the full name as a title', () => {
    const taper = labels(fixturePlans.beginner5k).at(-1);
    expect(taper).toEqual({ text: 'T', title: 'Taper' });
  });

  it('marks logged sessions', () => {
    const plan = fixturePlans.benchmark;
    const run = plan.weeks[0]?.sessions.find((s): s is RunSession => s.kind === 'run');
    if (!run) throw new Error('expected a run');
    const entry = { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors' } as const;
    const logged = logSession(plan, entry, run.date);
    const { container } = render(
      <PlanTimeline plan={logged} current={undefined} onWeek={vi.fn()} />,
    );
    expect(container.querySelectorAll('.timeline-done')).toHaveLength(1);
    const none = render(<PlanTimeline plan={plan} current={undefined} onWeek={vi.fn()} />);
    expect(none.container.querySelectorAll('.timeline-done')).toHaveLength(0);
  });
});
