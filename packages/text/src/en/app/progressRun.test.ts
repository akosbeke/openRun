import { textFor } from '../../text.js';

const { run } = textFor('en').progress;
const german = textFor('en', 'DE').progress.run;

it('names a rep', () => {
  expect(run.reps.name(3)).toBe('Rep 3');
});

it('gives the target of a rep in the unit, faster first', () => {
  const band = { minKph: 12, maxKph: 15 };
  expect(run.reps.target(band, 'km')).toBe('4:00–5:00');
  expect(run.reps.target(band, 'mi')).toBe('6:26–8:03');
});

it('rates the effort out of ten', () => {
  expect(run.effort(7)).toEqual([
    { text: '7', num: true },
    { text: '/10', num: false },
  ]);
});

describe('a split', () => {
  it.each<[number | undefined, 'km' | 'mi', string]>([
    [undefined, 'km', ''],
    [0, 'km', '±0:00'],
    [12, 'km', '−0:12'],
    [-65, 'km', '+1:05'],
    [10, 'mi', '−0:16'],
  ])('%s s/km faster, in %s: %s', (deltaS, unit, said) => {
    expect(run.splits.change(deltaS, unit)).toBe(said);
  });

  it.each<[number, 'km' | 'mi', string]>([
    [1000, 'km', '3'],
    [998, 'km', '3'],
    [420, 'km', '0.42'],
    [1609.344, 'mi', '3'],
    [1000, 'mi', '0.62'],
  ])('of %s m in %s is named %s', (distanceM, unit, said) => {
    expect(run.splits.name({ index: 3, distanceM }, unit)).toBe(said);
  });

  it('has the decimal separator of the region', () => {
    expect(german.splits.name({ index: 3, distanceM: 420 }, 'km')).toBe('0,42');
  });
});

it('describes the heart rate chart', () => {
  expect(run.heartRate.chart('distance', 152, 171)).toBe(
    'Heart rate over distance, average 152 bpm, max 171 bpm',
  );
  expect(run.heartRate.chart('time', 140, 165)).toBe(
    'Heart rate over time, average 140 bpm, max 165 bpm',
  );
});

it('names a zone and its share', () => {
  expect(run.zones.short(3)).toBe('Z3');
  expect(run.zones.share(0)).toBe('0%');
  expect(run.zones.share(45)).toBe('45%');
});

describe('unlinking', () => {
  it('names the planned run', () => {
    expect(run.unlink.from('tempo-split')).toBe('Unlink from Split tempo');
  });

  it('says what happens to a log the runner made and to one the run made', () => {
    expect(run.unlink.body('easy', true)).toBe(
      'Easy run stays done, with the log you made. The run stays in Activity.',
    );
    expect(run.unlink.body('easy', false)).toBe(
      'Easy run will be open again. The run stays in Activity.',
    );
  });
});

it('says what deleting a run does, linked or not', () => {
  expect(run.delete.body(true)).toBe(
    'Its track and heart rate are removed. The session stays done.',
  );
  expect(run.delete.body(false)).toBe('Its track and heart rate are removed.');
});
