import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { pluralIn } from '../../plural.js';
import type { Text } from '../../text.js';
import { weekSizes } from '../../weekSizes.js';
import { distanceNames } from '../names.js';

const plural = pluralIn('de');

// The preview of a change to the plan
export function proposalText(
  f: Format,
  { rest, session, week }: PlanText,
): Text['adjust']['proposal'] {
  const { sessionName } = distanceNames(f);
  return {
    title: 'Vorgeschlagene Änderung',
    weeks: (first, last) => (first === last ? week.title(first) : `Wochen ${first}–${last}`),
    changesInWeek: (index) => `Änderungen in Woche ${index}`,
    moreWeeks: (n) =>
      plural(n, { one: `${n} weitere Woche geändert`, other: `${n} weitere Wochen geändert` }),

    names: (sessions, unit) =>
      sessions.length === 0 ? rest.title : sessions.map((s) => sessionName(s, unit)).join(' + '),
    sizes: (sessions, unit) => sessions.map((s) => session.size(s, unit)).join(' · '),
    becomes: 'wird zu',

    weekChange: (index, before, after, unit) => {
      const sizes = weekSizes(f, before, after, unit);
      return `${week.title(index)}: ${sizes.number} → ${sizes.after}`;
    },
    weekChangeSpoken: (index, before, after, unit) => {
      const sizes = weekSizes(f, before, after, unit);
      return `${week.title(index)}: von ${sizes.number} auf ${sizes.after}`;
    },

    nothing: 'Es ändert sich nichts.',
    changeGoalTime: 'Zielzeit ändern',
    outdated:
      'Deine Läufe oder dein Plan haben sich geändert, während das hier offen war. Schließe die Vorschau und nimm die Änderung erneut vor.',
    apply: 'Übernehmen',
    historyNote:
      'Übernommene Änderungen stehen unter Plan › Änderungen. Dort kannst du sie rückgängig machen.',

    recheck: {
      why: 'Seit dieser Änderung wurde dein Plan auf einem anderen Gerät geändert. Das bewirkt sie jetzt.',
      nothing:
        'Die Änderung bewirkt nichts mehr. Wenn du sie verwirfst, geht also nichts verloren.',
      drop: 'Verwerfen',
      behind: (n) =>
        plural(n, {
          one: `${n} spätere Änderung wartet, bis du dich entscheidest. Sie bleibt erhalten, auch wenn du diese hier verwirfst.`,
          other: `${n} spätere Änderungen warten, bis du dich entscheidest. Sie bleiben erhalten, auch wenn du diese hier verwirfst.`,
        }),
    },
  };
}
