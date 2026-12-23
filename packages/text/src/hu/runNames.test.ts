import { InvalidRequestError, RUN_NAME_IDS } from '@plansays/engine';
import type { RunNameId } from '@plansays/engine';
import { RUN_NAMES, runName } from './runNames.js';

// Written out again on purpose: swapped names would pass every other test
const NAMES: Record<RunNameId, string> = {
  easy: 'Könnyű futás',
  'recovery-run': 'Regeneráló futás',
  'easy-strides': 'Könnyű futás stride-okkal',
  'fartlek-light': 'Könnyű fartlek',
  'hill-sprints': 'Rövid emelkedős sprintek',
  'fartlek-structured': 'Strukturált fartlek',
  'hill-repeats': 'Emelkedős ismétlések',
  'reps-200': '200 m-es ismétlések',
  'reps-400': '400 m-es ismétlések',
  'intervals-800': '800 m-es intervallok',
  'intervals-1000': 'Ezres intervallok',
  'intervals-1000m': '1000 m-es intervallok',
  'intervals-1200': '1200 m-es intervallok',
  'intervals-3min': 'Háromperces intervallok',
  pyramid: 'Piramis',
  'cruise-1k': 'Küszöbtempós ezresek',
  'cruise-1mi': 'Küszöbtempós mérföldek',
  'cruise-2k': 'Küszöbtempós kétezresek',
  'cruise-1.5mi': 'Küszöbtempós 1,5 mérföldesek',
  'tempo-continuous': 'Folyamatos tempófutás',
  'tempo-split': 'Megszakított tempófutás',
  'threshold-speed': 'Küszöb- és gyorsasági futás',
  progression: 'Fokozódó futás',
  'marathon-pace': 'Maratoni tempós futás',
  'long-easy': 'Hosszú futás',
  'long-progressive': 'Fokozódó hosszú futás',
  'long-fast-finish': 'Hosszú futás gyors befejezéssel',
  'long-mp-blocks': 'Hosszú futás maratoni tempós blokkokkal',
  'time-trial-5k': '5 km-es felmérő futás',
  sharpener: 'Versenyheti ráhangoló',
  'run-walk': 'Futás-séta',
  'easy-walk': 'Könnyű séta',
};

describe('Hungarian session names', () => {
  it.each(Object.entries(NAMES))('names %s "%s"', (id, name) => {
    expect(runName(id as RunNameId)).toBe(name);
  });

  it('knows the same sessions as the engine, each by its own name', () => {
    expect(Object.keys(RUN_NAMES).sort()).toEqual([...RUN_NAME_IDS].sort());
    expect(new Set(Object.values(RUN_NAMES)).size).toBe(RUN_NAME_IDS.length);
  });

  it.each(['tempo-9000', 'toString'])('refuses the unknown id %s', (id) => {
    expect(() => runName(id as RunNameId)).toThrow(InvalidRequestError);
  });
});
