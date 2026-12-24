import {
  InvalidRequestError,
  LOADED_WEEKS_BEFORE_CUTBACK,
  REALIGN_MAX_DAYS_OFF,
} from '@plansays/engine';
import type {
  ActivityType,
  IsoDate,
  PhaseName,
  Purpose,
  StrengthKind,
  StrengthPlacement,
  StrengthSession,
  StyleBasis,
} from '@plansays/engine';
import type { Format } from '../format.js';
import { listIn } from '../list.js';
import { reasonMeasures } from '../reasonMeasures.js';
import type { Text } from '../text.js';
import { warningLines, weekNumbers } from '../weekWarnings.js';
import type { WeekWarning } from '../weekWarnings.js';
import { strengthWordFor } from '../wordFor.js';
import { INTENSITIES_IN_SENTENCE } from './app/fragments.js';
import { article, capitalArticle, onDay, withEnding } from './grammar.js';
import { activityNoun } from './names.js';
import { runName } from './runNames.js';

const PHASE_TEXT: Record<PhaseName, string> = {
  leadIn: 'A bevezető napokon fokozatosan ráállsz a tervre, mielőtt elkezdődik az első teljes hét.',
  runWalk:
    'A futás-séta hetekben kialakul a rutin, és az izmaid, inaid hozzászoknak a folyamatos futás terheléséhez.',
  base: 'Az alapozó hetek főleg könnyű futással növelik az aerob állóképességet.',
  build:
    'Az építő hetekben nő a heti táv, és keményebb edzések fejlesztik a gyorsaságot és a küszöböt.',
  peak: 'A csúcshetekben jönnek a legkeményebb, a versenyhez leginkább hasonló edzések.',
  taper:
    'A taper heteiben csökken a heti táv, de marad némi intenzitás, hogy frissen állj rajthoz.',
  recovery:
    'A regeneráló hetekben rövid, könnyű futások mellett heveri ki a szervezeted a versenyt.',
};

// After the name of a session, which can be plural, and a colon
const PURPOSE_TEXT: Record<Purpose, string> = {
  vo2max: 'a cél az aerob kapacitásod (VO2max) növelése',
  threshold: 'a cél, hogy gyorsabb legyen a hosszan tartható tempód (küszöb)',
  speed: 'a cél a gyorsaság és a futásgazdaságosság javítása',
  endurance: 'a cél az állóképesség növelése',
  raceSpecific: 'a cél a versenyed intenzitásának gyakorlása',
  recovery: 'a cél, hogy kipihend magad, de mozgásban maradj',
  aerobic: 'a cél az aerob alap építése könnyű intenzitással',
  test: 'a cél a mostani edzettséged felmérése',
};

const STRENGTH_TEXT: Record<StrengthSession['type'], string> = {
  lower: 'Alsótest-erősítés',
  upper: 'Felsőtest-erősítés',
  full: 'Teljestest-erősítés',
  core: 'Törzserősítés',
};

const STRENGTH_IN_SENTENCE: Record<StrengthSession['type'], string> = {
  lower: 'alsótest-erősítés',
  upper: 'felsőtest-erősítés',
  full: 'teljestest-erősítés',
  core: 'törzserősítés',
};

const PLACEMENT_TEXT: Record<StrengthPlacement, string> = {
  withHardRun: 'a kemény futás után, így a kemény nap kemény, a könnyű nap könnyű marad',
  qualityDay: 'egy kemény futás napján, mert csak oda fér be',
  restDay: 'pihenőnapon, távol a kemény futásoktól',
  easyDay: 'könnyű napon, távol a kemény futásoktól',
};

const STYLE_TEXT: Record<StyleBasis, string> = {
  runWalk:
    'A futás-séta terv lassan épül, főleg könnyű intenzitással. Ezzel a stílussal kényelmes marad.',
  recovery:
    'Verseny után az egyenletes heti táv és a kényelmes intenzitás hagy időt a szervezetednek, hogy újra felépüljön.',
  newer: 'Nem régóta futsz, ezért a heti táv egyenletes, az intenzitás kényelmes marad.',
  injury:
    'Mivel volt már sérülésed, kíméletből a heti táv egyenletes, az intenzitás pedig kényelmes marad.',
  regular:
    'A legtöbb héten futsz, ezért a heti táv fokozatosan nő, a kemény és a könnyű edzések pedig egyensúlyban maradnak.',
  experienced: 'Stabil futóalapod van, ezért a heti táv fokozatosan nő, több kemény edzéssel.',
};

const strengthInSentence = (type: StrengthKind['type']): string =>
  strengthWordFor(STRENGTH_IN_SENTENCE, type, 'type');

// { type: 'lower', intensity: 'moderate' } -> "közepes alsótest-erősítés"
const strengthLabel = ({ type, intensity }: StrengthKind): string =>
  `${strengthWordFor(INTENSITIES_IN_SENTENCE, intensity, 'intensity')} ${strengthInSentence(type)}`;

const listed = listIn('hu');

// "Az 1. héten", "A 4., 5. és 9–11. héten"
function inWeeks(weeks: readonly number[]): string {
  const named = weekNumbers(weeks, (items) => listed(items.map((item) => `${item}.`)));
  return `${capitalArticle(named)} ${named} héten`;
}

export function reasonTexts(f: Format): Pick<Text, 'reason' | 'warnings'> {
  const measures = reasonMeasures(f);
  // "szombati túra": every weekday takes a plain -i
  const activityOn = ({ type, date }: { type: ActivityType; date: IsoDate }): string =>
    `${weekdayOf(date)} ${activityNoun(type)}`;
  const weekdayOf = (date: IsoDate): string => `${f.date(date, 'dayName')}i`;

  // weeks: every week the warning is about, in order
  const weekWarning = (warning: WeekWarning, weeks: readonly number[]): string => {
    const when = inWeeks(weeks);
    // The counts are for one week
    const each = weeks.length > 1 ? 'hetente ' : '';
    switch (warning.code) {
      case 'QUALITY_REDUCED': {
        const { from, to } = warning.params;
        let fits = `${each}${from} kemény edzés helyett ${to === 0 ? 'egy sem' : `csak ${to}`}`;
        // Not one in place of one: "az 1 kemény edzés sem", "hetente 1 kemény edzés sem"
        if (from === 1 && to === 0) fits = `${each || 'az '}1 kemény edzés sem`;
        return `${when} ${fits} fér el a futónapjaidon úgy, hogy ne legyen két kemény nap egymás után.`;
      }
      case 'STRENGTH_DOWNGRADED': {
        const { from, to } = warning.params;
        return `${when} ${strengthLabel(from)} helyett ${strengthLabel(to)} szerepel, hogy ne menjen a kemény futások rovására.`;
      }
      case 'STRENGTH_DROPPED': {
        const strength = strengthInSentence(warning.params.type);
        return `${when} kimarad ${article(strength)} ${strength}, mert bármelyik napon egy kemény futás rovására menne.`;
      }
      case 'RUNS_REDUCED': {
        const { from, to } = warning.params;
        return `${when} kevés a heti táv ${from} elég hosszú futáshoz, ezért ${each}csak ${to} lesz.`;
      }
      case 'TIME_TRIAL_SKIPPED':
        return `${when} kevés a heti táv az 5 km-es felmérő futáshoz, ezért az kimarad a tervből. A tempóid nem változnak.`;
      case 'QUALITY_FIT_TO_WEEK': {
        const { from, to } = warning.params;
        const left = to === 0 ? 'kimarad' : `${each}csak ${to} lesz, a többi könnyű futás`;
        return `${when} ${from} kemény edzés még rövidítve sem fér bele a heti távba, ezért ${left}.`;
      }
    }
  };

  const reason: Text['reason'] = (reason, unit) => {
    switch (reason.code) {
      case 'PHASE_PURPOSE':
        return PHASE_TEXT[reason.params.phase];
      case 'SESSION_PURPOSE': {
        const { nameId, purpose } = reason.params;
        return `${runName(nameId)}: ${PURPOSE_TEXT[purpose]}.`;
      }
      case 'CUTBACK_WEEK':
        return `A könnyített héten a szervezeted feldolgozza az előző ${LOADED_WEEKS_BEFORE_CUTBACK} terhelő hét edzéseit.`;
      case 'TIME_TRIAL_RECALIBRATE':
        return 'A következő szakasz előtt egy 5 km-es felmérő futás megmutatja, milyen most az edzettséged, és ahhoz igazíthatod a tempóidat.';
      case 'TIME_TRIAL_ESTIMATED_FITNESS':
        return 'A tempóid egyelőre a szinted alapján készült becslések. Egy korai 5 km-es felmérő futás megmutatja a valódiakat.';
      case 'TAPER_WEEK':
        return 'A verseny előtt csökken a heti táv, hogy kipihenten állj rajthoz.';
      case 'RACE_DAY':
        return 'A verseny napja. A tervben minden ide vezet.';
      case 'RACE_FORECAST':
        return `A becsült időd annyi fejlődéssel számol, amennyi a szinteden ${reason.params.weeks} hét edzés alatt várható. A tempóid a mostani edzettségedhez igazodnak.`;
      case 'LEAD_IN_WEEK':
        return 'Könnyű futások, amíg hétfőn el nem kezdődik a terv első teljes hete.';
      case 'PLAN_SHORT':
        return `A terv ${reason.params.weeks} hétből áll, pedig legalább ${reason.params.recommended} az ajánlott, ezért kevesebbet fejlődsz vele.`;
      case 'RESULT_OLD':
        return `Az eredményed ${reason.params.days} napos, ezért a tempóid pontatlanok lehetnek. Egy új verseny vagy felmérő futás alapján frissülnek.`;
      case 'RUN_WALK_PLAN_SUGGESTED': {
        const { weeksNeeded, weeksAvailable } = reason.params;
        const fits = weeksAvailable === 0 ? 'egy sem' : `csak ${weeksAvailable}`;
        return `A folyamatos futásig kb. ${weeksNeeded} hét kell, de a verseny előtt ${fits} fér el. Jobban járnál, ha előbb egy futás-séta tervet csinálnál végig.`;
      }
      case 'QUALITY_REDUCED':
      case 'STRENGTH_DOWNGRADED':
      case 'STRENGTH_DROPPED':
      case 'RUNS_REDUCED':
      case 'TIME_TRIAL_SKIPPED':
      case 'QUALITY_FIT_TO_WEEK':
        return weekWarning(reason, [reason.params.week]);
      case 'STRENGTH_PLACEMENT':
        return `${strengthWordFor(STRENGTH_TEXT, reason.params.type, 'type')} ${strengthWordFor(PLACEMENT_TEXT, reason.params.reason, 'placement')}.`;
      case 'INJURY_GROWTH_REDUCED':
        return 'A korábbi sérüléseid miatt lassabban nő a heti táv.';
      case 'VOLUME_LIMITED_BY_RUNS':
        return `Heti ${reason.params.runsPerWeek} futással egy ponton túl nem nő a heti táv, mert túl hosszúak lennének a könnyű futások. Még egy futónappal tovább nőhet.`;
      case 'AWAY_EASY':
        return 'Könnyű futás, amíg távol vagy.';
      case 'EASING':
        return 'Könnyebb, amíg nem vagy 100%-os. Fuss érzésre, céltempó nélkül.';
      case 'RETURN':
        return 'Fokozatos visszatérés a kihagyás után.';
      case 'TUNE_UP':
        return 'Felkészülési verseny: főpróba, és megmutatja az edzettségedet is.';
      case 'TUNE_UP_BEFORE':
        return 'Könnyű edzés a felkészülési verseny előtt.';
      case 'TUNE_UP_AFTER':
        return 'Regenerálódás a felkészülési verseny után.';
      case 'SHORTENED':
        return reason.params.easy
          ? 'A kérésedre rövidebb a tervezettnél. A fő része már nem fér bele, ezért könnyű futás lett.'
          : 'A kérésedre rövidebb a tervezettnél.';
      case 'EASED_FOR_ACTIVITY':
        return 'A kérésedre könnyű futás lett belőle egy megterhelő tevékenység után.';
      case 'MOVED_FOR_ACTIVITY':
        return `Áthelyezve a ${activityOn(reason.params)} miatt, hogy a két terhelés ne kerüljön túl közel egymáshoz.`;
      case 'SHORTENED_FOR_ACTIVITY':
        return `Rövidebb a tervezettnél a ${activityOn(reason.params)} miatt, hogy a két terhelés ne kerüljön túl közel egymáshoz.`;
      case 'ACTIVITY_CLASH_KEPT':
        return `A ${activityOn(reason.params)} közel van ehhez a kemény futáshoz, és a futást sem áthelyezni, sem rövidíteni nem lehet. Az egyiket csináld könnyű intenzitással.`;
      case 'ACTIVITY_NEAR_RACE':
        return `A ${activityOn(reason.params)} közel van egy versenyhez. Ne erőltesd meg magad.`;
      case 'PLANNED_ACTIVITY':
        return `Betervezett ${activityNoun(reason.params.type)}. A heti futott távba nem számít bele.`;
      case 'START_VOLUME_RAISED': {
        const { fromKm, toKm, stated } = reason.params;
        const given = measures.distance(fromKm, unit);
        const from = stated ? `megadott ${given}` : `szinteden szokásos ${given}`;
        return `A terv heti kb. ${measures.distance(toKm, unit)} futással indul a ${from} helyett. Ennyi kell ahhoz, hogy egyik futásod se legyen túl rövid.`;
      }
      case 'RUN_WALK_WEEK':
        return `A futás-séta ${reason.params.row}. hete. Hétről hétre kicsit nő a futás aránya.`;
      case 'STYLE_RECOMMENDED':
        return STYLE_TEXT[reason.params.basis];
      case 'MOVED_HARD_ADJACENT':
        return `Így a ${weekdayOf(reason.params.first)} és a ${weekdayOf(reason.params.second)} kemény edzés közvetlenül egymás után jön.`;
      case 'MOVED_STRENGTH_AFTER_LONG':
        return `Így a ${weekdayOf(reason.params.date)} lábnap a hosszú futás másnapjára esik.`;
      case 'MOVED_STRENGTH_BEFORE_HARD':
        return `Így a ${weekdayOf(reason.params.date)} lábnap egy kemény edzés előtti napra esik.`;
      case 'MOVED_RUN_UNAVAILABLE':
        return `Azt adtad meg, hogy ${onDay(f.date(reason.params.date, 'dayName'))} nem tudsz futni.`;
      case 'REALIGN_LATE': {
        const { daysOff, goal } = reason.params;
        const advice = goal
          ? 'Fontolj meg egy lassabb célidőt.'
          : 'A tervezettnél lassabb versenyre számíts.';
        return daysOff > REALIGN_MAX_DAYS_OFF
          ? `Ennyi kihagyás után érdemes lehet újragondolni a tervet. ${advice}`
          : `Így kevés idő marad a versenyig. ${advice}`;
      }
      case 'HOT_DAY': {
        const { celsius, pct, paces } = reason.params;
        const heat = measures.heat(celsius, unit);
        return paces
          ? `A tempók ${f.trimmed(pct, 1)}%-kal lassabbak ${article(heat)} ${withEnding(heat, '-s')} meleg miatt.`
          : `Túl meleg van a céltempókhoz (${heat}). Fuss intenzitás és pulzus alapján.`;
      }
      case 'ALTITUDE': {
        const { metres, pct, paces, reps } = reason.params;
        const height = measures.altitude(metres, unit);
        return paces
          ? `A tempók ${f.trimmed(pct, 1)}%-kal lassabbak ${article(height)} ${withEnding(height, '-s')} magasság miatt.${reps ? ' A rövid, gyors ismétlések sebessége nem változik.' : ''}`
          : `Ilyen magasan (${height}) már nincs értelme céltempónak. Fuss intenzitás és pulzus alapján.`;
      }
      default:
        // A stored plan may carry a code this engine does not know
        reason satisfies never;
        throw new InvalidRequestError('reason.code', 'is not a known reason code');
    }
  };

  return {
    reason,
    warnings: (reasons, unit) => warningLines(reasons, (r) => reason(r, unit), weekWarning),
  };
}
