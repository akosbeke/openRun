import type { IsoDate } from '@openrun/engine';
import { emptyDocument } from '@openrun/training';
import { DRAFT_KEY } from '../lib/setup/storage';
import {
  flushStorage,
  readStorage,
  readWriteStorage,
  storageHeld,
  trackStore,
  writeStorage,
} from '../lib/storage';
import { createTrainingStore, loadTrainingDocument } from '../lib/trainingStore';
import { UNIT_KEY, deviceUnit, loadUnit } from '../lib/unit';
import { loadIndoor } from '../lib/watch/indoor';
import { errorName } from '../lib/wipe/launch';
import { buildExample } from './example';
import { DEMO_KEY, exampleFingerprint, readMarker, saveMarker, clearedKeys } from './state';

// The message is logged, so it holds no stored data
class NotMadeError extends Error {
  override readonly name = 'NotMadeError';
}

// The setup draft is the visitor's, not a part of the example
const exampleKeys = () => clearedKeys().filter((key) => key !== DRAFT_KEY);

const storedFingerprint = (today: IsoDate) =>
  exampleFingerprint(loadTrainingDocument(readWriteStorage, today).doc);

// On a first visit, and for an untouched example of another day or build
function isDue(today: IsoDate, build: string): boolean {
  const marker = readMarker();
  const hasTraining = exampleKeys().length > 0;
  if (!marker) return !hasTraining;
  if (!hasTraining || (marker.day === today && marker.build === build)) return false;
  // The treadmill choice of a run is the visitor's, and stored outside the training
  return loadIndoor(readStorage).length === 0 && storedFingerprint(today) === marker.fingerprint;
}

function clearExample(): void {
  for (const key of exampleKeys()) writeStorage.removeItem(key);
}

async function saveExample(
  { doc, tracks }: ReturnType<typeof buildExample>,
  today: IsoDate,
  build: string,
): Promise<void> {
  const store = createTrainingStore(emptyDocument, {
    storage: readWriteStorage,
    tracks: trackStore,
    flush: flushStorage,
    fitnessWritable: true,
    fitnessStored: true,
    held: storageHeld,
  });
  const noteHidden = readMarker()?.noteHidden;
  const { saved, logUnsaved } = await store.replace(doc, tracks);
  if (!saved || logUnsaved) throw new NotMadeError('the example was not saved');
  // As loaded, so what storing changes is no change of the visitor
  const fingerprint = storedFingerprint(today);
  if (fingerprint === undefined) throw new NotMadeError('the saved example has no plan');
  if (!saveMarker({ day: today, build, fingerprint, ...(noteHidden && { noteHidden }) })) {
    throw new NotMadeError('the marker was not saved');
  }
}

async function makeExample(today: IsoDate, build: string): Promise<void> {
  const chosen = loadUnit(readStorage);
  const example = buildExample({ today, unit: chosen ?? (await deviceUnit()) });
  // Another tab can have saved something meanwhile
  if (!isDue(today, build)) return;
  try {
    clearExample();
    await saveExample(example, today, build);
  } catch (e) {
    clearExample();
    writeStorage.removeItem(DEMO_KEY);
    if (chosen === undefined) writeStorage.removeItem(UNIT_KEY);
    throw e;
  }
}

// Makes the example, or makes an untouched one again for today. Never rejects: without an example
// the app opens empty
export async function prepareDemo(today: IsoDate, build: string): Promise<void> {
  // Storage is denied or full, and what is refused now would be saved later
  if (storageHeld()) return;
  try {
    if (isDue(today, build)) await makeExample(today, build);
  } catch (e) {
    const reason = e instanceof NotMadeError ? e.message : errorName(e);
    console.error(`Could not make the demo example: ${reason}`);
  }
}
