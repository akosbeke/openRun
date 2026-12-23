import { emptyDocument } from '@plansays/training';
import { keepInstead, writeStorage } from '../lib/storage';
import { FORMAT_KEY, STORED_FORMAT } from '../lib/storedFormat';
import { createClient } from '../lib/sync/client';
import type { Client } from '../lib/sync/client';
import { documentKeys } from '../lib/sync/documentKeys';
import { saveSyncState } from '../lib/sync/state';
import { memoryValues } from './memory';
import { openSignIn, reloadPage } from './pages';
import { serverTracks } from './tracks';

class TrainingNotLoadedError extends Error {
  override readonly name = 'TrainingNotLoadedError';
}

// An account without a document gets an empty one, unless a phone uploads its own meanwhile
async function readDocument(client: Client) {
  const found = await client.document();
  if (!('status' in found) || found.status !== 'empty') return found;
  const made = await client.upload(emptyDocument, new Map());
  return 'status' in made && made.status !== 'notEmpty' ? made : client.document();
}

function notLoaded(why: string): false {
  if (why !== 'unauthorized') {
    // main logs only the name of the error
    console.warn('The server gave no training', why);
    throw new TrainingNotLoadedError('The training could not be loaded');
  }
  openSignIn();
  return false;
}

// Puts the runner's training in memory, before anything reads the storage. False when the page goes
// to the sign-in page instead; rejects when the app has nothing to show
export async function loadTraining(): Promise<boolean> {
  // Back can bring the page back as it was left, with training the runner has signed out of
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) reloadPage();
  });
  const address = window.location.origin;
  const client = createClient({ address, session: true });
  const status = await client.status();
  if ('status' in status) return notLoaded(status.status);
  const got = await readDocument(client);
  if ('status' in got) return notLoaded(got.status);
  keepInstead(memoryValues(), serverTracks(client));
  for (const [key, value] of documentKeys(got.doc)) writeStorage.setItem(key, value);
  writeStorage.setItem(FORMAT_KEY, String(STORED_FORMAT));
  saveSyncState(writeStorage, {
    connection: { address, account: status.account, generation: got.generation },
    confirmed: { version: got.version, doc: got.doc },
    queue: [],
  });
  return true;
}
