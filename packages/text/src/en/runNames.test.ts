import { InvalidRequestError, RUN_NAME_IDS, runNameId } from '@openrun/engine';
import type { RunNameId } from '@openrun/engine';
import { textFor } from '../text.js';
import { RUN_NAMES } from './runNames.js';

const text = textFor('en');

describe('session names', () => {
  it('names every session', () => {
    for (const name of Object.values(RUN_NAMES)) expect(name).not.toBe('');
  });

  it('knows the same sessions as the engine', () => {
    expect([...RUN_NAME_IDS].sort()).toEqual(Object.keys(RUN_NAMES).sort());
  });

  it.each(['tempo-9000', 'toString'])('refuses the unknown id %s', (id) => {
    expect(() => text.runName(id as RunNameId)).toThrow(InvalidRequestError);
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
