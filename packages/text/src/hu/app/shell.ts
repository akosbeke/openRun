import type { Text } from '../../text.js';

// What stands around every page
export const SHELL: Text['shell'] = {
  tabs: 'Főmenü',
  dismiss: 'Bezárás',

  // Fixed texts only, so that nothing here can fail as well
  error: {
    title: 'Hiba történt',
    body: 'Az openRun nem tudja megjeleníteni ezt az oldalt. Zárd be az appot, és nyisd meg újra. Ha ez nem segít, törölheted az ezen az eszközön mentett tervet.',
    reset: 'Mentett terv törlése',
    notReset: 'Nem sikerült törölni. Semmi nem változott. Zárd be az openRunt, és nyisd meg újra.',
  },

  errorOnServer: {
    body: 'Az openRun nem tudja megjeleníteni ezt az oldalt. Töltsd újra, hátha úgy sikerül.',
    reload: 'Újratöltés',
  },

  start: {
    slow: 'Ez a szokásosnál tovább tart.',
    failed: 'Nem sikerült elindítani az openRunt.',
    tryAgain: 'Újrapróbálás',
  },
};
