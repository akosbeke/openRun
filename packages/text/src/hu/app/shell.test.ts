import { textFor } from '../../text.js';

const { shell } = textFor('hu');

it('names the tabs and the handle of a sheet', () => {
  expect([shell.tabs, shell.dismiss]).toEqual(['Főmenü', 'Bezárás']);
});

it('words the page shown in place of a broken one', () => {
  expect(shell.error).toEqual({
    title: 'Hiba történt',
    body: 'Az openRun nem tudja megjeleníteni ezt az oldalt. Zárd be az appot, és nyisd meg újra. Ha ez nem segít, törölheted az ezen az eszközön mentett tervet.',
    reset: 'Mentett terv törlése',
    notReset: 'Nem sikerült törölni. Semmi nem változott. Zárd be az openRunt, és nyisd meg újra.',
  });
});
