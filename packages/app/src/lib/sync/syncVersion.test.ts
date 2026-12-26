import { OPERATION_KINDS, SYNC_VERSION } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import { EXPORT_VERSION } from '../export/json';
import { STORED_FORMAT } from '../storedFormat';

// What each sync version exchanges. A failure means that changed: raise SYNC_VERSION, add an entry,
// and raise MIN_SERVER_VERSION or MIN_CLIENT_VERSION when an older side can't take it.
// Never change the entry of a version that is on main.
const EXCHANGED: Record<string, unknown> = {
  '0.5.0': {
    exportVersion: 7,
    storedFormat: 7,
    operations: [
      'addActivity',
      'addTuneUp',
      'advance',
      'atAltitude',
      'changeDays',
      'changeStyle',
      'changeUnit',
      'clearHotDay',
      'deleteActivities',
      'deleteRuns',
      'dismissGoal',
      'dismissSuggestion',
      'easeBackIn',
      'easeForActivity',
      'easeOff',
      'goAway',
      'hotDay',
      'importRuns',
      'lineUp',
      'linkRun',
      'logSession',
      'moveSession',
      'recalibrate',
      'recordActivities',
      'recordRuns',
      'removeActivity',
      'removeLined',
      'setGoalTime',
      'setHr',
      'setRaceResult',
      'setStartTime',
      'setUnit',
      'shortenForActivity',
      'shortenSession',
      'startPlan',
      'undo',
      'unlinkRun',
    ],
  },
  // The same under new names: the headers, the app's client id and what /health answers
  '0.6.0': {
    exportVersion: 7,
    storedFormat: 7,
    operations: [
      'addActivity',
      'addTuneUp',
      'advance',
      'atAltitude',
      'changeDays',
      'changeStyle',
      'changeUnit',
      'clearHotDay',
      'deleteActivities',
      'deleteRuns',
      'dismissGoal',
      'dismissSuggestion',
      'easeBackIn',
      'easeForActivity',
      'easeOff',
      'goAway',
      'hotDay',
      'importRuns',
      'lineUp',
      'linkRun',
      'logSession',
      'moveSession',
      'recalibrate',
      'recordActivities',
      'recordRuns',
      'removeActivity',
      'removeLined',
      'setGoalTime',
      'setHr',
      'setRaceResult',
      'setStartTime',
      'setUnit',
      'shortenForActivity',
      'shortenSession',
      'startPlan',
      'undo',
      'unlinkRun',
    ],
  },
};

describe('the sync version', () => {
  it('has an entry for what the app and the server exchange now', () => {
    expect(EXCHANGED[SYNC_VERSION]).toEqual({
      exportVersion: EXPORT_VERSION,
      storedFormat: STORED_FORMAT,
      operations: [...OPERATION_KINDS].sort(),
    });
  });
});
