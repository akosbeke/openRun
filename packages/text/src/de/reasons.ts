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
  StrengthPlacement,
  StyleBasis,
} from '@plansays/engine';
import type { Format } from '../format.js';
import { listIn } from '../list.js';
import { pluralIn } from '../plural.js';
import { reasonMeasures } from '../reasonMeasures.js';
import type { Text } from '../text.js';
import { warningLines, weekNumbers } from '../weekWarnings.js';
import type { WeekWarning } from '../weekWarnings.js';
import { weeksText } from './app/fragments.js';
import {
  activityNounOf,
  inForm,
  strengthNoun,
  strengthNounWithIntensity,
  title,
} from './grammar.js';
import type { Case } from './grammar.js';
import { strengthWordFor } from '../wordFor.js';
import { runName } from './runNames.js';

const PHASE_TEXT: Record<PhaseName, string> = {
  leadIn: 'Die ersten Tage führen dich an den Plan heran, bevor die erste volle Woche beginnt.',
  runWalk:
    'In den Wochen mit Laufen und Gehen wird das Training zur Gewohnheit, und Muskeln und Sehnen werden stark genug für durchgehendes Laufen.',
  base: 'In den Grundlagenwochen baust du mit überwiegend lockeren Läufen deine aerobe Ausdauer auf.',
  build:
    'In den Aufbauwochen steigt der Umfang, und härtere Einheiten für Schnelligkeit und Schwelle kommen dazu.',
  peak: 'Am Höhepunkt des Plans stehen die härtesten Einheiten, die deinem Wettkampf am ähnlichsten sind.',
  taper:
    'Beim Tapering sinkt der Umfang, damit du frisch an den Start gehst. Etwas Intensität bleibt.',
  recovery:
    'In den Regenerationswochen verarbeitet dein Körper den Wettkampf, mit kurzen, lockeren Läufen.',
};

// After the name of a session, which can be plural, and a colon
const PURPOSE_TEXT: Record<Purpose, string> = {
  vo2max: 'für eine höhere aerobe Kapazität (VO2max)',
  threshold: 'für ein schnelleres Tempo, das du lange halten kannst (Schwelle)',
  speed: 'für mehr Schnelligkeit und eine bessere Laufökonomie',
  endurance: 'für mehr Ausdauer',
  raceSpecific: 'damit du die Intensität deines Wettkampfs übst',
  recovery: 'damit du dich erholst und trotzdem in Bewegung bleibst',
  aerobic: 'für deine aerobe Grundlage, bei lockerer Intensität',
  test: 'damit du deine aktuelle Form kennst',
};

const PLACEMENT_TEXT: Record<StrengthPlacement, string> = {
  withHardRun: 'kommt nach dem harten Lauf, damit harte Tage hart und lockere Tage locker bleiben',
  qualityDay: 'liegt auf einem Tag mit hartem Lauf, weil kein anderer dafür frei ist',
  restDay: 'liegt auf einem Ruhetag, mit Abstand zu den harten Läufen',
  easyDay: 'liegt auf einem lockeren Tag, mit Abstand zu den harten Läufen',
};

const STYLE_TEXT: Record<StyleBasis, string> = {
  runWalk:
    'Geh-Lauf-Pläne steigern sich langsam und bleiben meist locker. Mit diesem Stil bleibt es angenehm.',
  recovery:
    'Nach einem Wettkampf geben ein gleichmäßiger Umfang und eine angenehme Intensität deinem Körper Zeit, sich wieder aufzubauen.',
  newer:
    'Du läufst noch nicht lange, deshalb bleibt der Umfang gleichmäßig und die Intensität angenehm.',
  injury:
    'Weil du schon verletzt warst, bleibt der Umfang gleichmäßig und die Intensität angenehm. Das schont dich.',
  regular:
    'Du läufst in den meisten Wochen, deshalb steigt der Umfang stetig, mit einem ausgewogenen Anteil harter Einheiten.',
  experienced:
    'Du hast eine solide Grundlage, deshalb steigt der Umfang stetig, mit mehr harten Einheiten.',
};

const plural = pluralIn('de');
const listed = listIn('de');

// "In Woche 7", "In den Wochen 4, 5 und 9–11"
const inWeeks = (weeks: readonly number[]): string => {
  const named = weekNumbers(weeks, listed);
  return plural(weeks.length, { one: `In Woche ${named}`, other: `In den Wochen ${named}` });
};

// In the nominative and the accusative
const hardSessions = (n: number): string =>
  plural(n, { one: `${n} harte Einheit`, other: `${n} harte Einheiten` });

export function reasonTexts(f: Format): Pick<Text, 'reason' | 'warnings'> {
  const measures = reasonMeasures(f);
  const onDay = (date: IsoDate): string => `am ${f.date(date, 'dayName')}`;
  // "deine Wanderung am Samstag"
  const yourActivity = (
    { type, date }: { readonly type: ActivityType; readonly date: IsoDate },
    form: Case,
  ): string => `${inForm(activityNounOf(type), 'your', form)} ${onDay(date)}`;

  // weeks: every week the warning is about, in order
  const weekWarning = (warning: WeekWarning, weeks: readonly number[]): string => {
    const when = inWeeks(weeks);
    // The counts are for one week
    const each = weeks.length > 1 ? 'jeweils ' : '';
    const planned = (n: number): string =>
      plural(n, { one: `steht ${each}nur ${n}`, other: `stehen ${each}nur ${n}` });
    switch (warning.code) {
      case 'QUALITY_REDUCED': {
        const { from, to } = warning.params;
        const room =
          to === 0
            ? `${each}kein Platz für ${hardSessions(from)}`
            : `${each}nur Platz für ${hardSessions(to)} statt ${from}`;
        return `${when} ist an deinen Lauftagen ${room}, wenn nicht zwei harte Tage aufeinanderfolgen sollen.`;
      }
      case 'STRENGTH_DOWNGRADED': {
        const from = inForm(strengthNounWithIntensity(warning.params.from), 'none', 'dative');
        const to = inForm(strengthNounWithIntensity(warning.params.to), 'none', 'nominative');
        return `${when} wird aus ${from} ${to}, damit deine harten Läufe nicht darunter leiden.`;
      }
      case 'STRENGTH_DROPPED': {
        const strength = inForm(strengthNoun(warning.params.type), 'the', 'nominative');
        return `${when} entfällt ${strength}, weil es an jedem Tag einem harten Lauf schaden würde.`;
      }
      case 'RUNS_REDUCED': {
        const { from, to } = warning.params;
        return `${when} reicht der Umfang nicht für ${from} Läufe von sinnvoller Länge, deshalb ${planned(to)} im Plan.`;
      }
      case 'TIME_TRIAL_SKIPPED':
        return `${when} reicht der Umfang nicht für einen Testlauf über 5 km, deshalb entfällt er. Deine Paces bleiben, wie sie sind.`;
      case 'QUALITY_FIT_TO_WEEK': {
        const { from, to } = warning.params;
        const left =
          to === 0
            ? 'steht keine im Plan'
            : `${planned(to)} im Plan. Die anderen Läufe sind locker`;
        return `${when} reicht der Umfang nicht für ${hardSessions(from)}, auch nicht in gekürzter Form, deshalb ${left}.`;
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
        return `Eine leichtere Woche nach ${LOADED_WEEKS_BEFORE_CUTBACK} Belastungswochen gibt deinem Körper Zeit, das Training zu verarbeiten.`;
      case 'TIME_TRIAL_RECALIBRATE':
        return 'Ein Testlauf über 5 km vor dem nächsten Block zeigt deine aktuelle Form, damit du deine Paces anpassen kannst.';
      case 'TIME_TRIAL_ESTIMATED_FITNESS':
        return 'Deine Paces sind anhand deines Niveaus geschätzt. Ein früher Testlauf über 5 km liefert die echten Werte.';
      case 'TAPER_WEEK':
        return 'Vor dem Wettkampf sinkt der Umfang, damit du ausgeruht an den Start gehst.';
      case 'RACE_DAY':
        return 'Wettkampftag. Auf diesen Tag arbeitet der ganze Plan hin.';
      case 'RACE_FORECAST': {
        const { weeks } = reason.params;
        return plural(weeks, {
          one: `Die Prognose rechnet mit dem Fortschritt, der auf deinem Niveau in ${weeks} Woche Training zu erwarten ist. Deine Paces richten sich weiter nach deiner aktuellen Form.`,
          other: `Die Prognose rechnet mit dem Fortschritt, der auf deinem Niveau in ${weeks} Wochen Training zu erwarten ist. Deine Paces richten sich weiter nach deiner aktuellen Form.`,
        });
      }
      case 'LEAD_IN_WEEK':
        return 'Lockere Läufe, bis am Montag die erste volle Woche des Plans beginnt.';
      case 'PLAN_SHORT': {
        const { weeks, recommended } = reason.params;
        return `Der Plan hat ${weeks} Wochen. Empfohlen sind mindestens ${recommended}, deshalb baut er weniger Form auf.`;
      }
      case 'RESULT_OLD': {
        const { days } = reason.params;
        return `Dein Ergebnis ist ${days} Tage alt, deshalb passen deine Paces vielleicht nicht mehr. Ein aktueller Wettkampf oder Testlauf bringt sie auf den neuesten Stand.`;
      }
      case 'RUN_WALK_PLAN_SUGGESTED': {
        const { weeksNeeded, weeksAvailable } = reason.params;
        const left =
          weeksAvailable === 0
            ? 'ist aber keine mehr frei'
            : `ist aber nur Platz für ${weeksAvailable}`;
        return `Bis du durchgehend laufen kannst, dauert es etwa ${weeksText(weeksNeeded)}, vor dem Wettkampf ${left}. Mit einem Geh-Lauf-Plan vorab fährst du besser.`;
      }
      case 'QUALITY_REDUCED':
      case 'STRENGTH_DOWNGRADED':
      case 'STRENGTH_DROPPED':
      case 'RUNS_REDUCED':
      case 'TIME_TRIAL_SKIPPED':
      case 'QUALITY_FIT_TO_WEEK':
        return weekWarning(reason, [reason.params.week]);
      case 'STRENGTH_PLACEMENT':
        return `${title(strengthNoun(reason.params.type))} ${strengthWordFor(PLACEMENT_TEXT, reason.params.reason, 'placement')}.`;
      case 'INJURY_GROWTH_REDUCED':
        return 'Dein Wochenumfang steigt langsamer, weil du schon verletzt warst.';
      case 'VOLUME_LIMITED_BY_RUNS': {
        const n = reason.params.runsPerWeek;
        return plural(n, {
          one: `Mit ${n} Lauf pro Woche steigt dein Wochenumfang ab einem gewissen Punkt nicht weiter, weil die lockeren Läufe sonst zu lang würden. Mit einem Lauftag mehr kann er weiter steigen.`,
          other: `Mit ${n} Läufen pro Woche steigt dein Wochenumfang ab einem gewissen Punkt nicht weiter, weil die lockeren Läufe sonst zu lang würden. Mit einem Lauftag mehr kann er weiter steigen.`,
        });
      }
      case 'AWAY_EASY':
        return 'Lockeres Laufen, solange du unterwegs bist.';
      case 'EASING':
        return 'Leichter, solange du nicht ganz fit bist. Lauf nach Gefühl, ohne Pace-Vorgabe.';
      case 'RETURN':
        return 'Langsamer Wiederaufbau nach der Trainingspause.';
      case 'TUNE_UP':
        return 'Ein Testwettkampf: Generalprobe und Formtest zugleich.';
      case 'TUNE_UP_BEFORE':
        return 'Locker vor deinem Testwettkampf.';
      case 'TUNE_UP_AFTER':
        return 'Erholung nach deinem Testwettkampf.';
      case 'SHORTENED':
        return reason.params.easy
          ? 'Auf deinen Wunsch kürzer als geplant. Für den Hauptteil reicht es nicht mehr, deshalb ist es ein lockerer Lauf.'
          : 'Auf deinen Wunsch kürzer als geplant.';
      case 'EASED_FOR_ACTIVITY':
        return 'Auf deinen Wunsch ein lockerer Lauf, nach einer anstrengenden Aktivität.';
      case 'MOVED_FOR_ACTIVITY':
        return `Verschoben, damit genug Abstand zu ${yourActivity(reason.params, 'dative')} bleibt.`;
      case 'SHORTENED_FOR_ACTIVITY':
        return `Kürzer als geplant, damit die Belastung zusammen mit ${yourActivity(reason.params, 'dative')} nicht zu hoch wird.`;
      case 'ACTIVITY_CLASH_KEPT':
        return `Nah an diesem harten Lauf liegt ${yourActivity(reason.params, 'nominative')}, und der Lauf lässt sich weder verschieben noch kürzen. Mach eins von beiden locker.`;
      case 'ACTIVITY_NEAR_RACE':
        return `Nah an einem Wettkampf liegt ${yourActivity(reason.params, 'nominative')}. Geh es dabei locker an.`;
      case 'PLANNED_ACTIVITY': {
        const planned = { ...activityNounOf(reason.params.type), adjectives: ['geplant'] };
        return `${title(planned)}. Zählt nicht zu deinem Laufumfang.`;
      }
      case 'START_VOLUME_RAISED': {
        const { fromKm, toKm, stated } = reason.params;
        const given = measures.distance(fromKm, unit);
        const start = `mit etwa ${measures.distance(toKm, unit)}`;
        const beside = stated
          ? `Du hast ${given} pro Woche angegeben, der Plan beginnt aber ${start}`
          : `Auf deinem Niveau beginnt ein Plan meist mit ${given} pro Woche, deiner aber ${start}`;
        return `${beside}. So viel braucht es mindestens, damit deine lockeren Läufe lang genug sind.`;
      }
      case 'RUN_WALK_WEEK':
        return `Woche ${reason.params.row} mit Laufen und Gehen: Der Laufanteil wächst jede Woche ein wenig.`;
      case 'STYLE_RECOMMENDED':
        return STYLE_TEXT[reason.params.basis];
      case 'MOVED_HARD_ADJACENT':
        return `Die harten Einheiten ${onDay(reason.params.first)} und ${onDay(reason.params.second)} folgen jetzt direkt aufeinander.`;
      case 'MOVED_STRENGTH_AFTER_LONG':
        return `Der Beintag ${onDay(reason.params.date)} liegt jetzt einen Tag nach deinem langen Lauf.`;
      case 'MOVED_STRENGTH_BEFORE_HARD':
        return `Der Beintag ${onDay(reason.params.date)} liegt jetzt einen Tag vor einer harten Einheit.`;
      case 'MOVED_RUN_UNAVAILABLE':
        return `Laut deinen Angaben kannst du ${onDay(reason.params.date)} nicht laufen.`;
      case 'REALIGN_LATE': {
        const { daysOff, goal } = reason.params;
        const advice = goal
          ? 'Überleg dir eine langsamere Zielzeit.'
          : 'Rechne mit einem langsameren Wettkampf als geplant.';
        return daysOff > REALIGN_MAX_DAYS_OFF
          ? `Nach einer so langen Pause solltest du den Plan vielleicht überdenken. ${advice}`
          : `Damit bleibt wenig Zeit bis zum Wettkampf. ${advice}`;
      }
      case 'HOT_DAY': {
        const { celsius, pct, paces } = reason.params;
        const heat = measures.heat(celsius, unit);
        return paces
          ? `Wegen der Hitze (${heat}) sind die Paces um ${f.trimmed(pct, 1)} % langsamer.`
          : `Bei ${heat} ist es zu heiß für Pace-Vorgaben. Lauf nach Intensität und Puls.`;
      }
      case 'ALTITUDE': {
        const { metres, pct, paces, reps } = reason.params;
        const height = measures.altitude(metres, unit);
        return paces
          ? `Wegen der Höhe (${height}) sind die Paces um ${f.trimmed(pct, 1)} % langsamer.${reps ? ' Kurze, schnelle Wiederholungen behalten ihr Tempo.' : ''}`
          : `Auf ${height} Höhe sind Pace-Vorgaben nicht mehr sinnvoll. Lauf nach Intensität und Puls.`;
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
