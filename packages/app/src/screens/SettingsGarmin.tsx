import { useEffect, useState } from 'react';
import type { IsoDate } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { BackLink } from '../components/BackLink';
import { SheetForm } from '../components/SheetForm';
import { Button } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Row } from '../components/ui/Row';
import { garminRemovalText } from '../lib/intervals/removalText';
import type { GarminState, GarminSync } from '../lib/intervals/useIntervalsSync';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

const INTERVALS_SETTINGS = 'https://intervals.icu/settings';
// Where Garmin, COROS and Suunto are linked
const INTERVALS_CONNECTIONS = `${INTERVALS_SETTINGS}/connections`;

type Status = {
  title: string;
  sub?: string;
  tone?: 'good' | 'warn' | 'off';
  // settings, connections: those of intervals.icu
  action?: 'connect' | 'settings' | 'connections';
};

// The most pressing of what is wrong
function statusOf(state: GarminState, words: Text['garmin']): Status {
  switch (state.kind) {
    case 'off':
    case 'updating':
      return { title: words.updating };
    case 'ended':
      return { ...words.ended, tone: 'off', action: 'connect' };
    case 'offline':
    case 'failed':
    case 'unreadable':
      return { ...words[state.kind], tone: 'warn' };
    case 'on': {
      const { watch, refused, unsent, noThreshold, sent, checking } = state;
      if (watch === 'none') return { ...words.noWatch, tone: 'warn', action: 'connections' };
      if (watch === 'uploadOff') return { ...words.uploadOff, tone: 'warn', action: 'connections' };
      if (refused > 0) return { ...words.refused(refused), tone: 'warn' };
      if (unsent > 0) return { ...words.unsent(unsent), tone: 'warn' };
      if (noThreshold) return { ...words.noThreshold, tone: 'warn', action: 'settings' };
      if (watch === 'unknown') return { title: words.sent(sent), sub: words.unknown, tone: 'warn' };
      if (checking && sent > 0) return { title: words.sent(sent), sub: words.checking };
      return { title: words.upToDate, sub: words.sent(sent), tone: 'good' };
    }
  }
}

function DisconnectSheet({ garmin, onClose }: { garmin: GarminSync; onClose(): void }) {
  const { garmin: words, shared } = useText();
  const ended = garmin.state.kind === 'ended';
  const disconnect = () => {
    garmin.disconnect();
    onClose();
  };
  return (
    <SheetForm
      title={words.disconnect.title}
      onClose={onClose}
      actions={
        <>
          {ended && (
            <Button
              onClick={() => {
                onClose();
                void garmin.connect();
              }}
            >
              {words.connectAgain}
            </Button>
          )}
          <Button {...(ended && { kind: 'quiet' as const })} onClick={disconnect}>
            {ended ? words.disconnect.anyway : words.disconnect.action}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      <p className="sheet-note">{ended ? words.disconnect.ended : words.disconnect.note}</p>
    </SheetForm>
  );
}

function Connected({ garmin, name }: { garmin: GarminSync; name: string }) {
  const { garmin: words } = useText();
  const [leaving, setLeaving] = useState(false);
  const { title, sub, tone, action } = statusOf(garmin.state, words);
  const said = [
    garmin.problem && words.problem[garmin.problem],
    garminRemovalText(garmin.removal, words),
    words.note,
  ].filter((note) => note !== undefined);
  return (
    <>
      <Group note={said.join(' ')} noteLive>
        <Row title={words.service} sub={name === '' ? words.connected : words.connectedAs(name)} />
        <Row
          title={title}
          ownWords
          sub={sub}
          end={
            <>
              {tone !== undefined && (
                <span className="status-dot" data-tone={tone} aria-hidden="true" />
              )}
              {action === 'connect' && (
                <Button
                  kind="quiet"
                  disabled={garmin.connecting}
                  onClick={() => void garmin.connect()}
                >
                  {garmin.connecting ? words.connecting : words.connectAgain}
                </Button>
              )}
            </>
          }
        />
        {(action === 'settings' || action === 'connections') && (
          <Row
            title={words.openSettings}
            href={action === 'settings' ? INTERVALS_SETTINGS : INTERVALS_CONNECTIONS}
            external
          />
        )}
        <Row
          title={words.disconnect.action}
          disabled={garmin.connecting}
          onClick={() => setLeaving(true)}
        />
      </Group>
      {leaving && <DisconnectSheet garmin={garmin} onClose={() => setLeaving(false)} />}
    </>
  );
}

function NotConnected({ garmin }: { garmin: GarminSync }) {
  const { garmin: words } = useText();
  const { removal, problem, connecting } = garmin;
  const said = [garminRemovalText(removal, words), problem && words.problem[problem]].filter(
    (note) => note !== undefined,
  );
  return (
    <Group note={said.length > 0 ? said.join(' ') : words.offer} noteLive>
      <Row {...words.steps.link} href={INTERVALS_CONNECTIONS} external />
      <Row
        {...(connecting ? { title: words.connecting } : words.steps.connect)}
        disabled={connecting}
        onClick={() => void garmin.connect()}
      />
    </Group>
  );
}

export function SettingsGarmin({ date, garmin }: { date: IsoDate; garmin: GarminSync }) {
  const { shared } = useText();
  const { check } = garmin;
  useEffect(() => check(), [check]);
  return (
    <div className="settings">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'settings' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.garmin}
      />
      {garmin.name === undefined ? (
        <NotConnected garmin={garmin} />
      ) : (
        <Connected garmin={garmin} name={garmin.name} />
      )}
    </div>
  );
}
