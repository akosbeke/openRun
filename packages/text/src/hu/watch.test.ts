import type { StepCode, StepLabel } from '@plansays/engine';
import { hungarianFormat } from './format.js';
import { watchStep } from './watch.js';

const name = watchStep(hungarianFormat());
const STEPS: readonly StepCode[] = ['warmup', 'run', 'walk', 'recover', 'cooldown'];

describe('Hungarian Watch step names', () => {
  it('names every step', () => {
    expect(STEPS.map((step) => name({ step }))).toEqual([
      'Bemelegítés',
      'Futás',
      'Séta',
      'Pihenő',
      'Levezetés',
    ]);
  });

  it('adds a treadmill speed in the unit of the runner, to one decimal', () => {
    expect(STEPS.map((step) => name({ step, kph: 11.4, unit: 'km' }))).toEqual([
      'Bemel. 11,4 km/h',
      'Futás 11,4 km/h',
      'Séta 11,4 km/h',
      'Pih. 11,4 km/h',
      'Levez. 11,4 km/h',
    ]);
    expect(name({ step: 'run', kph: 11.748, unit: 'mi' })).toBe('Futás 7,3 mph');
    expect(name({ step: 'run', kph: 12, unit: 'km' })).toBe('Futás 12,0 km/h');
  });

  it('words a highest speed as "max"', () => {
    expect(STEPS.map((step) => name({ step, maxKph: 12, unit: 'km' }))).toEqual([
      'Bemel. max 12,0 km/h',
      'Futás max 12,0 km/h',
      'Séta max 12,0 km/h',
      'Pih. max 12,0 km/h',
      'Levez. max 12,0 km/h',
    ]);
    expect(name({ step: 'warmup', maxKph: 3600 / 370, unit: 'mi' })).toBe('Bemel. max 6,0 mph');
  });

  // The Watch shows a step's name on one line
  it('fits every step in 20 characters', () => {
    const labels = STEPS.flatMap((step): StepLabel[] => [
      { step },
      ...(['km', 'mi'] as const).flatMap((unit): StepLabel[] => [
        { step, kph: 24.9, unit },
        { step, maxKph: 24.9, unit },
      ]),
    ]);
    for (const label of labels) expect(name(label).length, name(label)).toBeLessThanOrEqual(20);
  });
});
