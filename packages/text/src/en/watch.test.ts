import { textFor } from '../text.js';

const { watchStep } = textFor('en');

describe('watch step names', () => {
  it('names every step', () => {
    const steps = ['warmup', 'run', 'walk', 'recover', 'cooldown'] as const;
    expect(steps.map((step) => watchStep({ step }))).toEqual([
      'Warm-up',
      'Run',
      'Walk',
      'Recover',
      'Cool-down',
    ]);
  });

  it('adds a treadmill speed in the unit of the runner, to one decimal', () => {
    expect(watchStep({ step: 'run', kph: 11.4, unit: 'km' })).toBe('Run 11.4 km/h');
    expect(watchStep({ step: 'run', kph: 11.748, unit: 'mi' })).toBe('Run 7.3 mph');
    expect(watchStep({ step: 'run', kph: 12, unit: 'km' })).toBe('Run 12.0 km/h');
  });

  it('words a highest speed as "up to"', () => {
    expect(watchStep({ step: 'warmup', maxKph: 3600 / 370, unit: 'km' })).toBe(
      'Warm-up, up to 9.7 km/h',
    );
    expect(watchStep({ step: 'run', maxKph: 3600 / 370, unit: 'mi' })).toBe('Run, up to 6.0 mph');
  });

  it('writes the speed as the region does', () => {
    const german = textFor('en', 'DE').watchStep;
    expect(german({ step: 'run', kph: 11.4, unit: 'km' })).toBe('Run 11,4 km/h');
    expect(german({ step: 'warmup', maxKph: 9.7, unit: 'km' })).toBe('Warm-up, up to 9,7 km/h');
  });
});
