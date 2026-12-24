import { holdStorage, storageHeld } from './storage';
import { FORMAT_KEY } from './storedFormat';
import { trainingKeys } from './sync/documentKeys';
import { INDOOR_KEY } from './watch/indoor';

const KEYS = [FORMAT_KEY, INDOOR_KEY];

// This page keeps the training it loaded, and would save it over what another tab saved since.
// Loading the page again takes the newer data. A restore or delete here ends in a restart anyway.
// Returns a function that stops watching
export function watchOtherTabs(reload: () => void): () => void {
  const loadAgain = () => {
    if (storageHeld()) return;
    // The old page stays usable until the new one arrives, and saves nothing meanwhile
    holdStorage();
    reload();
  };
  const onStorage = ({ key, storageArea }: StorageEvent) => {
    if (storageArea !== localStorage) return;
    // No key: the storage was emptied
    if (key === null || KEYS.includes(key) || trainingKeys([key]).includes(key)) loadAgain();
  };
  // A page that Back brings from memory got no events while it was away
  const onPageShow = ({ persisted }: PageTransitionEvent) => {
    if (persisted) loadAgain();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onPageShow);
  };
}
