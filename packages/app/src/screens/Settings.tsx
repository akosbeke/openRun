import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { DistanceUnit, IsoDate, Plan, ResolvedZones } from '@openrun/engine';
import type { Theme } from '@openrun/capacitor-watch';
import { Sheet } from '../components/Sheet';
import { UnitControl } from '../components/UnitControl';
import { UnitSheet } from '../components/UnitSheet';
import { UNSUPPORTED } from '../components/WatchStatus';
import type { HistoryAccess } from '../lib/import/useHealthHistory';
import type { Propose } from '../lib/planStore';
import { toHash } from '../lib/route';
import { planCanFollow } from '../lib/unit';
import type { WatchState } from '../lib/watch/sync';

const WATCH_TITLE = 'Workouts on your Watch';
const WATCH_DENIED =
  "openRun isn't allowed to add workouts to your watch. Allow it in the Watch app: Apps › Workout › Connected Apps.";
const CLEAR_FAILED = "Couldn't remove workouts from your watch. openRun will try again.";
const HEALTH_TITLE = 'Apple Health';
const SOURCE = 'https://github.com/akosbeke/openRun';
const THEMES: readonly { theme: Theme; label: string }[] = [
  { theme: 'system', label: 'System' },
  { theme: 'light', label: 'Light' },
  { theme: 'dark', label: 'Dark' },
];

const Chevron = () => (
  <svg
    className="settings-chevron"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    aria-hidden="true"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);

// The space keeps title and value apart in the accessible name; flex layout hides it
const RowText = ({ title, value }: { title: string; value: string }) => (
  <>
    <span className="settings-title">{title}</span> <span className="settings-value">{value}</span>
  </>
);

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="settings-group">
    <h2 className="settings-label">{label}</h2>
    {children}
  </section>
);

function zonesValue(zones: ResolvedZones | undefined): string {
  if (zones === undefined) return 'Not set';
  return `Max ${zones.maxHr} · ${zones.maxHrFrom === 'set' ? 'set by you' : 'by age'}`;
}

type WatchRow = { kind: 'switch'; on: boolean } | { kind: 'denied' } | { kind: 'unsupported' };

function watchRow(watch: WatchState): WatchRow {
  switch (watch.kind) {
    case 'off':
    case 'needsPermission':
      return { kind: 'switch', on: false };
    case 'denied':
      return { kind: 'denied' };
    case 'idle':
      return { kind: 'switch', on: true };
    case 'synced': {
      const { result } = watch;
      if ('error' in result && result.error === 'notAuthorized') return { kind: 'denied' };
      if ('error' in result && result.error === 'unsupported') return { kind: 'unsupported' };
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
  return (
    <div className="settings-item">
      {row.kind === 'switch' ? (
        <label className="settings-row">
          <span className="settings-title">{WATCH_TITLE}</span>
          <input
            className="settings-switch"
            type="checkbox"
            role="switch"
            checked={row.on}
            onChange={() => (row.on ? onWatchOff() : onWatchOn())}
          />
        </label>
      ) : (
        <div className="settings-row">
          <span className="settings-title">{WATCH_TITLE}</span>
        </div>
      )}
      {row.kind === 'denied' && <p className="settings-note body">{WATCH_DENIED}</p>}
      {row.kind === 'unsupported' && <p className="settings-note body">{UNSUPPORTED}</p>}
      {clearFailed && <p className="settings-note body">{CLEAR_FAILED}</p>}
    </div>
  );
}

function HealthSheet({ access, onClose }: { access: HistoryAccess; onClose(): void }) {
  return (
    <Sheet title={HEALTH_TITLE} onClose={onClose}>
      <div className="race-time">
        <h2 className="adjust-title">{HEALTH_TITLE}</h2>
        <p className="body">
          openRun reads your finished runs from Apple Health to log them in your plan.
        </p>
        {access === 'asked' && <p className="body">It also reads your past runs for Progress.</p>}
        <p className="body">
          iOS doesn't tell apps whether you allowed this. To check or change it, go to iOS Settings
          › Apps › Health › Data Access & Devices › openRun.
        </p>
        <div className="preview-actions">
          <button type="button" className="preview-cancel" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export type SettingsProps = {
  date: IsoDate;
  native: boolean;
  plan: Plan;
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
}: SettingsProps) {
  const [healthOpen, setHealthOpen] = useState(false);
  const [unitOpen, setUnitOpen] = useState(false);
  const canFollow = useMemo(
    () => planCanFollow(plan, unit, today, pendingIds),
    [plan, unit, today, pendingIds],
  );
  const { access, readBackAsked } = health;
  // iOS only says whether Health was asked; the row is left out until that is known
  const showHealth =
    access !== undefined && access !== 'unavailable' && readBackAsked !== undefined;
  return (
    <div className="workout settings">
      <header className="workout-header">
        <a className="workout-back" href={toHash({ name: 'today' }, date)}>
          Today
        </a>
      </header>
      <h1 className="display">Settings</h1>
      <Group label="You">
        <UnitControl
          unit={unit}
          onUnit={(next) => {
            onUnit(next);
            setUnitOpen(planCanFollow(plan, next, today, pendingIds));
          }}
        />
        {canFollow && (
          <button type="button" className="settings-row" onClick={() => setUnitOpen(true)}>
            Your plan is still in {unit === 'mi' ? 'km' : 'miles'} · Change
          </button>
        )}
        <a className="settings-row" href={toHash({ name: 'zones' }, date)}>
          <RowText title="Heart rate zones" value={zonesValue(zones)} />
          <Chevron />
        </a>
      </Group>
      {native && (
        <Group label="Watch & Health">
          <WatchSetting
            watch={watch}
            clearFailed={clearFailed}
            onWatchOn={onWatchOn}
            onWatchOff={onWatchOff}
          />
          {showHealth &&
            (readBackAsked ? (
              <button type="button" className="settings-row" onClick={() => setHealthOpen(true)}>
                <RowText title={HEALTH_TITLE} value="Asked" />
                <Chevron />
              </button>
            ) : (
              <button type="button" className="settings-row" onClick={health.onAllow}>
                <RowText title={HEALTH_TITLE} value="Allow" />
              </button>
            ))}
        </Group>
      )}
      <Group label="Appearance">
        <div className="settings-row">
          <span className="settings-title" id="settings-theme">
            Theme
          </span>
          <div className="segmented" role="radiogroup" aria-labelledby="settings-theme">
            {THEMES.map((t) => (
              <label key={t.theme}>
                <input
                  type="radio"
                  name="theme"
                  value={t.theme}
                  checked={theme === t.theme}
                  onChange={() => onTheme(t.theme)}
                />
                {t.label}
              </label>
            ))}
          </div>
        </div>
      </Group>
      <Group label="About">
        <a className="settings-row" href={SOURCE} target="_blank" rel="noreferrer">
          <RowText title="Source code and licence" value="MPL-2.0" />
          <Chevron />
        </a>
      </Group>
      <p className="settings-footer">openRun {version} · open source · no tracking</p>
      {unitOpen && canFollow && (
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
