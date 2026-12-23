import { expect, it } from 'vitest';
import { DEMO_KEY } from '../demo/state';
import { EXPORT_FORMAT } from './export/json';
import { DATA_FOLDER } from './fileStorage';
import { TRACKS_FOLDER } from './trackStore';
import { DELETED_FLAG } from './wipe/device';
import { OPENRUN_KEY } from './wipe/run';

// The app was called openRun. Renaming these would lose what runners have stored and exported
it('keeps the old name in what is stored', () => {
  expect({ DATA_FOLDER, TRACKS_FOLDER, EXPORT_FORMAT, DELETED_FLAG, DEMO_KEY }).toEqual({
    DATA_FOLDER: 'openrun',
    TRACKS_FOLDER: 'openrun-tracks',
    EXPORT_FORMAT: 'openrun-export',
    DELETED_FLAG: 'openrun-deleted',
    DEMO_KEY: 'openrun-demo',
  });
  expect(OPENRUN_KEY.source).toBe('^openrun\\.');
});
