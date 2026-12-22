import { useMemo, useState } from 'react';
import type { DistanceUnit, IsoDate, Plan, ResolvedZones } from '@openrun/engine';
import type { Theme } from '@openrun/capacitor-watch';
import { BackLink } from '../components/BackLink';
import { statusRow } from '../components/ServerGroup';
import type { ServerSync } from '../components/ServerGroup';
import { SheetForm } from '../components/SheetForm';
import { UnitControl } from '../components/UnitControl';
import { UnitSheet } from '../components/UnitSheet';
import { UNSUPPORTED } from '../components/WatchStatus';
import { Button } from '../components/ui/Button';
import { Group } from '../components/ui/Group';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Row } from '../components/ui/Row';
import { Segmented } from '../components/ui/Segmented';
import { SwitchRow } from '../components/ui/Switch';
import type { HistoryAccess } from '../lib/import/useHealthHistory';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { planCanFollow } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';
import { useText } from '../lib/text';

const WATCH_TITLE = 'Workouts on your Watch';
const WATCH_DENIED =
  "openRun isn't allowed to add workouts to your watch. Allow it in the Watch app: Apps › Workout › Connected Apps.";
const NO_WATCH = 'No Apple Watch is paired with this iPhone.';
const CLEAR_FAILED = "Couldn't remove workouts from your watch. openRun will try again.";
const HEALTH_TITLE = 'Apple Health';
const SOURCE = 'https://github.com/akosbeke/openRun';
const THEMES: readonly { value: Theme; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

type WatchRow = { kind: 'switch'; on: boolean } | { kind: 'refused'; reason: string };

function watchRow(watch: WatchState): WatchRow {
  switch (watch.kind) {
    case 'needsPermission':
      return watch.noWatch ? { kind: 'refused', reason: NO_WATCH } : { kind: 'switch', on: false };
    case 'off':
      return { kind: 'switch', on: false };
    case 'denied':
      return { kind: 'refused', reason: WATCH_DENIED };
    case 'noWatch':
      return { kind: 'refused', reason: NO_WATCH };
    case 'idle':
      return { kind: 'switch', on: true };
    case 'synced': {
      const { result } = watch;
      if ('error' in result && result.error === 'notAuthorized')
        return { kind: 'refused', reason: WATCH_DENIED };
      if ('error' in result && result.error === 'unsupported')
        return { kind: 'refused', reason: UNSUPPORTED };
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
  const row = watchRow(watch);
  const problem = clearFailed ? CLEAR_FAILED : undefined;
  return row.kind === 'switch' ? (
    <SwitchRow
      title={WATCH_TITLE}
      sub={problem}
      on={row.on}
      onChange={row.on ? onWatchOff : onWatchOn}
    />
  ) : (
    <Row
      title={WATCH_TITLE}
      sub={
        <>
          <span className="row-sub-line">{row.reason}</span>{' '}
          {problem !== undefined && <span className="row-sub-line">{problem}</span>}
        </>
      }
    />
  );
}

function HealthSheet({ access, onClose }: { access: HistoryAccess; onClose(): void }) {
  const { shared } = useText();
  return (
    <SheetForm
      title={HEALTH_TITLE}
      onClose={onClose}
      actions={
        <Button kind="quiet" onClick={onClose}>
          {shared.done}
        </Button>
      }
    >
      <p className="body">
        openRun reads your finished runs from Apple Health to log them in your plan.
      </p>
      {access === 'asked' && <p className="body">It also reads your past runs for Activity.</p>}
      <p className="body">
        iOS doesn't tell apps whether you allowed this. To check or change it, go to iOS Settings ›
        Apps › Health › Data Access & Devices › openRun.
      </p>
    </SheetForm>
  );
}

// Not connected without a server or a status to show, as in ServerGroup
function ServerValue({ server }: { server: ServerSync }) {
  const text = useText();
  const { sync, status } = server;
  const hasServer = status?.kind === 'disconnected' || sync?.connection() !== undefined;
  if (status === undefined || !hasServer) return 'Not connected';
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
  health: {
    access: HistoryAccess | undefined;
    readBackAsked: boolean | undefined;
    onAllow(): void;
  };
  theme: Theme;
  onTheme(theme: Theme): void;
  version: string;
  server: ServerSync;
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
  health,
  theme,
  onTheme,
  version,
  server,
}: SettingsProps) {
  const { shared } = useText();
  const [healthOpen, setHealthOpen] = useState(false);
  const [unitOpen, setUnitOpen] = useState(false);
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
      <Group label="You">
        <UnitControl
          unit={unit}
          onUnit={(next) => {
            onUnit(next);
            setUnitOpen(plan !== undefined && planCanFollow(plan, next, today, pendingIds));
          }}
        />
        {canFollow && (
          <Row
            title={`Your plan is still in ${unit === 'mi' ? 'km' : 'miles'}`}
            value="Change"
            onClick={() => setUnitOpen(true)}
          />
        )}
        <Row
          title="Heart rate zones"
          sub={zones && (zones.maxHrFrom === 'set' ? 'Set by you' : 'From your age')}
          value={zones ? `Max ${zones.maxHr}` : 'Not set'}
          href={toHash({ name: 'zones' }, date)}
        />
      </Group>
      {native && (
        <Group label="Watch and Health">
          <WatchSetting
            watch={watch}
            clearFailed={clearFailed}
            onWatchOn={onWatchOn}
            onWatchOff={onWatchOff}
          />
          {showHealth && (
            <Row
              title={HEALTH_TITLE}
              value={readBackAsked ? 'Asked' : 'Allow'}
              onClick={readBackAsked ? () => setHealthOpen(true) : health.onAllow}
            />
          )}
        </Group>
      )}
      {native && (
        <Group>
          <Row
            title={shared.place.server}
            value={<ServerValue server={server} />}
            href={toHash({ name: 'settingsServer' }, date)}
          />
        </Group>
      )}
      <Group label="Appearance">
        <Row
          title="Theme"
          end={<Segmented label="Theme" options={THEMES} value={theme} onChange={onTheme} />}
        />
      </Group>
      <Group>
        <Row title={shared.place.data} href={toHash({ name: 'settingsData' }, date)} />
      </Group>
      <Group label="About">
        <Row title="Source code and licence" value="MPL-2.0" href={SOURCE} external />
      </Group>
      <p className="settings-footer">openRun {version} · open source · no tracking</p>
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
      {healthOpen && access !== undefined && (
        <HealthSheet access={access} onClose={() => setHealthOpen(false)} />
      )}
    </div>
  );
}
