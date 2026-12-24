import type { ConnectProblem, SyncedChange } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { ChangeContext } from '../../en/changes.js';
import type { Format } from '../../format.js';
import { pluralIn } from '../../plural.js';
import type { Text } from '../../text.js';
import { agoText } from './fragments.js';

const WHICH_TO_KEEP = 'Welches Training behalten?';

const NOT_SYNCING = 'Keine Synchronisierung';
const NEWER_SERVER = 'Auf deinem Server läuft ein neueres Plan Says Run.';

const CONNECT_PROBLEMS: Record<Exclude<ConnectProblem, 'unreadableHere'>, string> = {
  badAddress:
    'Gib die Adresse mit https:// am Anfang ein (http:// nur für localhost oder 127.0.0.1).',
  noServer:
    'Unter dieser Adresse hat kein Plan-Says-Run-Server geantwortet. Prüfe sie und versuche es erneut.',
  noSignIn: 'Die Anmeldung wurde nicht abgeschlossen. Versuche es erneut.',
  keyNotSaved:
    'Plan Says Run konnte die Anmeldung auf diesem Telefon nicht speichern. Versuche es erneut.',
  exportFailed:
    'Die Exportdatei ließ sich nicht speichern, deshalb wurde nichts geändert. Versuche es erneut.',
  notReplaced:
    'Das Training auf diesem Telefon ließ sich nicht ersetzen, deshalb wurde nichts geändert.',
  busy: 'Plan Says Run stellt gerade schon eine Verbindung her. Warte, bis das fertig ist.',
  unknown: 'Das Verbinden hat nicht geklappt. Versuche es erneut.',
  // The answers of the server
  offline: 'Dein Server ist nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.',
  unauthorized: 'Dein Server hat die Anmeldung nicht akzeptiert. Verbinde ihn neu.',
  invalid: 'Dein Server hat eine Antwort geschickt, die Plan Says Run nicht lesen kann.',
  updateApp: 'Aktualisiere Plan Says Run, um diesen Server zu verbinden.',
  updateServer: 'Aktualisiere deinen Plan-Says-Run-Server und verbinde ihn dann neu.',
  tooLarge: 'Dein Training ist zu groß für diesen Server.',
  notEmpty: 'Das Training auf deinem Server hat sich inzwischen geändert. Versuche es erneut.',
};

const plural = pluralIn('de');

// The runner's own server: connect, sync, disconnect, and the changes that need a choice
export function serverText(
  f: Format,
  { planName }: Shared,
  changeName: (change: SyncedChange, context: ChangeContext) => string,
  unreadableHere: string,
): Text['data']['server'] {
  const notArrived = (n: number) =>
    n === 0
      ? ''
      : plural(n, {
          one: ` ${n} Änderung ist nicht auf deinem Server angekommen.`,
          other: ` ${n} Änderungen sind nicht auf deinem Server angekommen.`,
        });

  return {
    note: 'Synchronisiert wird beim Öffnen von Plan Says Run und nach jeder Änderung. Design, Sprache, Textgröße und Watch-Einstellungen bleiben auf diesem Telefon.',
    signedInAs: (account) => `Angemeldet als „${account}“`,

    status: {
      upToDate: 'Aktuell',
      synced: (minutes) => `Synchronisiert: ${agoText(minutes)}`,
      waiting: (n) =>
        n === 0
          ? 'Keine Änderung wartet'
          : plural(n, { one: `${n} Änderung wartet`, other: `${n} Änderungen warten` }),
      offline: (n) =>
        n === 0
          ? 'Der Server ist nicht erreichbar.'
          : 'Der Server ist nicht erreichbar. Deine Änderungen sind auf diesem Telefon sicher.',
      checkAgain: 'Prüfe unter „Heute“ eine Änderung erneut.',
      updateServer: (n) => ({
        title: 'Aktualisiere deinen Plan-Says-Run-Server',
        sub:
          n === 0
            ? 'Sobald auf deinem Server ein neueres Plan Says Run läuft, wird wieder synchronisiert.'
            : plural(n, {
                one: `${n} Änderung wartet, bis auf deinem Server ein neueres Plan Says Run läuft.`,
                other: `${n} Änderungen warten, bis auf deinem Server ein neueres Plan Says Run läuft.`,
              }),
      }),
      updateApp: {
        title: 'Aktualisiere Plan Says Run',
        sub: 'Dein Server braucht eine neuere App. Änderungen warten auf diesem Telefon.',
      },
      tooLarge: {
        title: 'Änderung zu groß',
        sub: 'Eine Änderung ist zu groß für deinen Server und lässt sich nicht synchronisieren.',
      },
      broken: {
        title: NOT_SYNCING,
        sub: 'Beim Austausch mit deinem Server ist etwas schiefgelaufen. Deine Änderungen bleiben auf diesem Telefon.',
      },
      stopped: {
        title: NOT_SYNCING,
        sub: 'Beim Synchronisieren ist etwas schiefgelaufen. Deine Änderungen bleiben auf diesem Telefon.',
      },
      disconnected: {
        title: 'Getrennt',
        sub: 'Der Schlüssel dieses Telefons wurde auf dem Server entfernt. Dein Training bleibt hier.',
      },
      choose: {
        title: WHICH_TO_KEEP,
        sub: 'Das Training auf deinem Server wurde von einem anderen Gerät aus ersetzt oder aus einer Sicherung wiederhergestellt.',
      },
    },
    action: {
      syncNow: 'Synchronisieren',
      tryAgain: 'Erneut versuchen',
      connect: 'Verbinden',
      choose: 'Auswählen',
    },

    web: {
      note: 'Dein Training liegt auf deinem Server. Dieser Browser merkt sich nur Design und Sprache.',
      account: {
        title: 'Kontoseite',
        sub: 'Passwort, Geräte, Assistenten, Kalenderlink und Abmelden',
      },
      status: {
        offline: (n) =>
          n === 0
            ? 'Der Server ist nicht erreichbar.'
            : plural(n, {
                one: `Der Server ist nicht erreichbar. ${n} Änderung ist noch nicht gespeichert, also lass diese Seite geöffnet.`,
                other: `Der Server ist nicht erreichbar. ${n} Änderungen sind noch nicht gespeichert, also lass diese Seite geöffnet.`,
              }),
        updateApp: (n) => ({
          title: 'Lade diese Seite neu',
          sub:
            n === 0
              ? NEWER_SERVER
              : plural(n, {
                  one: `${NEWER_SERVER} ${n} Änderung ist nicht gespeichert und geht beim Neuladen verloren.`,
                  other: `${NEWER_SERVER} ${n} Änderungen sind nicht gespeichert und gehen beim Neuladen verloren.`,
                }),
        }),
        tooLarge: {
          title: 'Änderung zu groß',
          sub: 'Eine Änderung ist zu groß für deinen Server, und spätere Änderungen warten dahinter. Lade diese Seite neu, um ohne sie weiterzumachen.',
        },
        broken: {
          title: NOT_SYNCING,
          sub: 'Beim Austausch mit deinem Server ist etwas schiefgelaufen. Noch nicht gespeicherte Änderungen gehen verloren, wenn du diese Seite schließt.',
        },
        stopped: {
          title: NOT_SYNCING,
          sub: 'Beim Synchronisieren ist etwas schiefgelaufen. Noch nicht gespeicherte Änderungen gehen verloren, wenn du diese Seite schließt.',
        },
        signedOut: (n) => ({
          title: 'Abgemeldet',
          sub: `Du bist nicht mehr angemeldet, deshalb wird hier nichts mehr gespeichert.${notArrived(n)}`,
        }),
        replaced: (n) => ({
          title: 'Training ersetzt',
          sub: `Dein Training wurde von einem anderen Gerät aus ersetzt, oder jemand anderes hat sich hier angemeldet. Deshalb wird hier nichts mehr gespeichert.${notArrived(n)}`,
        }),
      },
      action: { reload: 'Neu laden', signIn: 'Anmelden' },
    },

    connect: {
      title: 'Server verbinden',
      optional: 'Optional. Ohne Server wird dein Training auf diesem Telefon gespeichert.',
      note: 'Ein Server, den du selbst betreibst, speichert dein Training, damit auch dein KI-Assistent und ein Browser es nutzen können.',
      sub: 'Die Adresse deines eigenen Plan-Says-Run-Servers.',
      address: 'Serveradresse',
      addressHint:
        'Danach meldest du dich auf der Seite deines Servers an. Plan Says Run sieht dein Passwort nie.',
      connecting: 'Wird verbunden …',
      problem: { ...CONNECT_PROBLEMS, unreadableHere },
      cancelFailed: 'Das Abbrechen hat nicht geklappt. Versuche es erneut.',
    },

    disconnect: {
      action: 'Verbindung trennen',
      disconnecting: 'Wird getrennt …',
      title: (host) => `Verbindung zu „${host}“ trennen?`,
      sub: 'Dein Training bleibt auf diesem Telefon, und Änderungen bleiben ab jetzt nur hier. Der Server behält seine Kopie.',
      waiting: (n) =>
        plural(n, {
          one: `${n} Änderung ist noch nicht auf dem Server. Sie bleibt nur auf diesem Telefon.`,
          other: `${n} Änderungen sind noch nicht auf dem Server. Sie bleiben nur auf diesem Telefon.`,
        }),
      note: 'Den Schlüssel dieses Telefons kannst du auf dem Server entfernen, auf der Seite deines Kontos.',
      failed: 'Das Trennen hat nicht geklappt. Versuche es erneut.',
    },

    keepWhich: {
      title: WHICH_TO_KEEP,
      sub: 'Auf diesem Telefon und auf deinem Server ist Training gespeichert. Das eine ersetzt das andere.',
      side: {
        phone: {
          title: 'Das auf diesem Telefon',
          replaces: 'Ersetzt das Training auf dem Server.',
        },
        server: {
          title: 'Das auf dem Server',
          replaces: 'Ersetzt das Training auf diesem Telefon.',
        },
      },
      has: ({ plan, race, runs }, changedMinutes) => {
        const named = [
          ...(plan ? [planName(plan.request, plan.unit)] : []),
          ...(race ? [f.date(race, 'long')] : []),
        ];
        return [
          ...(named.length > 0 ? [named.join(', ')] : []),
          plural(runs, { one: `${runs} Lauf`, other: `${runs} Läufe` }),
          ...(changedMinutes === undefined ? [] : [`geändert ${agoText(changedMinutes)}`]),
        ].join(' · ');
      },
      working: 'Moment …',
      note: 'Was du nicht behältst, wird vorher über das Teilen-Menü als Exportdatei gesichert.',
    },

    recheck: {
      title: 'Änderung erneut prüfen',
      notice: (change, behind, context) => {
        const differs = `Dein Plan hat sich seit der Änderung „${changeName(change, context)}“ geändert, deshalb hat sie jetzt ein anderes Ergebnis.`;
        if (behind === 0) return differs;
        return plural(behind, {
          one: `${differs} Dahinter wartet ${behind} weitere Änderung.`,
          other: `${differs} Dahinter warten ${behind} weitere Änderungen.`,
        });
      },
      start: (request, unit) =>
        `Damit startet ein neuer Plan: ${planName(request, unit)}. Er ersetzt den Plan auf deinem Server.`,
      notShown:
        'Seit dieser Änderung wurde dein Plan auf einem anderen Gerät geändert. Was sie am Plan auf deinem Server ändern würde, lässt sich nicht anzeigen.',
      failed: {
        apply: 'Die Änderung ließ sich nicht übernehmen. Versuche es erneut.',
        drop: 'Die Änderung ließ sich nicht verwerfen. Versuche es erneut.',
      },
    },
  };
}
