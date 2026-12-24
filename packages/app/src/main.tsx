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
import './styles/wide.css';
import './styles/motion.css';
import { Capacitor } from '@capacitor/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LanguageProvider } from './components/LanguageProvider';
import { SplashEnd } from './components/SplashEnd';
import { localToday } from './lib/dates';
import { clearExports } from './lib/export/saveFile';
import { watchOtherTabs } from './lib/otherTabs';
import { readRegion } from './lib/region';
import { sweepTracks } from './lib/runStore';
import { watchStatusBar } from './lib/statusBar';
import { initStorage, readStorage, readWriteStorage, trackStore } from './lib/storage';
import { checkStoredFormat, secureStoredFormat } from './lib/storedFormat';
import type { StoredFormat } from './lib/storedFormat';
import { watchTextSize } from './lib/textSize';
import { applyTheme, loadTheme } from './lib/theme';
import { errorName } from './lib/wipe/launch';
import type { Wiped } from './lib/wipe/launch';
import { NewerData, OldData } from './screens/OldData';

function Root({ format, wiped }: { format: StoredFormat; wiped: Wiped | undefined }) {
  switch (format) {
    case 'old':
      return <OldData />;
    case 'newer':
      return <NewerData />;
    case 'ok':
    case 'unreadable':
      return (
        <ErrorBoundary>
          <App wiped={wiped} />
        </ErrorBoundary>
      );
  }
}

async function start() {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root element');
  // Read while the storage opens. One that comes later is left out until the next launch, so no
  // number changes on screen
  const region = readRegion();
  const { restored, wiped } = await initStorage();
  // iOS keeps its own copy of the theme
  if (restored) applyTheme(loadTheme(readStorage));
  if (__SERVED__) {
    const { loadTraining } = await import('./served/launch');
    // The sign-in page takes the place of this one
    if (!(await loadTraining())) return;
  }
  // Before anything is read, so no save is missed. The app and the web view keep no training here
  if (!Capacitor.isNativePlatform() && !__SERVED__) watchOtherTabs(() => window.location.reload());
  const format = checkStoredFormat(readWriteStorage);
  if (format === 'ok') await secureStoredFormat();
  if (__DEMO__ && format === 'ok') {
    try {
      const { prepareDemo } = await import('./demo/launch');
      await prepareDemo(localToday(new Date()), __BUILD_ID__);
    } catch (e) {
      // The app opens without the example
      console.error(`Could not load the demo: ${errorName(e)}`);
    }
  }
  // Data of another version stays as it is
  if (format === 'ok' || format === 'unreadable') {
    await clearExports();
    // Before the first render, so no save can write a track while the sweep runs. The web view starts
    // without tracks
    if (!__SERVED__) await sweepTracks(readStorage, trackStore());
  }
  watchStatusBar();
  watchTextSize();
  createRoot(root).render(
    <StrictMode>
      <LanguageProvider region={region()}>
        <Root format={format} wiped={wiped} />
      </LanguageProvider>
      {/* Outside the boundary, so an error page ends the loading screen too */}
      <SplashEnd />
    </StrictMode>,
  );
}

start().catch((e: unknown) => {
  console.error(`Could not start: ${errorName(e)}`);
  window.plansaysSplash?.fail();
});
