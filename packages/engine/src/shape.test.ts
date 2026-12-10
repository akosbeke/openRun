import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import type { Plan, PlanRequest, RunSession, Session, Week } from './types.js';

const isRun = (s: Session): s is RunSession => s.kind === 'run';
const km = (w: Week): number => (w.plannedDistanceM ?? NaN) / 1000;
const longRunKm = (w: Week): number =>
  Math.max(
    0,
    ...w.sessions
      .filter(isRun)
      .filter((s) => getTemplate(s.templateId).role === 'long')
      .map((s) => (s.estimatedDistanceM ?? 0) / 1000),
  );
const plans = (key: string): Plan => generatePlan(RUNNERS[key] as PlanRequest);

describe('test runners', () => {
  it('has the eight named runners', () => {
    expect(Object.keys(RUNNERS)).toEqual([
      'benchmark',
      'runWalkFirstTimer',
      'beginner5k',
      'half205Hilly',
      'marathon315',
      'firstMarathonInjury',
      'baseOpenEnded',
      'recoveryAfterMarathon',
    ]);
  });

  for (const [name, request] of Object.entries(RUNNERS)) {
    it(`${name} generates a deterministic plan`, () => {
      const plan = generatePlan(request);
      expect(plan.weeks.length).toBeGreaterThan(0);
      expect(generatePlan(request)).toEqual(plan);
    });
  }

  it('marathon315 peaks at 70 km or more with a 30-35 km long run', () => {
    const plan = plans('marathon315');
    expect(Math.max(...plan.weeks.map(km))).toBeGreaterThanOrEqual(70);
    const peakLong = Math.max(...plan.weeks.map(longRunKm));
    expect(peakLong).toBeGreaterThanOrEqual(30);
    expect(peakLong).toBeLessThanOrEqual(35);
  });

  // Known engine gap: with one quality slot a week, a hill template is picked once per rotation
  // cycle (library.ts pickFrom skips used templates), so this runner gets 1 hill session, not 2.
  it.fails('half205Hilly has at least 2 hill sessions in build or peak', () => {
    const hills = plans('half205Hilly')
      .weeks.filter((w) => w.phase === 'build' || w.phase === 'peak')
      .flatMap((w) => w.sessions.filter(isRun))
      .filter((s) => s.templateId === 'hill-repeats' || s.templateId === 'hill-sprints');
    expect(hills.length).toBeGreaterThanOrEqual(2);
  });

  it('firstMarathonInjury grows at most 7% between loaded weeks', () => {
    const weeks = plans('firstMarathonInjury').weeks.filter(
      (w) => !w.isCutback && w.phase !== 'taper' && w.phase !== 'leadIn',
    );
    for (let i = 1; i < weeks.length; i++) {
      const prev = weeks[i - 1] as Week;
      const cur = weeks[i] as Week;
      expect(km(cur) / km(prev)).toBeLessThanOrEqual(1.07 + 1e-9);
    }
  });
});
