import type { Plan } from '@plansays/engine';
import { addDays } from '../src/lib/dates';
import { loadPlan } from '../src/lib/planStore';
import { STORED_FORMAT as APP_FORMAT } from '../src/lib/storedFormat';
import { STORED_FORMAT, planDocument, planStart } from './simtestPlan';

// Every weekday, Monday to Sunday: the suite can run on any of them
const DAYS = [
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
  '2026-12-17',
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
];

it.each(DAYS)('the plan for the simulator tests loads as saved by the app, from %s', (today) => {
  const json = planDocument(today);
  const loaded = loadPlan({
    getItem: (key) => (key === 'plansays.plan' ? json : null),
    setItem: () => true,
    removeItem: () => true,
  });
  if (loaded.status !== 'ok') throw new Error(`Plan is ${loaded.status}`);
  const { plan } = loaded.current;
  expect(plan.request.startDate).toBe(today);
  // The clock test in ThemeTests opens this run
  const runDay = today === '2026-12-20' ? '2026-12-20' : '2026-12-19';
  expect(plan.weeks[0]?.sessions.map((s) => s.date)).toContain(runDay);
});

it('writes the format of the app beside the plan', () => {
  expect(STORED_FORMAT).toBe(String(APP_FORMAT));
});

// ServerConnectUITests goes back a week on Today and skips a missed run there
it.each(DAYS)(
  'a plan started a week before %s has a missed run in the week it started',
  (today) => {
    const start = planStart(today, 7);
    expect(start).toBe(addDays(today, -7));
    const json = planDocument(start);
    const { plan } = JSON.parse(json) as { plan: Plan };
    const weekday = new Date(`${start}T00:00:00Z`).getUTCDay();
    const sunday = addDays(start, (7 - weekday) % 7);
    const runs = plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s) => s.kind === 'run' && s.date >= start && s.date <= sunday);
    expect(runs.length).toBeGreaterThan(0);
    expect(sunday < today).toBe(true);
  },
);

describe('planStart', () => {
  it('starts today with no days back', () => {
    expect(planStart('2026-12-20', 0)).toBe('2026-12-20');
  });

  it.each([
    ['2026-12-03', 7, '2026-11-26'],
    ['2027-01-03', 7, '2026-12-27'],
    ['2028-03-02', 7, '2028-02-24'],
  ])('goes back across a month or year boundary: %s minus %i days', (today, days, start) => {
    expect(planStart(today, days)).toBe(start);
  });
});
