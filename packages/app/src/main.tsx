import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/setup.css';
import './styles/sheet.css';
import './styles/ui.css';
import './styles/today.css';
import './styles/workout.css';
import './styles/plan.css';
import './styles/activity.css';
import './styles/motion.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SplashEnd } from './components/SplashEnd';
import { clearExports } from './lib/export/saveFile';
import { sweepTracks } from './lib/runStore';
import { watchStatusBar } from './lib/statusBar';
import { initStorage, readStorage, trackStore } from './lib/storage';
import { watchTextSize } from './lib/textSize';
import { applyTheme, loadTheme } from './lib/theme';
import { errorName } from './lib/wipe/launch';

async function start() {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root element');
  const { restored, wiped } = await initStorage();
  // iOS keeps its own copy of the theme
  if (restored) applyTheme(loadTheme(readStorage));
  await clearExports();
  // Before the first render, so no save can write a track while the sweep runs
  await sweepTracks(readStorage, trackStore());
  watchStatusBar();
  watchTextSize();
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <App wiped={wiped} />
      </ErrorBoundary>
      {/* Outside the boundary, so an error page ends the loading screen too */}
      <SplashEnd />
    </StrictMode>,
  );
}

start().catch((e: unknown) => {
  console.error(`Could not start: ${errorName(e)}`);
  window.openrunSplash?.fail();
});
