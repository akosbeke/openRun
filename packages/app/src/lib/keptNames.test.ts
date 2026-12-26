import { expect, it } from 'vitest';
import { DEMO_KEY } from '../demo/state';
import { EXPORT_FORMAT, OLD_EXPORT_FORMAT } from './export/json';
import { DATA_FOLDER } from './fileStorage';
import { oldValueChanges } from './oldNames';
import { FORMAT_KEY } from './storedFormat';
import { TRACKS_FOLDER } from './trackStore';
import { DELETED_FLAG } from './wipe/device';
import { STORED_KEY } from './wipe/run';

// Renaming these would lose what runners have stored and exported
it('keeps the names of what is stored', () => {
  expect({ DATA_FOLDER, TRACKS_FOLDER, EXPORT_FORMAT, DELETED_FLAG, DEMO_KEY }).toEqual({
    DATA_FOLDER: 'plansays',
    TRACKS_FOLDER: 'plansays-tracks',
    EXPORT_FORMAT: 'plansays-export',
    DELETED_FLAG: 'plansays-deleted',
    DEMO_KEY: 'plansays-demo',
  });
  expect(STORED_KEY.source).toBe('^(plansays|openrun)\\.');
  expect(OLD_EXPORT_FORMAT).toBe('openrun-export');
});

it('knows by the stored format that the old names were moved', () => {
  const stored = { [FORMAT_KEY]: '7', 'openrun.unit': 'km' };
  expect(oldValueChanges(Object.keys(stored), () => '7')).toBeUndefined();
});
