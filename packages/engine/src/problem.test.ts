import {
  InvalidRequestError,
  PlanInvariantError,
  PlanTooLongError,
  PlanTooShortError,
} from './errors.js';
import { problemOf, readProblem } from './problem.js';
import type { Problem } from './problem.js';

describe('problemOf', () => {
  it('gives the problem an error carries', () => {
    const problem: Problem = { code: 'date-past', params: { date: 'race' } };
    expect(problemOf(new InvalidRequestError('race.date', 'must be today or later', problem))).toBe(
      problem,
    );
  });

  it('gives the weeks and the start of a plan of the wrong length', () => {
    expect(problemOf(new PlanTooShortError(3, 8))).toEqual({
      code: 'plan-too-short',
      params: { minWeeks: 8, availableWeeks: 3 },
    });
    expect(problemOf(new PlanTooLongError('2027-01-04'))).toEqual({
      code: 'plan-too-long',
      params: { start: '2027-01-04' },
    });
  });

  it.each([
    ['a request error of the wrong shape', new InvalidRequestError('race', 'must be an object')],
    ['a broken rule', new PlanInvariantError('growth', 3, 'too steep')],
    ['any other error', new TypeError('x')],
  ])('is general for %s', (_, e) => {
    expect(problemOf(e)).toEqual({ code: 'general' });
  });
});

describe('readProblem', () => {
  it.each<Problem>([
    { code: 'general' },
    { code: 'move-race' },
    { code: 'date-past', params: { date: 'start' } },
    { code: 'plan-too-long', params: { start: '2027-01-04' } },
    { code: 'heat-range', params: { minC: 16, maxC: 50 } },
    { code: 'rep-speed-step', params: { step: 0.1, unit: 'mi' } },
  ])('takes $code as it was stored', (problem) => {
    expect(readProblem(JSON.parse(JSON.stringify(problem)))).toEqual(problem);
  });

  it('leaves out what it does not know of a problem it knows', () => {
    expect(readProblem({ code: 'move-race', params: { x: 1 }, more: 1 })).toEqual({
      code: 'move-race',
    });
    expect(readProblem({ code: 'date-past', params: { date: 'race', day: '2027-01-04' } })).toEqual(
      { code: 'date-past', params: { date: 'race' } },
    );
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a message of an older version', 'must be today or later'],
    ['a code it does not know', { code: 'too-windy' }],
    ['a name every object has', { code: 'constructor' }],
    ['a code that is not a text', { code: ['general'] }],
    ['missing values', { code: 'date-past' }],
    ['a missing value', { code: 'heat-range', params: { minC: 16 } }],
    ['a value it does not know', { code: 'date-past', params: { date: 'birthday' } }],
    ['a number as text', { code: 'trip-too-long', params: { days: '28' } }],
    ['a day that does not exist', { code: 'plan-too-long', params: { start: '2027-02-30' } }],
  ])('reads %s as general', (_, v) => {
    expect(readProblem(v)).toEqual({ code: 'general' });
  });
});
