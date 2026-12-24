import type { ProblemDate } from '@plansays/engine';
import type { ProblemText } from '../en/problems.js';
import type { Format } from '../format.js';
import { goalPaceLimits, limitTexts, repSpeedLimits } from '../limits.js';
import { withEnding } from './grammar.js';

const DATES: Record<ProblemDate, string> = {
  date: 'Ez a dátum',
  start: 'A kezdés dátuma',
  planStart: 'A kezdés dátuma',
  race: 'A verseny dátuma',
  result: 'Az eredmény dátuma',
  run: 'A futás dátuma',
};

const DO = { shorten: 'lerövidíteni', ease: 'könnyebbé tenni' } as const;

const REPEATED = {
  days: 'a futónapokat',
  style: 'a heti távot és a nehézséget',
  unit: 'a mértékegységet',
} as const;

// Also said where nothing was refused
export const NO_WEEK_LEFT = 'A tervedben nem maradt teljes hét, amelyet módosítani lehetne.';
export const RUN_GONE = 'Ez a futás már nincs meg.';

// "egy hét", "két hét", "10 nap"
function timeSpan(days: number): string {
  if (days === 7) return 'egy hét';
  if (days === 14) return 'két hét';
  return days % 7 === 0 ? `${days / 7} hét` : `${days} nap`;
}

// What a runner can do about a refused change, or why it was refused
export function problemText(f: Format): ProblemText {
  const { atMost, atLeast, heat, altitude } = limitTexts(f);

  return (problem, unit) => {
    switch (problem.code) {
      case 'general':
        return 'Ezt a módosítást nem lehet végrehajtani. A terved nem változott.';

      case 'bad-date':
        return `${DATES[problem.params.date]} érvénytelen. Válassz másikat.`;
      case 'date-year': {
        const { date, maxYear } = problem.params;
        return `${DATES[date]} túl messze van. Válassz olyat, amely legkésőbb ${withEnding(maxYear, '-ban')} van.`;
      }
      case 'date-past':
        return `${DATES[problem.params.date]} a múltban van. Válassz mai vagy későbbi dátumot.`;
      case 'date-outside-plan':
        return `${DATES[problem.params.date]} a terveden kívül esik. Válassz a terveden belüli dátumot.`;

      case 'plan-too-short': {
        const { minWeeks, availableWeeks } = problem.params;
        const left =
          availableWeeks === 0 ? 'egy teljes hét sincs' : `csak ${availableWeeks} teljes hét van`;
        return `Ehhez a versenyhez legalább ${minWeeks} hét edzés kell, de a versenyig ${left}.`;
      }
      case 'plan-too-long':
        return `A verseny túl messze van. A tervet legkorábban ekkor érdemes kezdeni: ${f.date(problem.params.start, 'long')}.`;
      case 'race-before-start':
        return 'A verseny dátuma a kezdés dátuma után legyen.';
      case 'recovery-before-race':
        return 'A terv nem kezdődhet korábban, mint a verseny, amely után regenerálódsz.';
      case 'race-distance-range':
        return `Legfeljebb ${withEnding(atMost(problem.params.maxM, unit), '-s')} versenytávot adj meg.`;
      // The least distance depends on fitness, so it is not named
      case 'race-time-unknown':
        return 'Erre a versenytávra a Plan Says Run nem tud időt becsülni. Adj meg másik távot.';
      case 'goal-pace': {
        const { fast, slow } = goalPaceLimits(problem.params, unit);
        return `Olyan célidőt adj meg, amelyhez ${f.raceTime(fast)} és ${f.raceTime(slow)} ${f.paceUnit(unit)} közötti tempó tartozik.`;
      }
      case 'name-too-long':
        return `A verseny neve legfeljebb ${problem.params.maxChars} karakter lehet.`;
      case 'notes-too-long':
        return `A sérüléseidről legfeljebb ${problem.params.maxChars} karaktert írhatsz.`;
      case 'weekly-volume-max':
        return `Legfeljebb heti ${withEnding(atMost(problem.params.maxKm * 1000, unit), '-t')} adj meg.`;
      case 'longest-run-max':
        return `A leghosszabb futásod legfeljebb ${atMost(problem.params.maxKm * 1000, unit)} lehet.`;
      case 'runs-exceed-days':
        return 'Több futásod van egy héten, mint ahány napon futni tudsz. Adj hozzá egy napot, vagy fuss ritkábban.';
      case 'race-min-runs':
        return `Egy versenytervhez legalább heti ${problem.params.min} futás kell.`;
      case 'long-run-day':
        return 'A hosszú futás olyan napra essen, amikor tudsz futni.';
      case 'strength-exceeds-days':
        return 'Több erősítésed van egy héten, mint ahány napon erősíteni tudsz. Adj hozzá egy napot, vagy erősíts ritkábban.';
      case 'no-layout':
        return `Heti ${problem.params.runs} futás nem fér el azokon a napokon, amikor futni tudsz. Válassz más napokat, vagy fuss ritkábban.`;

      case 'result-distance':
        return `Az eredmény távja legfeljebb ${atMost(problem.params.maxM, unit)} lehet.`;
      case 'result-time':
        return `Az eredmény ideje legfeljebb ${problem.params.maxS / 3600} óra lehet.`;
      case 'result-unrealistic':
        return 'Ebből a távból és időből a Plan Says Run nem tud tempókat számolni. Ellenőrizd mindkettőt.';
      case 'result-after-race':
        return 'Az eredmény nem lehet későbbi, mint a versenyed napja.';
      case 'result-is-goal-race':
        return 'Ez a célversenyed eredménye. A verseny saját oldalán add meg.';
      case 'no-paces':
        return 'A futás-séta tervben nincsenek tempók, amelyeket frissíteni lehetne.';
      case 'no-week-left':
        return problem.params.after === 'today'
          ? NO_WEEK_LEFT
          : 'Az eredmény után nem marad hét a tervedben, ezért nincs mit frissíteni.';

      case 'session-not-in-plan':
      case 'log-session-gone':
        return 'Ez az edzés már nincs a tervedben.';
      case 'session-past':
        return 'Ez az edzés a múltban van.';
      case 'start-time-logged':
        return 'A naplózott edzés kezdési idejét nem lehet módosítani.';
      case 'move-after-plan':
        return `Ez a terv ${withEnding(f.date(problem.params.until, 'short'), '-ig')} tart. Válassz egy napot a terv végéig.`;
      case 'move-race':
        return 'A versenyt nem lehet áthelyezni.';
      case 'move-tune-up':
        return 'A felkészülési versenyt nem lehet áthelyezni.';
      case 'move-activity':
        return 'A betervezett tevékenységet nem lehet áthelyezni. Töröld, és add hozzá újra.';
      case 'move-logged':
        return 'A naplózott edzést nem lehet áthelyezni.';
      case 'move-same-day':
        return 'Ez az edzés már azon a napon van. Válassz másik napot.';
      case 'move-other-week':
        return 'Az edzést csak a saját hetére, az azt megelőző vagy az azt követő hétre lehet áthelyezni.';
      case 'move-race-week':
        return 'A versenyed a hét elején van, ezért arra a hétre nem fér be más edzés.';
      case 'move-past-race':
        return 'Válassz a versenyed előtti napot.';
      case 'move-on-tune-up':
        return 'Azon a napon felkészülési verseny van. Válassz másik napot.';
      case 'move-on-logged':
        return 'Azon a napon már van naplózott edzés. Válassz másik napot.';

      case 'only-run':
        return `Csak futást lehet ${DO[problem.params.action]}.`;
      case 'time-trial':
        return `A felmérő futást nem lehet ${DO[problem.params.action]}.`;
      case 'session-logged':
        return `A naplózott edzést nem lehet ${DO[problem.params.action]}.`;
      case 'cannot-shorten':
        return 'Ezt az edzést nem lehet lerövidíteni.';
      case 'shorten-not-positive':
        return '0-nál nagyobb számot adj meg.';
      case 'shorten-no-distance':
        return 'Ennek az edzésnek nincs távja, amelyet rövidíteni lehetne.';
      case 'shorten-not-shorter':
        return 'Kevesebbet adj meg, mint amennyi most az edzés.';
      case 'shorten-min-time':
        return `Legalább ${problem.params.minutes} percet adj meg.`;
      case 'shorten-min-distance':
        return `Legalább ${withEnding(atLeast(problem.params.metres, unit), '-t')} adj meg.`;
      case 'shorten-min-run-walk':
        return 'Ez a futás-séta nem lehet ilyen rövid. Adj meg hosszabb időt.';

      case 'trip-end-before-start':
        return 'A távollét vége nem lehet korábban, mint a kezdete.';
      case 'trip-too-long':
        return `A távollét legfeljebb ${problem.params.days} nap lehet. Ha hosszabb, kezdj új tervet.`;
      case 'trip-on-race':
      case 'trip-on-tune-up':
        return 'A verseny napja nem eshet a távollétedbe.';
      case 'ease-days':
        return `${problem.params.min} és ${problem.params.max} nap között válassz.`;
      case 'ease-back-kind':
        return 'Fokozatosan visszatérni csak versenytervben vagy alapozó tervben lehet.';
      case 'ease-back-too-soon':
        return `Fokozatosan visszatérni legalább ${problem.params.days} nap kihagyás után lehet.`;
      case 'no-suggestion':
        return 'Ez a javaslat már nem érvényes.';

      case 'heat-range': {
        const { minC, maxC } = problem.params;
        const { least, most } = heat(minC, maxC, unit);
        return `${least} és ${most} közötti hőmérsékletet adj meg.`;
      }
      case 'no-hot-day':
        return 'Az a nap nincs meleg napnak jelölve.';
      case 'second-hot-day':
        // The date ends in the full stop
        return `A tervben már van egy meleg nap: ${f.date(problem.params.date, 'short')}`;
      case 'stay-too-long':
        return `A magaslati tartózkodás legfeljebb ${problem.params.days} nap lehet.`;
      case 'altitude-range': {
        const { minM, maxM } = problem.params;
        const { least, most } = altitude(minM, maxM, unit);
        return `${least} és ${most} közötti magasságot adj meg.`;
      }
      case 'altitude-overlap':
        return 'Ez a tartózkodás átfedésben van egy másik magaslati tartózkodással.';

      case 'not-monday':
      case 'start-before-log':
        return 'Válassz egy mai vagy későbbi hétfőt a terveden belül.';
      case 'changes-nothing':
        return 'Legalább egy dolgot változtass meg.';
      case 'no-effect':
        return 'Ez a módosítás nem érinti a terved hátralévő heteit.';
      case 'days-moved-runs':
        return 'Több futást tettél át abból a hétből, mint amennyi benne lenne. Előbb tegyél vissza egyet, vagy kezdd a változtatást egy héttel később.';
      case 'repeated-week':
        return `A tervedben van megismételt hét, ezért ${REPEATED[problem.params.what]} nem lehet megváltoztatni.`;

      case 'no-goal-race': {
        const what = problem.params.for === 'goalTime' ? 'Célidő' : 'Felkészülési verseny';
        return `${what} csak olyan tervben lehet, amelynek van célversenye.`;
      }
      case 'no-goal-time':
        return 'A tervedben nincs célidő, amelyet törölni lehetne.';
      case 'tune-up-near-race':
        return `A felkészülési verseny és a versenyed között legalább ${timeSpan(problem.params.days)} legyen. Válassz korábbi dátumot.`;
      case 'tune-up-on-activity':
        return 'Arra a napra már terveztél egy tevékenységet. Válassz másik dátumot.';
      case 'tune-up-in-taper':
        return 'Válassz a taper kezdete előtti dátumot.';
      case 'tune-up-near-another':
        return `Két felkészülési verseny között legalább ${timeSpan(problem.params.days)} legyen. Válassz másik dátumot.`;
      case 'tune-up-on-log':
        return 'Azon a napon már futottál. Válassz másik dátumot.';
      case 'tune-up-after-hard-day':
        return 'A naplód szerint az előző nap kemény volt. Válassz másik dátumot.';
      case 'tune-up-too-short':
      case 'tune-up-not-shorter':
        return `Legalább ${withEnding(atLeast(problem.params.minM, unit), '-s')}, de a versenyednél rövidebb távot válassz.`;
      case 'tune-up-name':
        return `A verseny neve ${problem.params.minChars}–${problem.params.maxChars} karakter legyen.`;
      case 'tune-up-no-fitness':
        return 'A tervedben nincs edzettségi adat, amelyből versenyidőt lehetne becsülni.';

      case 'activity-minutes':
        return `${problem.params.min} és ${problem.params.max} perc közötti időt adj meg.`;
      case 'activity-on-race-day':
        return 'Azon a napon versenyed van. Válassz másik dátumot.';
      case 'activity-day-full':
        return `Azon a napon már ${problem.params.max} tevékenység van. Válassz másik dátumot.`;
      case 'activity-after-plan':
        return 'Az a dátum a terved vége után van. Válassz korábbit.';
      case 'only-activity':
        return 'Csak betervezett tevékenységet lehet törölni.';

      case 'birth-date':
        return 'Ellenőrizd a születési dátumot.';
      case 'max-hr-range':
        return `A maximális pulzus ${problem.params.min} és ${problem.params.max} között legyen.`;
      case 'rest-hr-range':
        return `A nyugalmi pulzus ${problem.params.min} és ${problem.params.max} között legyen.`;
      case 'zone-limit-range':
        return `${problem.params.min} és ${problem.params.max} közötti számot adj meg.`;
      case 'zones-order':
        return 'Minden zóna felső határa legyen magasabb, mint az előzőé.';
      case 'zones-above-max':
        return 'A 4. zóna felső határa legyen a maximális pulzusod alatt.';

      case 'link-no-run':
        return RUN_GONE;
      case 'link-run-taken':
        return 'Ez a futás már össze van kapcsolva egy edzéssel.';
      case 'link-run-copy':
        return 'Ez egy olyan futás másolata, amely már össze van kapcsolva egy edzéssel.';
      case 'link-not-a-run':
        return 'Ez az edzés már nem futásként szerepel a tervedben.';
      case 'link-session-taken':
        return 'Ezt az edzést kihagytad, vagy már tartozik hozzá rögzített futás.';
      case 'link-session-waiting':
        return 'Ennek az edzésnek még hiányoznak a futópados sebességei.';
      case 'link-other-week':
        return 'Futást csak ugyanannak a hétnek, az előzőnek vagy a következőnek az edzésével lehet összekapcsolni.';
      case 'link-speeds-missing':
        return 'Az összekapcsoláshoz add meg a futópados sebességeket.';
      case 'link-speeds-not-asked':
        return 'Ehhez az edzéshez nem kellenek futópados sebességek.';
      case 'run-not-linked':
        return 'Ez a futás nincs összekapcsolva a terved egyik edzésével sem.';

      case 'log-other-date':
        return 'A futást csak az edzés napjára lehet naplózni.';
      case 'log-after-today':
        return 'Ez a futás még hátravan. Az edzés napjától naplózhatod.';
      case 'skip-reason-missing':
        return 'Válaszd ki, miért hagytad ki.';
      case 'effort-missing':
        return 'Add meg a futás intenzitását.';
      case 'effort-range':
        return `${problem.params.min} és ${problem.params.max} közötti intenzitást válassz.`;
      case 'rep-speeds-missing':
        return 'Add meg minden ismétlés sebességét.';
      case 'rep-speeds-not-asked':
        return 'Ehhez a futáshoz nem kell megadni az ismétlések sebességét.';
      case 'rep-speeds-too-many':
      case 'rep-speeds-count':
        return problem.params.count === 1
          ? 'Egy sebességet adj meg, mert csak egy ismétlés van.'
          : `${problem.params.count} sebességet adj meg, minden ismétléshez egyet.`;
      case 'rep-speed-range': {
        const { least, most } = repSpeedLimits(problem.params, unit);
        return `Az ismétlések sebessége ${f.trimmed(least, 1)} és ${f.measure(f.trimmed(most, 1), f.speedUnit(unit))} között legyen.`;
      }
      case 'rep-speed-step': {
        const step = f.measure(f.trimmed(problem.params.step, 1), f.speedUnit(problem.params.unit));
        return `Az ismétlések sebességét ${withEnding(step, '-s')} lépésekben lehet megadni.`;
      }

      case 'lined-start':
        return 'Válassz holnapi vagy későbbi kezdőnapot.';
      case 'next-moved-session':
        return 'Áttettél egy edzést azokból a hetekből, amelyeket a következő terved felvált. Előbb tedd vissza.';
      case 'undo-loses-run':
        return 'Ezt a módosítást nem lehet visszavonni, mert elveszne vele egy már teljesített futásod.';
      case 'change-not-found':
        return 'Ez a módosítás már nincs a módosítások között.';
    }
  };
}
