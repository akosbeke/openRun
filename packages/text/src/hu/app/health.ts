import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { runName } from '../runNames.js';
import { ACTIVITY_TAB } from './fragments.js';

const PACES = 'Új tempójavaslat';

// The way iOS names it
const HEALTH_ACCESS = 'iOS Beállítások › Appok › Egészség › Adatelérés és eszközök › Plan Says Run';

const FILLS_IN = 'A futások folyamatosan jelennek meg, közben használhatod a Plan Says Runt.';

// Apple Health: the access, past runs, and what the import of finished runs says
export function healthText(f: Format, { session }: PlanText): Text['health'] {
  return {
    title: 'Apple Egészség',
    purpose:
      'A Plan Says Run azért olvassa be a futásaidat és a többi edzésedet a pulzusoddal és az edzés intenzitásával együtt, hogy naplózza őket, és ellenőrizze a tempóidat, a születési dátumodat pedig azért, hogy megbecsülje a maximális pulzusodat.',
    access: {
      asked: 'Már kértük',
      allow: 'Engedélyezés',
      finishedRuns:
        'A Plan Says Run az Egészség appból olvassa be a befejezett futásaidat, hogy naplózza őket a tervedben.',
      pastRuns: `A korábbi futásaidat is beolvassa ${ACTIVITY_TAB.to}.`,
      whereToChange: `Az iOS nem árulja el az appoknak, hogy engedélyezted-e. Itt nézheted meg vagy módosíthatod: ${HEALTH_ACCESS}.`,
    },

    history: {
      ask: {
        title: 'Nézd meg a korábbi futásaidat',
        body: 'A Plan Says Run az Egészség app összes futását beolvassa, bármelyik app rögzítette őket, és bármilyen régiek is, hogy megmutassa az összesítéseidet és a rekordjaidat. Csak az edzéseket, a távot és a pulzust olvassa be, és ezek ezen a telefonon vagy a saját szervereden maradnak. Csak akkor kerül át a futásaid ideje és távja egy naptárba is, ha bekapcsolod a naptárat, vagy naptárlinket hozol létre a szervereden.',
        action: 'Futásaim beolvasása',
      },
      reading: {
        label: 'Futásaid beolvasása',
        status: 'Futásaid beolvasása az Egészség appból',
        count: (read, total) => `${read}/${total}`,
        note: (at) =>
          at === undefined ? FILLS_IN : `Most itt tart: ${f.date(at, 'monthYear')}. ${FILLS_IN}`,
      },
      noneFound: `Nem találtunk futást az Egészség appban. Ha nem engedélyezted, hogy a Plan Says Run beolvassa az edzéseket, itt kapcsolhatod be: ${HEALTH_ACCESS}.`,
      failed:
        'Néhány korábbi futást nem sikerült beolvasni. A Plan Says Run a következő megnyitáskor újra megpróbálja.',
    },

    importFailed: (what, hours, minutes) =>
      `A ${what === 'runs' ? 'futásaidat' : 'tevékenységeidet'} nem sikerült importálni. Utolsó próbálkozás: ${f.timeOfDay(hours, minutes)}.`,

    notification: {
      effort: (run) => ({
        title: session.howDidItFeel,
        body: `${runName(run)}: add meg az intenzitást.`,
      }),
      treadmill: (run) => ({
        title: 'Naplózd a futópados futásodat',
        body: `${runName(run)}: add meg, milyen sebességgel futottál.`,
      }),
      unlogged: {
        title: 'A futásodat nem sikerült naplózni',
        body: 'A Plan Says Run nem tudta beilleszteni a tervedbe. Naplózd kézzel.',
      },
      paces: {
        up: {
          title: PACES,
          body: 'A legutóbbi futásaid alapján gyorsabb tempókat javaslunk. Nézd meg.',
        },
        down: {
          title: PACES,
          body: 'A legutóbbi futásaid alapján lassabb tempókat javaslunk. Nézd meg.',
        },
      },
      missedRuns: {
        title: 'Nézd át a naplódat',
        body: (time, day) =>
          `Lehet, hogy néhány futásod hiányzik a Plan Says Runból. Ellenőrizd a naplódat eddig az időpontig: ${day}, ${time}.`,
      },
    },
  };
}
