import type { TrackPoint } from '@plansays/engine';
import type { TrainingDocument } from '@plansays/training';
import { localToday } from '../dates';
import { collectExport, withoutLanguage } from '../export/collect';
import type { Missing } from '../export/collect';
import { jsonChunks } from '../export/json';
import { saveFile } from '../export/saveFile';
import { documentKeys } from './documentKeys';

// The server's training, downloaded and not stored, as an export file. Resolves when the share
// sheet closes: true when the runner completed the share. onMissing: a track the server did not
// have, as the export reports one
export async function exportServerTraining(
  doc: TrainingDocument,
  tracks: ReadonlyMap<string, TrackPoint[]>,
  now = new Date(),
  onMissing: (missing: Missing) => void = () => undefined,
): Promise<boolean> {
  const keys = documentKeys(doc);
  const storage = { getItem: (key: string) => keys.get(key) ?? null, loaded: () => true };
  const today = localToday(now);
  // The server doesn't hold the language
  const snapshot = withoutLanguage(collectExport(storage, today));
  const reader = {
    read: (id: string) => {
      const track = tracks.get(id);
      return Promise.resolve(track && JSON.stringify(track));
    },
  };
  return saveFile(
    { name: `plan-says-run-server-${today}.json`, type: 'application/json' },
    jsonChunks({
      snapshot,
      tracks: reader,
      onMissing,
      now,
      appVersion: __APP_VERSION__,
    }),
  );
}
