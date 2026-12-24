import type { RunNameId } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { inForm, runNoun } from '../grammar.js';

const PACES = 'Neuer Pace-Vorschlag';

// The way iOS names it
const HEALTH_ACCESS = 'iOS-Einstellungen › Apps › Health › Datenzugriff & Geräte › Plan Says Run';

const FILLS_IN = 'Die Läufe erscheinen nach und nach. Du kannst Plan Says Run weiter benutzen.';

const yourRun = (run: RunNameId): string => inForm(runNoun(run), 'your', 'accusative');

// "dein lockerer Lauf war", "deine 400er-Wiederholungen waren"
const yourRunWas = (run: RunNameId): string => {
  const noun = runNoun(run);
  return `${inForm(noun, 'your', 'nominative')} ${noun.gender === 'plural' ? 'waren' : 'war'}`;
};

// Apple Health: the access, past runs, and what the import of finished runs says
export function healthText(f: Format, { session }: PlanText): Text['health'] {
  return {
    title: 'Apple Health',
    purpose:
      'Plan Says Run liest deine Läufe und anderen Trainings mit Herzfrequenz und Anstrengung, um sie einzutragen und deine Paces zu prüfen, und dein Geburtsdatum, um deine maximale Herzfrequenz zu schätzen.',
    access: {
      asked: 'Angefragt',
      allow: 'Erlauben',
      finishedRuns:
        'Plan Says Run liest deine beendeten Läufe aus Apple Health und trägt sie in deinen Plan ein.',
      pastRuns: 'Für „Aktivität“ liest Plan Says Run auch deine früheren Läufe.',
      whereToChange: `iOS verrät Apps nicht, ob du das erlaubt hast. Hier kannst du es prüfen oder ändern: ${HEALTH_ACCESS}.`,
    },

    history: {
      ask: {
        title: 'Sieh dir deine früheren Läufe an',
        body: 'Plan Says Run liest jeden Lauf in Apple Health, aus jeder App und so weit zurück, wie es geht, und zeigt dir deine Summen und Rekorde. Gelesen werden nur Trainings, Distanz und Herzfrequenz. Sie bleiben auf diesem Telefon oder auf deinem eigenen Server. Nur wenn du den Kalender einschaltest oder auf deinem Server einen Kalenderlink erstellst, stehen Zeit und Distanz deiner Läufe auch in einem Kalender.',
        action: 'Meine Läufe lesen',
      },
      reading: {
        label: 'Deine Läufe werden gelesen',
        status: 'Deine Läufe werden aus Apple Health gelesen',
        count: (read, total) => `${read}/${total}`,
        note: (at) =>
          at === undefined ? FILLS_IN : `Gerade bei ${f.date(at, 'monthYear')}. ${FILLS_IN}`,
      },
      noneFound: `In Apple Health wurden keine Läufe gefunden. Falls du Plan Says Run nicht erlaubt hast, Trainings zu lesen, kannst du das hier einschalten: ${HEALTH_ACCESS}.`,
      failed:
        'Einige frühere Läufe ließen sich nicht lesen. Plan Says Run versucht es erneut, wenn du die App das nächste Mal öffnest.',
    },

    importFailed: (what, hours, minutes) => {
      const time = f.timeOfDay(hours, minutes);
      return what === 'runs'
        ? `Deine Läufe ließen sich nicht importieren. Letzter Versuch: ${time} Uhr.`
        : `Deine Aktivitäten ließen sich nicht importieren. Letzter Versuch: ${time} Uhr.`;
    },

    notification: {
      effort: (run) => ({
        title: session.howDidItFeel,
        body: `Trage ein, wie anstrengend ${yourRunWas(run)}.`,
      }),
      treadmill: (run) => ({
        title: 'Laufband-Lauf eintragen',
        body: `Trage die Geschwindigkeiten für ${yourRun(run)} ein.`,
      }),
      unlogged: {
        title: 'Dein Lauf ließ sich nicht eintragen',
        body: 'Plan Says Run konnte ihn nicht in deinen Plan einfügen. Trage ihn von Hand ein.',
      },
      paces: {
        up: {
          title: PACES,
          body: 'Deine letzten Läufe sprechen für schnellere Paces. Sieh dir den Vorschlag an.',
        },
        down: {
          title: PACES,
          body: 'Deine letzten Läufe sprechen für langsamere Paces. Sieh dir den Vorschlag an.',
        },
      },
      missedRuns: {
        title: 'Prüfe deine Einträge',
        body: (time, day) =>
          `Bis ${day}, ${time} Uhr, hat Plan Says Run vielleicht Läufe verpasst. Prüfe, ob welche fehlen.`,
      },
    },
  };
}
