import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { weekSizes } from '../../weekSizes.js';
import { capitalArticle } from '../grammar.js';
import { distanceNames } from '../names.js';

// The preview of a change to the plan
export function proposalText(
  f: Format,
  { rest, session, week }: PlanText,
): Text['adjust']['proposal'] {
  const { sessionName } = distanceNames(f);
  return {
    title: 'Javasolt módosítás',
    weeks: (first, last) => (first === last ? week.title(first) : `${first}–${last}. hét`),
    changesInWeek: (index) => `${capitalArticle(index)} ${index}. hét változásai`,
    moreWeeks: (n) => `Még ${n} hét változik`,

    names: (sessions, unit) =>
      sessions.length === 0 ? rest.title : sessions.map((s) => sessionName(s, unit)).join(' + '),
    sizes: (sessions, unit) => sessions.map((s) => session.size(s, unit)).join(' · '),
    becomes: 'helyette',

    weekChange: (index, before, after, unit) => {
      const sizes = weekSizes(f, before, after, unit);
      return `${week.title(index)}: ${sizes.number} → ${sizes.after}`;
    },
    weekChangeSpoken: (index, before, after, unit) => {
      const sizes = weekSizes(f, before, after, unit);
      return `${week.title(index)}: ${sizes.before} helyett ${sizes.after}`;
    },

    nothing: 'Semmi nem változik.',
    changeGoalTime: 'Célidő módosítása',
    outdated:
      'Amíg ez nyitva volt, változtak a futásaid vagy a terved. Zárd be, és add meg újra a módosítást.',
    apply: 'Elfogadás',
    historyNote:
      'Az elfogadott módosítások a Terv › Módosítások alatt vannak, ott vissza is vonhatod őket.',

    recheck: {
      why: 'A terved egy másik eszközön megváltozott, mióta ezt a módosítást megadtad. Most ez az eredménye.',
      nothing: 'Már semmit nem változtat a terven, így ha elveted, nem veszítesz semmit.',
      drop: 'Elvetés',
      behind: (n) =>
        `${n} későbbi módosítás vár, amíg nem döntesz. Ha ezt elveted, a ${n === 1 ? 'későbbi megmarad' : 'későbbiek megmaradnak'}.`,
    },
  };
}
