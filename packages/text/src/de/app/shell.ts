import type { Text } from '../../text.js';

// What stands around every page
export const SHELL: Text['shell'] = {
  tabs: 'Hauptmenü',
  dismiss: 'Schließen',

  error: {
    title: 'Etwas ist schiefgelaufen',
    body: 'Plan Says Run kann diese Seite nicht anzeigen. Schließe die App und öffne sie wieder. Hilft das nicht, kannst du den gespeicherten Plan zurücksetzen. Er wird dann auf diesem Gerät gelöscht.',
    reset: 'Gespeicherten Plan zurücksetzen',
    notReset:
      'Das Zurücksetzen hat nicht geklappt. Es wurde nichts geändert. Schließe Plan Says Run und öffne es wieder.',
  },

  errorOnServer: {
    body: 'Plan Says Run kann diese Seite nicht anzeigen. Lade sie neu, um es erneut zu versuchen.',
    reload: 'Neu laden',
  },

  start: {
    slow: 'Das dauert länger als sonst.',
    failed: 'Plan Says Run konnte nicht starten.',
    tryAgain: 'Erneut versuchen',
  },
};
