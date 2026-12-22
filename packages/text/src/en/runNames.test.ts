import { runNameId } from '@openrun/engine';
import { textFor } from '../text.js';
import { RUN_NAMES } from './runNames.js';

const text = textFor('en');

describe('session names', () => {
  it('names every session', () => {
    for (const name of Object.values(RUN_NAMES)) expect(name).not.toBe('');
  });

  it('names a session as the plan unit does', () => {
    expect(text.runName(runNameId('cruise-1k', 'mi'))).toBe('Cruise miles');
    expect(text.runName(runNameId('intervals-1000', 'km'))).toBe('Kilometre intervals');
    expect(text.runName(runNameId('intervals-1000', 'mi'))).toBe('1000 m intervals');
  });
});
