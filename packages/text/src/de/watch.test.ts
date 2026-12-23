import type { StepCode, StepLabel } from '@plansays/engine';
import { germanFormat } from './format.js';
import { watchStep } from './watch.js';

const name = watchStep(germanFormat());
const STEPS: readonly StepCode[] = ['warmup', 'run', 'walk', 'recover', 'cooldown'];

describe('German Watch step names', () => {
  it('names every step', () => {
    expect(STEPS.map((step) => name({ step }))).toEqual([
      'Einlaufen',
      'Laufen',
      'Gehen',
      'Trabpause',
      'Auslaufen',
    ]);
  });

  it('adds a treadmill speed in the unit of the runner, to one decimal', () => {
    expect(STEPS.map((step) => name({ step, kph: 11.4, unit: 'km' }))).toEqual([
      'Einlaufen 11,4 km/h',
      'Laufen 11,4 km/h',
      'Gehen 11,4 km/h',
      'Trabpause 11,4 km/h',
      'Auslaufen 11,4 km/h',
    ]);
    expect(name({ step: 'run', kph: 11.748, unit: 'mi' })).toBe('Laufen 7,3 mph');
    expect(name({ step: 'run', kph: 12, unit: 'km' })).toBe('Laufen 12,0 km/h');
  });

  it('words a highest speed as "max."', () => {
    expect(STEPS.map((step) => name({ step, maxKph: 12, unit: 'km' }))).toEqual([
      'Einl. max. 12,0 km/h',
      'Lauf max. 12,0 km/h',
      'Gehen max. 12,0 km/h',
      'Trab max. 12,0 km/h',
      'Ausl. max. 12,0 km/h',
    ]);
    expect(name({ step: 'warmup', maxKph: 3600 / 370, unit: 'mi' })).toBe('Einl. max. 6,0 mph');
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
