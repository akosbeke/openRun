import { useState } from 'react';
import {
  DEFAULT_REST_HR,
  InvalidRequestError,
  MAX_HR_AGE_BASE,
  MAX_HR_RANGE,
  REST_HR_RANGE,
  ZONE_LIMIT_RANGE,
  resolveZones,
  setBirthDate,
  setMaxHr,
  setRestHr,
  setZoneLimits,
} from '@openrun/engine';
import type { HrSetting, IsoDate, ZoneLimits } from '@openrun/engine';
import { BackToActivity } from '../components/BackToActivity';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';

const SAVE_FAILED = "Couldn't save on this device.";

const MESSAGES: Record<string, string> = {
  'hr.limits': 'Each zone has to end above the one before.',
  hr: 'Zone 4 has to end below your max heart rate.',
  'hr.maxHr': `Max heart rate has to be between ${MAX_HR_RANGE.min} and ${MAX_HR_RANGE.max}.`,
  'hr.restHr': `Resting heart rate has to be between ${REST_HR_RANGE.min} and ${REST_HR_RANGE.max}.`,
  'hr.birthDate': 'Check the birth date.',
};
const LIMIT_RANGE = `Use a number between ${ZONE_LIMIT_RANGE.min} and ${ZONE_LIMIT_RANGE.max}.`;

const messageOf = (e: InvalidRequestError) =>
  /^hr\.limits\[\d\]$/.test(e.field) ? LIMIT_RANGE : (MESSAGES[e.field] ?? e.message);

// The control that caused an error, which stands under it
type ErrorPlace = 'birthDate' | 'typedMax' | 'max' | 'rest' | 'limits';

function ranges(limits: ZoneLimits): string[] {
  return [
    `up to ${limits[0]}`,
    `${limits[0] + 1}–${limits[1]}`,
    `${limits[1] + 1}–${limits[2]}`,
    `${limits[2] + 1}–${limits[3]}`,
    `${limits[3] + 1} and up`,
  ];
}

export function Zones({
  setting,
  healthBirthDate,
  today,
  onSave,
  date,
}: {
  setting: HrSetting;
  healthBirthDate: IsoDate | undefined;
  today: IsoDate;
  // Reports whether the setting was saved
  onSave: (setting: HrSetting) => boolean;
  date: IsoDate;
}) {
  const [error, setError] = useState<{ text: string; at: ErrorPlace }>();
  const zones = resolveZones(setting, healthBirthDate, today);
  const restHr = setting.restHr ?? DEFAULT_REST_HR;

  // Reports whether the edit was saved
  const change = (at: ErrorPlace, edit: () => HrSetting): boolean => {
    let next: HrSetting;
    try {
      next = edit();
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      setError({ text: messageOf(e), at });
      return false;
    }
    const saved = onSave(next);
    setError(saved ? undefined : { text: SAVE_FAILED, at });
    return saved;
  };

  const typedMax = (text: string) => {
    const value = text.trim();
    if (value === '') return;
    change('typedMax', () => setMaxHr(setting, /^\d+$/.test(value) ? Number(value) : Number.NaN));
  };

  // A failed save can still switch between the fields and the zones, and the control that caused it
  // goes: its error then stands at the max heart rate
  const place = (at: ErrorPlace): ErrorPlace => {
    if (zones === undefined) return at === 'birthDate' ? at : 'typedMax';
    return at === 'limits' || at === 'rest' ? at : 'max';
  };
  const errorAt = (at: ErrorPlace) =>
    error !== undefined &&
    place(error.at) === at && (
      <p role="alert" className="activity-error">
        {error.text}
      </p>
    );

  return (
    <div className="activity">
      <PageHeader back={<BackToActivity date={date} />} title="Heart rate zones" />
      {zones === undefined ? (
        <div className="setup-fields">
          <p className="body">
            Zones come from your max heart rate. Give your birth date and openRun estimates it, or
            enter the max you know.
          </p>
          <label className="setup-field">
            <span className="setup-label">Birth date</span>
            <input
              className="setup-input"
              type="date"
              onChange={(e) => {
                const value = e.currentTarget.value;
                if (value !== '') change('birthDate', () => setBirthDate(setting, value, today));
              }}
            />
          </label>
          {errorAt('birthDate')}
          <span className="zones-or">or</span>
          <label className="setup-field">
            <span className="setup-label">Max heart rate</span>
            <input
              className="setup-input setup-input-num"
              type="text"
              inputMode="numeric"
              placeholder="bpm"
              onBlur={(e) => typedMax(e.currentTarget.value)}
            />
          </label>
          {errorAt('typedMax')}
          <p className="setup-hint">
            Stays on this phone. Used to split your runs into zones and to measure your activities.
          </p>
        </div>
      ) : (
        <>
          <Panel title="Max heart rate" label="Max heart rate">
            <div className="zones-max">
              <output className="zones-max-value" aria-label="Max heart rate">
                {zones.maxHr}
              </output>
              <span className="zones-unit">bpm</span>
              <div className="stepper">
                <button
                  type="button"
                  aria-label="Lower max heart rate"
                  disabled={zones.maxHr <= MAX_HR_RANGE.min}
                  onClick={() => change('max', () => setMaxHr(setting, zones.maxHr - 1))}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label="Raise max heart rate"
                  disabled={zones.maxHr >= MAX_HR_RANGE.max}
                  onClick={() => change('max', () => setMaxHr(setting, zones.maxHr + 1))}
                >
                  +
                </button>
              </div>
            </div>
            <p className="activity-note">
              {zones.maxHrFrom === 'set'
                ? 'Set by you.'
                : `From your age (${MAX_HR_AGE_BASE - zones.maxHr})${setting.birthDate === undefined ? ', birth date from Health' : ''}.`}
            </p>
            {errorAt('max')}
          </Panel>
          <Panel title="Resting heart rate" label="Resting heart rate">
            <div className="zones-max">
              <output className="zones-max-value" aria-label="Resting heart rate">
                {restHr}
              </output>
              <span className="zones-unit">bpm</span>
              <div className="stepper">
                <button
                  type="button"
                  aria-label="Lower resting heart rate"
                  disabled={restHr <= REST_HR_RANGE.min}
                  onClick={() => change('rest', () => setRestHr(setting, restHr - 1))}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label="Raise resting heart rate"
                  disabled={restHr >= REST_HR_RANGE.max}
                  onClick={() => change('rest', () => setRestHr(setting, restHr + 1))}
                >
                  +
                </button>
              </div>
            </div>
            <p className="activity-note">
              {setting.restHr === undefined
                ? `Not set, so ${DEFAULT_REST_HR} is used.`
                : 'Set by you.'}
            </p>
            {setting.restHr !== undefined && (
              <Button
                kind="quiet"
                onClick={() => change('rest', () => setRestHr(setting, undefined))}
              >
                Back to the default
              </Button>
            )}
            {errorAt('rest')}
          </Panel>
          <Panel label="Zones">
            {/* The roles stay when the styles lay its rows out in two lines, for large text */}
            <table className="table zones-table" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Zone
                  </th>
                  <th scope="col" role="columnheader">
                    Range
                  </th>
                  <th scope="col" role="columnheader">
                    Up to
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {ranges(zones.limits).map((range, i) => (
                  <tr key={i} role="row">
                    <th scope="row" role="rowheader">
                      <span
                        className="zones-tick"
                        style={{ background: `var(--effort-${i + 1})` }}
                      />
                      Zone {i + 1}
                    </th>
                    <td className="table-faint" role="cell">
                      {range}
                    </td>
                    <td role="cell">
                      {i < 4 && (
                        <input
                          key={zones.limits[i]}
                          className="zones-limit"
                          type="text"
                          inputMode="numeric"
                          aria-label={`Zone ${i + 1} up to`}
                          defaultValue={zones.limits[i]}
                          onBlur={(e) => {
                            const input = e.currentTarget;
                            const current = String(zones.limits[i]);
                            const text = input.value.trim();
                            if (text === current) return;
                            const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
                            const [a, b, c, d] = zones.limits.map((l, j) => (j === i ? value : l));
                            // A rejected edit restores the field's last value.
                            if (
                              !change('limits', () =>
                                setZoneLimits(setting, [a, b, c, d] as ZoneLimits),
                              )
                            ) {
                              input.value = current;
                            }
                          }}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {errorAt('limits')}
          </Panel>
          <p className="activity-note">
            Zones follow your max heart rate. Change a limit to fit your own; changing max heart
            rate sets them back.
          </p>
          {(setting.maxHr !== undefined || setting.limits !== undefined) && (
            <Button kind="quiet" onClick={() => change('max', () => setMaxHr(setting, undefined))}>
              {(setting.birthDate ?? healthBirthDate) === undefined
                ? 'Clear your max heart rate'
                : 'Back to the default from your age'}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
