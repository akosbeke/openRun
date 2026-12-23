import { InvalidRequestError, RUN_NAME_IDS, runNameId } from '@plansays/engine';
import type { RunNameId } from '@plansays/engine';
import { textFor } from '../text.js';
import { RUN_NAMES, runNameInSentence } from './runNames.js';

const text = textFor('en');

// Written out again on purpose: swapped names would pass every other test
const NAMES: Record<RunNameId, string> = {
  easy: 'Easy run',
  'recovery-run': 'Recovery run',
  'easy-strides': 'Easy run with strides',
  'fartlek-light': 'Light fartlek',
  'hill-sprints': 'Short hill sprints',
  'fartlek-structured': 'Structured fartlek',
  'hill-repeats': 'Hill repeats',
  'reps-200': '200 m reps',
  'reps-400': '400 m reps',
  'intervals-800': '800 m intervals',
  'intervals-1000': 'Kilometre intervals',
  'intervals-1000m': '1000 m intervals',
  'intervals-1200': '1200 m intervals',
  'intervals-3min': 'Three-minute intervals',
  pyramid: 'Pyramid',
  'cruise-1k': 'Cruise kilometres',
  'cruise-1mi': 'Cruise miles',
  'cruise-2k': 'Cruise 2 km',
  'cruise-1.5mi': 'Cruise 1.5 miles',
  'tempo-continuous': 'Continuous tempo',
  'tempo-split': 'Split tempo',
  'threshold-speed': 'Threshold, then speed',
  progression: 'Progression run',
  'marathon-pace': 'Marathon-pace run',
  'long-easy': 'Long run',
  'long-progressive': 'Progressive long run',
  'long-fast-finish': 'Long run, fast finish',
  'long-mp-blocks': 'Long run with marathon-pace blocks',
  'time-trial-5k': '5K time trial',
  sharpener: 'Race-week sharpener',
  'run-walk': 'Run/walk',
  'easy-walk': 'Easy walk',
};

describe('session names', () => {
  it.each(Object.entries(NAMES))('names %s "%s"', (id, name) => {
    expect(text.runName(id as RunNameId)).toBe(name);
  });

  it('knows the same sessions as the engine', () => {
    expect([...RUN_NAME_IDS].sort()).toEqual(Object.keys(RUN_NAMES).sort());
  });

  it.each(['tempo-9000', 'toString'])('refuses the unknown id %s', (id) => {
    expect(() => text.runName(id as RunNameId)).toThrow(InvalidRequestError);
  });

  it.each([
    ['threshold-speed', 'threshold and speed run'],
    ['long-fast-finish', 'long run with a fast finish'],
    ['reps-200', '200 m reps'],
    ['easy', 'easy run'],
  ] as const)('names %s inside a sentence', (id, name) => {
    expect(runNameInSentence(id)).toBe(name);
  });

  it('has no comma in a name inside a sentence', () => {
    for (const id of RUN_NAME_IDS) expect(runNameInSentence(id)).not.toContain(',');
  });

  it.each(['tempo-9000', 'toString'])('refuses the unknown id %s inside a sentence', (id) => {
    expect(() => runNameInSentence(id as RunNameId)).toThrow(InvalidRequestError);
  });

  it('uses no borrowed session names', () => {
    for (const name of Object.values(RUN_NAMES)) {
      expect(name).not.toMatch(/drop set|broken miles|rolling 300|madness|2-1-1|block long/i);
    }
  });

  it('names a session as the plan unit does', () => {
    expect(text.runName(runNameId('cruise-1k', 'mi'))).toBe('Cruise miles');
    expect(text.runName(runNameId('intervals-1000', 'km'))).toBe('Kilometre intervals');
    expect(text.runName(runNameId('intervals-1000', 'mi'))).toBe('1000 m intervals');
  });
});
