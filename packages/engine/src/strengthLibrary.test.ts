import { describe, expect, it } from 'vitest';
import type { StrengthEquipment, StrengthFocus } from './types.js';
import type { StrengthType } from './tables.js';
import { EXERCISES, RECIPES, exercisesFor, type Movement } from './strengthLibrary.js';

const LEVELS: readonly StrengthEquipment[] = ['gym', 'dumbbells', 'none'];
const FOCUSES: readonly StrengthFocus[] = ['overall', 'running'];
const TYPES: readonly StrengthType[] = ['lower', 'upper', 'full', 'core'];
const MOVEMENTS = [...new Set(EXERCISES.map((e) => e.movement))];

describe('exercise library', () => {
  it('gives every exercise a unique id and name', () => {
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
    expect(new Set(EXERCISES.map((e) => e.name)).size).toBe(EXERCISES.length);
  });

  it('offers every movement at every equipment level', () => {
    for (const movement of Object.values(RECIPES).flatMap((r) => Object.values(r).flat())) {
      expect(MOVEMENTS).toContain(movement);
    }
    for (const movement of MOVEMENTS) {
      for (const level of LEVELS) {
        const min =
          movement === 'arms' && level === 'none'
            ? 0
            : movement === 'verticalPull' && level === 'none'
              ? 1
              : 2;
        const n = exercisesFor(movement, level).length;
        if (min === 0) expect(n, `${movement} at ${level}`).toBe(0);
        else expect(n, `${movement} at ${level}`).toBeGreaterThanOrEqual(min);
      }
    }
  });

  it('lists a bodyweight exercise at every level and a dumbbell one at the gym', () => {
    const squat = EXERCISES.find((e) => e.id === 'bodyweight-squat');
    expect(squat?.equipment).toEqual(['gym', 'dumbbells', 'none']);
    const goblet = EXERCISES.find((e) => e.id === 'goblet-squat');
    expect(goblet?.equipment).toEqual(['gym', 'dumbbells']);
  });

  it('times carries and holds instead of counting reps', () => {
    const untimed = EXERCISES.filter((e) => /carry|hold/.test(e.id) && !e.timed);
    expect(untimed.map((e) => e.id)).toEqual([]);
  });

  it('returns exercises in library order', () => {
    const ids = exercisesFor('squat', 'gym').map((e) => e.id);
    expect(ids).toEqual(EXERCISES.filter((e) => e.movement === 'squat').map((e) => e.id));
  });
});

describe('recipes', () => {
  const heads: Record<string, readonly Movement[]> = {
    lower: ['squat', 'hinge', 'singleLeg', 'calf'],
    upper: ['push', 'pull', 'verticalPush', 'verticalPull'],
    full: ['squat', 'push', 'hinge', 'pull'],
    coreOverall: ['antiExtension', 'antiRotation', 'lateralCore', 'hipStability'],
    coreRunning: ['antiRotation', 'hipStability', 'lateralCore', 'foot'],
  };

  it('starts each recipe with the specified movements', () => {
    for (const focus of FOCUSES) {
      expect(RECIPES[focus].lower.slice(0, 4)).toEqual(heads.lower);
      expect(RECIPES[focus].upper.slice(0, 4)).toEqual(heads.upper);
      expect(RECIPES[focus].full.slice(0, 4)).toEqual(heads.full);
    }
    expect(RECIPES.overall.core.slice(0, 4)).toEqual(heads.coreOverall);
    expect(RECIPES.running.core.slice(0, 4)).toEqual(heads.coreRunning);
  });

  it('fills ten exercises for every recipe at every equipment level and intensity', () => {
    for (const focus of FOCUSES) {
      for (const type of TYPES) {
        for (const level of LEVELS) {
          const usable = RECIPES[focus][type].filter(
            (m) => m !== 'plyo' && exercisesFor(m, level).length > 0,
          );
          expect(usable.length, `${focus} ${type} at ${level}`).toBeGreaterThanOrEqual(10);
        }
      }
    }
  });

  it('never repeats a movement more often than it has exercises', () => {
    for (const focus of FOCUSES) {
      for (const type of TYPES) {
        for (const level of LEVELS) {
          for (const movement of new Set(RECIPES[focus][type])) {
            const available = exercisesFor(movement, level).length;
            if (available === 0) continue;
            const uses = RECIPES[focus][type].filter((m) => m === movement).length;
            expect(available, `${focus} ${type} ${movement} at ${level}`).toBeGreaterThanOrEqual(
              uses,
            );
          }
        }
      }
    }
  });
});
