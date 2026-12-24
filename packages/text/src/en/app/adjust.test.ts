import { metresPer } from '@plansays/engine';
import { textFor } from '../../text.js';

const { adjust, problem } = textFor('en');
const us = textFor('en', 'US').adjust;
const german = textFor('en', 'DE').adjust;

describe('the start of time away or at altitude', () => {
  it('says why it was turned down', () => {
    expect(adjust.startProblem.past).toBe('Pick a start date from today on.');
    expect(adjust.startProblem.beforePlan('2026-12-14')).toBe('Your plan starts on 14 Dec.');
    expect(us.startProblem.beforePlan('2026-12-14')).toBe('Your plan starts on Dec 14.');
    expect(adjust.startProblem.afterPlan).toBe('Your plan ends before that date.');
  });
});

describe('the Monday a change starts from', () => {
  it.each([
    [undefined, 'Mon 21 Dec'],
    ['today', 'Mon 21 Dec (today)'],
    ['nextWeek', 'Mon 21 Dec (next week)'],
  ] as const)('%s', (when, label) => {
    expect(adjust.startMonday('2026-12-21', when)).toBe(label);
  });
});

it('says how far a session can move', () => {
  expect(adjust.sessionOption.move).toEqual({
    title: 'Move to another day',
    sub: 'Up to a week earlier or later',
    noFreeDay: 'No free day to move to',
  });
});

describe('altitude', () => {
  it('asks for the height in the unit', () => {
    expect(adjust.altitude.elevation.m).toBe('Elevation in m');
    expect(adjust.altitude.elevation.ft).toBe('Elevation in ft');
  });

  it('says from where on a run has no paces', () => {
    expect(adjust.altitude.hint(2500, 'm')).toBe(
      'Above 2,500 m the run goes by effort and heart rate.',
    );
    expect(adjust.altitude.hint(8203, 'ft')).toBe(
      'Above 8,203 ft the run goes by effort and heart rate.',
    );
  });
});

describe('a hot day', () => {
  it('names the day', () => {
    expect(adjust.heat.title('2026-12-11', '2026-12-11')).toBe('Hot today');
    expect(adjust.heat.title('2026-12-15', '2026-12-11')).toBe('Hot on 15 Dec');
    expect(us.heat.title('2026-12-15', '2026-12-11')).toBe('Hot on Dec 15');
  });

  it('asks for the temperature in the unit', () => {
    expect(adjust.heat.temperature.C).toBe('Temperature in °C');
    expect(adjust.heat.temperature.F).toBe('Temperature in °F');
  });

  it('says from when paces ease and from when there are none', () => {
    expect(adjust.heat.hint(16, 30, 'C')).toBe(
      'Paces ease from 16 °C. From 30 °C the run goes by effort and heart rate.',
    );
    expect(adjust.heat.hint(60, 86, 'F')).toBe(
      'Paces ease from 60 °F. From 86 °F the run goes by effort and heart rate.',
    );
  });
});

describe('shortening a run', () => {
  it('gives the range by distance, the least rounded up', () => {
    const range = { leastM: 2929, mostM: 8000 };
    expect(adjust.shorten.between(range, 'km')).toBe('Between 3 km and 8 km');
    expect(adjust.shorten.enterBetween(range, 'km')).toBe('Enter between 3 km and 8 km.');
    const miles = { leastM: 3218, mostM: 5632.7 };
    expect(adjust.shorten.between(miles, 'mi')).toBe('Between 2 mi and 3.5 mi');
    expect(adjust.shorten.enterBetween(miles, 'mi')).toBe('Enter between 2 mi and 3.5 mi.');
    expect(german.shorten.between({ leastM: 3310, mostM: 5500 }, 'km')).toBe(
      'Between 3,4 km and 5,5 km',
    );
  });

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
    'names the same least distance in the hint and in the refusal: %i half miles',
    (halves) => {
      const leastM = (halves * metresPer('mi')) / 2;
      const hint = adjust.shorten.between({ leastM, mostM: 16_000 }, 'mi');
      const refusal = problem(
        { code: 'shorten-min-distance', params: { metres: Math.round(leastM) } },
        'mi',
      );
      expect(hint).toBe(`Between ${halves / 2} mi and 9.9 mi`);
      expect(refusal).toBe(`Enter at least ${halves / 2} mi.`);
    },
  );

  it('gives the range by time in minutes, with the unit once', () => {
    expect(adjust.shorten.between({ leastS: 900, mostS: 3300 }, 'km')).toBe(
      'Between 15 and 55 min',
    );
    expect(adjust.shorten.between({ leastS: 901, mostS: 5429 }, 'mi')).toBe(
      'Between 16 and 90 min',
    );
  });
});

it('numbers the reps of a log', () => {
  expect(adjust.log.rep(1)).toBe('Rep 1');
  expect(adjust.log.rep(12)).toBe('Rep 12');
});

it('has whole sentences for each unit', () => {
  expect(adjust.unit.title).toEqual({
    km: 'Plan in kilometres too?',
    mi: 'Plan in miles too?',
  });
  expect(adjust.unit.body).toEqual({
    km: 'Runs are re-planned to round kilometres, so weekly distances shift a little.',
    mi: 'Runs are re-planned to round miles, so weekly distances shift a little.',
  });
  expect(adjust.shorten.length).toEqual({ km: 'Length in km', mi: 'Length in miles' });
  expect(adjust.tuneUp.otherDistance).toEqual({
    km: 'Other distance in km',
    mi: 'Other distance in miles',
  });
});

it('asks for a start time', () => {
  expect(adjust.sessionOption.startTime).toEqual({ title: 'Start time', notSet: 'Not set' });
  expect(adjust.startTime).toEqual({ time: 'Time', remove: 'Remove the time' });
});
