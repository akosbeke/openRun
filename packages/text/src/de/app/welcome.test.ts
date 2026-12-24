import { textFor } from '../../text.js';

const { welcome } = textFor('de');

it('explains how Plan Says Run works', () => {
  expect(welcome.how).toMatchObject({
    eyebrow: 'Willkommen',
    title: 'So funktioniert Plan Says Run',
    part: {
      plan: {
        title: 'Dein Plan',
        text: 'Wähle ein Ziel, und Plan Says Run stellt die Wochen zusammen. Noch kein Plan? Deine Läufe siehst du trotzdem.',
      },
      watch: {
        title: 'Auf deiner Apple Watch',
        text: 'Jeder Lauf wartet mit seinen Paces in der App „Training“. Du drückst nur noch auf Start.',
      },
      health: {
        title: 'Zurück aus Apple Health',
        text: 'Beendete Läufe kommen aus Health zurück, und dein Plan richtet sich danach, wie sie waren.',
      },
    },
    healthWithoutWatch:
      'Läufe, die du mit anderen Apps aufzeichnest, kommen über Health dazu. Du kannst sie dann mit deinem Plan verknüpfen.',
    privacy:
      'Deine Läufe bleiben auf diesem Telefon oder auf deinem eigenen Server. Woanders landen sie nur, wenn du das einschaltest.',
  });
});

it('explains the parts with and without a Watch', () => {
  const { how } = welcome;
  expect([how.why(true), how.why(false)]).toEqual([
    'Drei Teile, und was jeder davon von deinem iPhone braucht.',
    'Zwei Teile, und was jeder davon von deinem iPhone braucht.',
  ]);
  expect([how.asksNext(true), how.asksNext(false)]).toEqual([
    'Als Nächstes fragt iOS nach dem Zugriff: zuerst für die Watch, dann für Health.',
    'Als Nächstes fragt iOS nach dem Zugriff auf Health.',
  ]);
});

it('says what is missing without access, the first words in bold', () => {
  const { without } = welcome;
  expect(without.title).toBe('Ohne Zugriff fortfahren?');
  expect(without.allow).toBe('Zugriff erlauben');
  expect(without.watch).toEqual([
    { mark: 'strong', text: 'Ohne Zugriff auf die Watch' },
    ' kommen deine Einheiten nicht auf deine Apple Watch.',
  ]);
  expect(without.health).toEqual([
    { mark: 'strong', text: 'Ohne Zugriff auf Health' },
    ' sieht Plan Says Run deine beendeten Läufe nicht, deshalb kann sich dein Plan nicht selbst anpassen. Du trägst Läufe von Hand ein.',
  ]);
  expect([without.later(true), without.later(false)]).toEqual([
    'Du kannst trotzdem einen Plan erstellen und beides später in den Einstellungen erlauben.',
    'Du kannst trotzdem einen Plan erstellen und den Zugriff später in den Einstellungen erlauben.',
  ]);
});

it('asks where the training is kept', () => {
  expect(welcome.where).toEqual({
    eyebrow: 'Dein Training',
    title: 'Wo soll dein Training gespeichert werden?',
    why: 'Du kannst das später in den Einstellungen ändern.',
    label: 'Speicherort deines Trainings',
    option: {
      phone: {
        label: 'Nur auf diesem Telefon',
        detail: 'Du fängst neu an. Dein Training wird auf diesem iPhone gespeichert.',
      },
      server: {
        label: 'Auf meinem Plan-Says-Run-Server',
        detail:
          'Verbinde einen Server, den du selbst betreibst, damit dein Training synchron bleibt.',
      },
      file: {
        label: 'Aus einer Datei wiederherstellen',
        detail:
          'Stelle einen Export wieder her, den Plan Says Run auf einem anderen Telefon erstellt hat.',
      },
    },
    pickFile: 'Datei zum Wiederherstellen auswählen',
  });
});
