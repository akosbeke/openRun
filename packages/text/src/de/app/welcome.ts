import type { Text } from '../../text.js';

// The first launch, iPhone only. watch: whether this phone can have an Apple Watch
export const WELCOME: Text['welcome'] = {
  how: {
    eyebrow: 'Willkommen',
    title: 'So funktioniert Plan Says Run',
    why: (watch) =>
      watch
        ? 'Drei Teile, und was jeder davon von deinem iPhone braucht.'
        : 'Zwei Teile, und was jeder davon von deinem iPhone braucht.',
    part: {
      plan: {
        title: 'Dein Plan',
        text: 'Wähle ein Ziel, und Plan Says Run stellt die Wochen zusammen. Noch kein Plan? Deine Läufe siehst du trotzdem.',
      },
      // „Training“ is Apple's name of the Workout app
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
    asksNext: (watch) =>
      watch
        ? 'Als Nächstes fragt iOS nach dem Zugriff: zuerst für die Watch, dann für Health.'
        : 'Als Nächstes fragt iOS nach dem Zugriff auf Health.',
  },

  // Before going on without the Watch and Health
  without: {
    title: 'Ohne Zugriff fortfahren?',
    allow: 'Zugriff erlauben',
    watch: [
      { mark: 'strong', text: 'Ohne Zugriff auf die Watch' },
      ' kommen deine Einheiten nicht auf deine Apple Watch.',
    ],
    health: [
      { mark: 'strong', text: 'Ohne Zugriff auf Health' },
      ' sieht Plan Says Run deine beendeten Läufe nicht, deshalb kann sich dein Plan nicht selbst anpassen. Du trägst Läufe von Hand ein.',
    ],
    later: (watch) =>
      watch
        ? 'Du kannst trotzdem einen Plan erstellen und beides später in den Einstellungen erlauben.'
        : 'Du kannst trotzdem einen Plan erstellen und den Zugriff später in den Einstellungen erlauben.',
  },

  where: {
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
  },
};
