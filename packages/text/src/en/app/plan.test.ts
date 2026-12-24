import type { PlanRequest, Problem } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { textFor } from '../../text.js';

const { plan } = textFor('en');
const race = RUNNERS.benchmark as PlanRequest;
const runWalk = RUNNERS.runWalkFirstTimer as PlanRequest;

describe('counts', () => {
  it.each([
    [0, 'Run/walk plan, 0 weeks', 'Recovery, 0 weeks', '0 earlier weeks', '0 later changes'],
    [1, 'Run/walk plan, 1 week', 'Recovery, 1 week', '1 earlier week', '1 later change'],
    [2, 'Run/walk plan, 2 weeks', 'Recovery, 2 weeks', '2 earlier weeks', '2 later changes'],
  ])('%s', (n, header, recovery, earlier, later) => {
    expect(plan.header.weeks(runWalk, n, 'km')).toBe(header);
    expect(plan.next.recovery(n)).toBe(recovery);
    expect(plan.week.earlier(n)).toBe(earlier);
    expect(plan.changes.undoesLater(n)).toBe(`This also undoes ${later}.`);
  });
});

describe('the header of the plan', () => {
  it('has the date of the race, with its year when that is another', () => {
    expect(plan.header.race(race, '2027-01-24', '2027-01-02', 'km')).toBe('10 km race, 24 January');
    expect(plan.header.race(race, '2027-01-24', '2026-12-02', 'mi')).toBe(
      '10K race, 24 January 2027',
    );
    expect(textFor('en', 'US').plan.header.race(race, '2027-01-24', '2026-12-02', 'mi')).toBe(
      '10K race, January 24, 2027',
    );
  });

  it('says that a plan is open-ended', () => {
    expect(plan.header.openEnded(runWalk, 'km')).toBe('Run/walk plan, open-ended');
  });
});

describe('weeks', () => {
  it('names a week of the chart with what is planned', () => {
    expect(plan.overview.week(3, { metres: 32_000 }, 'km')).toBe('Week 3, 32 km');
    expect(plan.overview.week(3, { metres: 32_186.88 }, 'mi')).toBe('Week 3, 20 mi');
    expect(plan.overview.week(0, { seconds: 5400 }, 'km')).toBe('Week 0, 1 h 30 min');
  });

  it('names a phase with its weeks', () => {
    expect(plan.overview.phase('leadIn', 0, 0)).toBe('Lead-in, week 0');
    expect(plan.overview.phase('build', 4, 7)).toBe('Build, weeks 4 to 7');
  });

  it('has the first letter of each phase', () => {
    expect(plan.overview.phaseLetter).toEqual({
      leadIn: 'L',
      runWalk: 'R',
      base: 'B',
      build: 'B',
      peak: 'P',
      taper: 'T',
      recovery: 'R',
    });
  });

  it('says how much of a week is done', () => {
    expect(plan.week.title(4)).toBe('Week 4');
    expect(plan.week.days(4)).toBe('Week 4 days');
    expect(plan.week.distanceDone(24_300, 40_000, 'km')).toBe('24.3 of 40 km');
    expect(plan.week.timeDone(1800, 5400)).toBe('30 min of 1 h 30 min');
  });
});

it('gives the dates of the plan a day is outside of', () => {
  expect(plan.today.outsidePlan('2026-11-23', '2027-01-24')).toBe(
    'This day is outside this plan (Mon 23 Nov 2026 – Sun 24 Jan 2027).',
  );
});

describe('the plan that follows', () => {
  it('has its start', () => {
    expect(plan.next.starts(runWalk, '2027-02-01', 'km')).toBe('Run/walk plan, starts 1 Feb');
  });

  it.each<[Problem, string]>([
    [{ code: 'general' }, ''],
    [
      { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } },
      ' This race needs at least 4 weeks of training, and only 1 fits before it.',
    ],
    [
      { code: 'plan-too-long', params: { start: '2026-12-21' } },
      ' The race is too far away. The earliest start that makes sense is Mon 21 Dec 2026.',
    ],
    [{ code: 'race-before-start' }, ' The race date must be after the start date.'],
    [
      { code: 'no-layout', params: { runs: 4 } },
      " 4 runs a week don't fit on the days you can run. Pick other days or run less often.",
    ],
  ])('says why it could not be built or the plan extended: %o', (problem, reason) => {
    expect(plan.next.notBuilt(problem, 'km')).toBe(`Your next plan couldn't be built.${reason}`);
    expect(plan.next.notExtended(problem, 'km')).toBe(`Your plan couldn't be extended.${reason}`);
  });

  it('says why it could not be restored', () => {
    expect(plan.next.notRestored({ code: 'general' }, 'km')).toBe(
      "Your lined-up plan couldn't be restored.",
    );
    expect(
      plan.next.notRestored(
        { code: 'plan-too-short', params: { minWeeks: 4, availableWeeks: 1 } },
        'km',
      ),
    ).toBe(
      "Your lined-up plan couldn't be restored. This race needs at least 4 weeks of training, and only 1 fits before it.",
    );
  });
});

describe('the rows of the plan', () => {
  const { rows } = plan;

  it('names the next plan', () => {
    expect([1, 2].map(rows.nextRecovery)).toEqual([
      'Next: Recovery, 1 week',
      'Next: Recovery, 2 weeks',
    ]);
    expect(rows.nextEasyRunning).toBe('Next: easy running until you pick a goal');
    expect(rows.nextStarts(runWalk, '2027-02-01', 'km')).toBe('Next: Run/walk plan, starts 1 Feb');
  });

  it('gives the fitness of today and the day of the last change', () => {
    expect(rows.fitness(10_000, 3113, 'km')).toBe('Fitness today: 10 km in 51:53');
    expect(rows.fitness(10_000, 3113, 'mi')).toBe('Fitness today: 10K in 51:53');
    expect(rows.lastChange('2026-12-21')).toBe('Last one 21 Dec, with Undo');
  });
});

it('says how far the plan is', () => {
  expect(plan.week.ofPlan(6, 10)).toBe('Week 6 of 10');
});

it('sums up a past plan and its details', () => {
  expect(plan.past.distanceDone(19_000, 45_500, 'km')).toBe('19 km of 45.5 km');
  expect(plan.past.raceTime(2980)).toBe('Race 49:40');
  expect(plan.details.vdot(42, false)).toBe('Your paces come from a VDOT of 42.0.');
  expect(plan.details.vdot(41.96, true)).toBe('Your paces come from a VDOT of 42.0 (estimated).');
  expect(plan.details.hrZone(3)).toBe('Zone 3');
  expect(plan.climb(42.4, 'km')).toBe('42 m climb');
  expect(plan.climb(42.4, 'mi')).toBe('139 ft climb');
});
