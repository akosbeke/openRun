import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/setup.css';
import './styles/sheet.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { sweepTracks } from './lib/runStore';
import { initStorage, readStorage, trackStore } from './lib/storage';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
await initStorage();
// Before the first render, so no save can write a track while the sweep runs
await sweepTracks(readStorage, trackStore());
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
