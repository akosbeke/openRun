import { storageHeld } from './storage';
import { FORMAT_KEY } from './storedFormat';
import { trainingKeys } from './sync/documentKeys';

// This page keeps the training it loaded, and would save it over what another tab saved since.
// Loading the page again takes the newer data. A restore or delete here ends in a restart anyway.
// Returns a function that stops watching
export function watchOtherTabs(reload: () => void): () => void {
  const onStorage = ({ key, storageArea }: StorageEvent) => {
    if (storageArea !== localStorage || storageHeld()) return;
    // No key: the storage was emptied
    if (key === null || key === FORMAT_KEY || trainingKeys([key]).includes(key)) reload();
  };
  // A page that Back brings from memory got no events while it was away
  const onPageShow = ({ persisted }: PageTransitionEvent) => {
    if (persisted) reload();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onPageShow);
  };
}
