import { useSyncExternalStore } from 'react';

// As in styles/wide.css
const WIDE = '(width >= 900px) and (height >= 500px)';

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

// A computer or a tablet on its side: the navigation is beside the page
export const useWide = (): boolean =>
  useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches);
