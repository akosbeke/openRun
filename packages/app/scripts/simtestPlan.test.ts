import { loadPlan } from '../src/lib/planStore';
import { planDocument } from './simtestPlan';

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
    getItem: (key) => (key === 'openrun.plan' ? json : null),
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
