import { InvalidRequestError, RUN_NAME_IDS } from '@plansays/engine';
import type { RunNameId } from '@plansays/engine';
import { runName } from './runNames.js';

const NAMES: Record<RunNameId, string> = {
  easy: 'Lockerer Lauf',
  'recovery-run': 'Regenerationslauf',
  'easy-strides': 'Lockerer Lauf mit Steigerungen',
  'fartlek-light': 'Leichtes Fahrtspiel',
  'hill-sprints': 'Kurze Bergsprints',
  'fartlek-structured': 'Strukturiertes Fahrtspiel',
  'hill-repeats': 'Bergintervalle',
  'reps-200': '200er-Wiederholungen',
  'reps-400': '400er-Wiederholungen',
  'intervals-800': '800er-Intervalle',
  'intervals-1000': 'Kilometer-Intervalle',
  'intervals-1000m': '1000er-Intervalle',
  'intervals-1200': '1200er-Intervalle',
  'intervals-3min': 'Drei-Minuten-Intervalle',
  pyramid: 'Pyramide',
  'cruise-1k': 'Schwellen-Kilometer',
  'cruise-1mi': 'Schwellen-Meilen',
  'cruise-2k': 'Schwellenläufe über 2 km',
  'cruise-1.5mi': 'Schwellenläufe über 1,5 Meilen',
  'tempo-continuous': 'Tempodauerlauf am Stück',
  'tempo-split': 'Tempodauerlauf in Blöcken',
  'threshold-speed': 'Schwellenlauf mit Intervallen',
  progression: 'Progressiver Lauf',
  'marathon-pace': 'Lauf im Marathontempo',
  'long-easy': 'Langer Lauf',
  'long-progressive': 'Progressiver langer Lauf',
  'long-fast-finish': 'Langer Lauf mit Endbeschleunigung',
  'long-mp-blocks': 'Langer Lauf mit Blöcken im Marathontempo',
  'time-trial-5k': 'Testlauf über 5 km',
  sharpener: 'Kurze Einheit in der Wettkampfwoche',
  'run-walk': 'Geh-Lauf-Training',
  'easy-walk': 'Lockerer Spaziergang',
};

describe('German session names', () => {
  it.each(RUN_NAME_IDS)('names %s', (id) => {
    expect(runName(id)).toBe(NAMES[id]);
  });

  it('names each session differently', () => {
    expect(new Set(RUN_NAME_IDS.map(runName)).size).toBe(RUN_NAME_IDS.length);
  });

  it.each(['tempo-9000', 'toString'])('refuses the unknown id %s', (id) => {
    expect(() => runName(id as RunNameId)).toThrow(InvalidRequestError);
  });
});
