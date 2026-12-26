import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { DistanceUnit, IsoDate, Plan, ResolvedZones } from '@plansays/engine';
import type { Theme } from '@plansays/capacitor-watch';
import { LANGUAGE_NAMES } from '@plansays/text';
import type { Text, WatchRefusal } from '@plansays/text';
import { BackLink } from '../components/BackLink';
import { LanguageSheet } from '../components/LanguageSheet';
import { statusRow } from '../components/ServerGroup';
import type { ServerSync } from '../components/ServerGroup';
import { SheetForm } from '../components/SheetForm';
import { UnitControl } from '../components/UnitControl';
import { UnitSheet } from '../components/UnitSheet';
import { Button } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Row } from '../components/ui/Row';
import { Segmented } from '../components/ui/Segmented';
import { SwitchRow } from '../components/ui/Switch';
import { isStopped } from '../lib/calendar/useCalendarSync';
import type { CalendarSwitch } from '../lib/calendar/useCalendarSync';
import { isGarminStopped } from '../lib/intervals/useIntervalsSync';
import type { GarminSync } from '../lib/intervals/useIntervalsSync';
import type { HistoryAccess } from '../lib/import/useHealthHistory';
import type { LanguageChoice } from '../lib/language';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { planCanFollow } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import { useText } from '../lib/text';

const SOURCE = 'https://github.com/akosbeke/plan-says-run';
const THEMES: readonly Theme[] = ['system', 'light', 'dark'];

type WatchRow = { kind: 'switch'; on: boolean } | { kind: 'refused'; reason: WatchRefusal };

function watchRow(watch: WatchState): WatchRow {
  switch (watch.kind) {
    case 'needsPermission':
      return watch.noWatch ? { kind: 'refused', reason: 'noWatch' } : { kind: 'switch', on: false };
    case 'off':
      return { kind: 'switch', on: false };
    case 'denied':
      return { kind: 'refused', reason: 'notAuthorized' };
    case 'noWatch':
      return { kind: 'refused', reason: 'noWatch' };
    case 'idle':
      return { kind: 'switch', on: true };
    case 'synced': {
      const { result } = watch;
      if ('error' in result && result.error === 'notAuthorized')
        return { kind: 'refused', reason: 'notAuthorized' };
      if ('error' in result && result.error === 'unsupported')
        return { kind: 'refused', reason: 'unsupported' };
      // A failed send keeps sync on; Today says why
      return { kind: 'switch', on: true };
    }
  }
}

function WatchSetting({
  watch,
  clearFailed,
  onWatchOn,
  onWatchOff,
}: {
  watch: WatchState;
  clearFailed: boolean;
  onWatchOn(): void;
  onWatchOff(): void;
}) {
  const { watch: words } = useText();
  const row = watchRow(watch);
  const problem = clearFailed ? words.clearFailed : undefined;
  // One row for both, so the place of the reason is there before the reason
  return row.kind === 'switch' ? (
    <SwitchRow
      title={words.title}
      sub={problem}
      live
      on={row.on}
      onChange={row.on ? onWatchOff : onWatchOn}
    />
  ) : (
    <SwitchRow
      title={words.title}
      sub={
        <>
          <span className="row-sub-line">{words.refused[row.reason]}</span>{' '}
          {problem !== undefined && <span className="row-sub-line">{problem}</span>}
        </>
      }
      live
      on={undefined}
      onChange={onWatchOn}
    />
  );
}

function calendarProblem(
  { state, unread, removeFailed, notKept }: CalendarSwitch,
  words: Text['calendar']['row'],
): string | undefined {
  if (removeFailed) return words.notRemoved;
  if (notKept) return words.notSaved;
  // Just readable again, the update is on its way
  if (state === 'unreadable' ? unread : isStopped(state)) return words.notUpdated;
  return undefined;
}

function CalendarRow({ calendar, date }: { calendar: CalendarSwitch; date: IsoDate }) {
  const { calendar: words, shared } = useText();
  return (
    <Row
      title={shared.place.calendar}
      ownWords
      sub={calendarProblem(calendar, words.row)}
      value={calendar.on ? words.row.on : words.row.off}
      href={toHash({ name: 'settingsCalendar' }, date)}
    />
  );
}

function garminProblem(
  { state, removal }: GarminSync,
  words: Text['garmin']['row'],
): string | undefined {
  if (removal === 'offline' || removal === 'failed' || removal === 'left') return words.notRemoved;
  if (removal === 'notKept') return words.notSaved;
  if (state.kind === 'ended' || state.kind === 'failed' || state.kind === 'unreadable') {
    return words.notUpdated;
  }
  return isGarminStopped(state) ? words.notOnWatch : undefined;
}

function GarminRow({ garmin, date }: { garmin: GarminSync; date: IsoDate }) {
  const { garmin: words, shared } = useText();
  return (
    <Row
      title={shared.place.garmin}
      ownWords
      sub={garminProblem(garmin, words.row)}
      value={garmin.name === undefined ? words.row.off : words.row.on}
      href={toHash({ name: 'settingsGarmin' }, date)}
    />
  );
}

function HealthSheet({ access, onClose }: { access: HistoryAccess; onClose(): void }) {
  const { health, shared } = useText();
  const words = health.access;
  return (
    <SheetForm
      title={health.title}
      onClose={onClose}
      actions={
        <Button kind="quiet" onClick={onClose}>
          {shared.done}
        </Button>
      }
    >
      <p className="body">{words.finishedRuns}</p>
      {access === 'asked' && <p className="body">{words.pastRuns}</p>}
      <p className="body">{words.whereToChange}</p>
    </SheetForm>
  );
}

// Not connected without a server or a status to show, as in ServerGroup
function ServerValue({ server }: { server: ServerSync }) {
  const text = useText();
  const { sync, status } = server;
  const hasServer = status?.kind === 'disconnected' || sync?.connection() !== undefined;
  if (status === undefined || !hasServer) return text.settings.noServer;
  const { title, tone } = statusRow(status, new Date(), text);
  return (
    <span className="row-status">
      {tone !== 'off' && <span className="status-dot" data-tone={tone} aria-hidden="true" />}
      {title}
    </span>
  );
}

export type SettingsProps = {
  date: IsoDate;
  native: boolean;
  plan: Plan | undefined;
  today: IsoDate;
  // The sessions of treadmill runs waiting for their speeds
  pendingIds: readonly string[];
  propose: Propose;
  unit: DistanceUnit;
  onUnit(unit: DistanceUnit): void;
  zones: ResolvedZones | undefined;
  watch: WatchState;
  clearFailed: boolean;
  onWatchOn(): void;
  onWatchOff(): void;
  calendar?: CalendarSwitch | undefined; // only on the iPhone
  garmin?: GarminSync | undefined; // only on the iPhone, in a build that can connect
  health: {
    access: HistoryAccess | undefined;
    readBackAsked: boolean | undefined;
    onAllow(): void;
  };
  theme: Theme;
  onTheme(theme: Theme): void;
  language: LanguageChoice;
  onLanguage(language: LanguageChoice): void;
  version: string;
  developer: boolean; // whether there is a developer view
  server: ServerSync;
  demo?: ReactNode; // the browser demo's group
  served?: ReactNode; // the server's group in the web view it serves
};

export function Settings({
  date,
  native,
  plan,
  today,
  pendingIds,
  propose,
  unit,
  onUnit,
  zones,
  watch,
  clearFailed,
  onWatchOn,
  onWatchOff,
  calendar,
  garmin,
  health,
  theme,
  onTheme,
  language,
  onLanguage,
  version,
  developer,
  server,
  demo,
  served,
}: SettingsProps) {
  const { health: healthWords, language: spoken, settings: words, shared } = useText();
  const [healthOpen, setHealthOpen] = useState(false);
  const [unitOpen, setUnitOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const canFollow = useMemo(
    () => plan !== undefined && planCanFollow(plan, unit, today, pendingIds),
    [plan, unit, today, pendingIds],
  );
  const { access, readBackAsked } = health;
  // iOS only says whether Health was asked; the row is left out until that is known
  const showHealth =
    access !== undefined && access !== 'unavailable' && readBackAsked !== undefined;
  return (
    <div className="settings">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'today' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.settings}
      />
      {demo}
      <Group label={words.group.you}>
        <UnitControl
          unit={unit}
          onUnit={(next) => {
            onUnit(next);
            setUnitOpen(plan !== undefined && planCanFollow(plan, next, today, pendingIds));
          }}
        />
        {canFollow && (
          <Row
            title={words.planStillIn[unit === 'mi' ? 'km' : 'mi']}
            value={words.changePlanUnit}
            onClick={() => setUnitOpen(true)}
          />
        )}
        <Row
          title={words.zonesRow.title}
          ownWords
          sub={zones && words.zonesRow.from[zones.maxHrFrom]}
          value={zones ? words.zonesRow.max(zones.maxHr) : words.zonesRow.notSet}
          href={toHash({ name: 'zones' }, date)}
        />
      </Group>
      {native && (
        <Group label={words.group.watchAndHealth}>
          <WatchSetting
            watch={watch}
            clearFailed={clearFailed}
            onWatchOn={onWatchOn}
            onWatchOff={onWatchOff}
          />
          {showHealth && (
            <Row
              title={healthWords.title}
              ownWords
              value={readBackAsked ? healthWords.access.asked : healthWords.access.allow}
              onClick={readBackAsked ? () => setHealthOpen(true) : health.onAllow}
            />
          )}
          {garmin && <GarminRow garmin={garmin} date={date} />}
          {calendar && <CalendarRow calendar={calendar} date={date} />}
        </Group>
      )}
      {native && (
        <Group>
          <Row
            title={shared.place.server}
            ownWords
            value={<ServerValue server={server} />}
            href={toHash({ name: 'settingsServer' }, date)}
          />
        </Group>
      )}
      {served}
      <Group label={words.group.appearance}>
        <Row
          title={words.theme.label}
          ownWords
          end={
            <Segmented
              label={words.theme.label}
              options={THEMES.map((value) => ({ value, label: words.theme.option[value] }))}
              value={theme}
              onChange={onTheme}
            />
          }
        />
        <Row
          title={words.language.label}
          ownWords
          sub={
            language === 'device' ? <span lang={spoken}>{LANGUAGE_NAMES[spoken]}</span> : undefined
          }
          value={
            language === 'device' ? (
              words.language.sameAs[native ? 'iPhone' : 'browser']
            ) : (
              <span lang={language}>{LANGUAGE_NAMES[language]}</span>
            )
          }
          onClick={() => setLanguageOpen(true)}
        />
      </Group>
      <Group>
        <Row title={shared.place.data} ownWords href={toHash({ name: 'settingsData' }, date)} />
      </Group>
      <Group label={words.group.about}>
        <Row
          title={words.source.title}
          ownWords
          value={words.source.licence}
          href={SOURCE}
          external
        />
        {developer && (
          <Row
            title={shared.place.developer}
            ownWords
            href={toHash({ name: 'settingsDeveloper' }, date)}
          />
        )}
      </Group>
      <p className="settings-footer">{words.footer(version)}</p>
      {unitOpen && canFollow && plan !== undefined && (
        <UnitSheet
          plan={plan}
          unit={unit}
          today={today}
          pendingIds={pendingIds}
          propose={propose}
          onClose={() => setUnitOpen(false)}
        />
      )}
      {languageOpen && (
        <LanguageSheet
          native={native}
          choice={language}
          onChange={onLanguage}
          onClose={() => setLanguageOpen(false)}
        />
      )}
      {healthOpen && access !== undefined && (
        <HealthSheet access={access} onClose={() => setHealthOpen(false)} />
      )}
    </div>
  );
}
