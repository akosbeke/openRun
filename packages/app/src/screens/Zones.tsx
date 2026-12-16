import { useState } from 'react';
import {
  InvalidRequestError,
  MAX_HR_AGE_BASE,
  MAX_HR_RANGE,
  ZONE_LIMIT_RANGE,
  resolveZones,
  setBirthDate,
  setMaxHr,
  setZoneLimits,
} from '@openrun/engine';
import type { HrSetting, IsoDate, ZoneLimits } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { toHash } from '../lib/route';

const SAVE_FAILED = "Couldn't save on this device.";

const MESSAGES: Record<string, string> = {
  'hr.limits': 'Each zone has to end above the one before.',
  hr: 'Zone 4 has to end below your max heart rate.',
  'hr.maxHr': `Max heart rate has to be between ${MAX_HR_RANGE.min} and ${MAX_HR_RANGE.max}.`,
  'hr.birthDate': 'Check the birth date.',
};
const LIMIT_RANGE = `Use a number between ${ZONE_LIMIT_RANGE.min} and ${ZONE_LIMIT_RANGE.max}.`;

const messageOf = (e: InvalidRequestError) =>
  /^hr\.limits\[\d\]$/.test(e.field) ? LIMIT_RANGE : (MESSAGES[e.field] ?? e.message);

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
  const [error, setError] = useState<string>();
  const zones = resolveZones(setting, healthBirthDate, today);

  // Reports whether the edit was saved
  const change = (edit: () => HrSetting): boolean => {
    let next: HrSetting;
    try {
      next = edit();
    } catch (e) {
      if (!(e instanceof InvalidRequestError)) throw e;
      setError(messageOf(e));
      return false;
    }
    const saved = onSave(next);
    setError(saved ? undefined : SAVE_FAILED);
    return saved;
  };

  const typedMax = (text: string) => {
    const value = text.trim();
    if (value === '') return;
    change(() => setMaxHr(setting, /^\d+$/.test(value) ? Number(value) : Number.NaN));
  };

  return (
    <div className="workout zones">
      <header className="workout-header">
        <BackLink href={toHash({ name: 'activity' }, date)} label="Activity" />
      </header>
      <h1 className="display">Heart rate zones</h1>
      {zones === undefined ? (
        <div className="setup-fields">
          <p className="body">
            Zones come from your max heart rate. Give your birth date and openRun estimates it, or
            enter the max you know.
          </p>
          <label className="setup-field">
            <span className="label">Birth date</span>
            <input
              className="setup-input"
              type="date"
              onChange={(e) => {
                const value = e.currentTarget.value;
                if (value !== '') change(() => setBirthDate(setting, value, today));
              }}
            />
          </label>
          <span className="zones-or">or</span>
          <label className="setup-field">
            <span className="label">Max heart rate</span>
            <input
              className="setup-input setup-input-num"
              type="text"
              inputMode="numeric"
              placeholder="bpm"
              onBlur={(e) => typedMax(e.currentTarget.value)}
            />
          </label>
          <p className="setup-hint">
            Stays on this phone. Used only to split your runs into zones.
          </p>
        </div>
      ) : (
        <>
          <div className="zones-max">
            <p className="label">Max heart rate</p>
            <div className="zones-max-row">
              <output className="zones-max-value" aria-label="Max heart rate">
                {zones.maxHr}
              </output>
              <span className="zones-unit">bpm</span>
              <div className="zones-step">
                <button
                  type="button"
                  aria-label="Lower max heart rate"
                  disabled={zones.maxHr <= MAX_HR_RANGE.min}
                  onClick={() => change(() => setMaxHr(setting, zones.maxHr - 1))}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label="Raise max heart rate"
                  disabled={zones.maxHr >= MAX_HR_RANGE.max}
                  onClick={() => change(() => setMaxHr(setting, zones.maxHr + 1))}
                >
                  +
                </button>
              </div>
            </div>
            <p className="setup-hint">
              {zones.maxHrFrom === 'set'
                ? 'Set by you.'
                : `From your age (${MAX_HR_AGE_BASE - zones.maxHr})${setting.birthDate === undefined ? ', birth date from Health' : ''}.`}
            </p>
          </div>
          <table className="zones-table">
            <thead>
              <tr>
                <th scope="col">Zone</th>
                <th scope="col">Range</th>
                <th scope="col">Up to</th>
              </tr>
            </thead>
            <tbody>
              {ranges(zones.limits).map((range, i) => (
                <tr key={i}>
                  <th scope="row">
                    <span className="zones-tick" style={{ background: `var(--effort-${i + 1})` }} />
                    Zone {i + 1}
                  </th>
                  <td className="zones-range">{range}</td>
                  <td>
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
                          if (!change(() => setZoneLimits(setting, [a, b, c, d] as ZoneLimits))) {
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
          <p className="setup-hint">
            Zones follow your max heart rate. Change a limit to fit your own; changing max heart
            rate sets them back.
          </p>
          {(setting.maxHr !== undefined || setting.limits !== undefined) && (
            <button
              type="button"
              className="today-link"
              onClick={() => change(() => setMaxHr(setting, undefined))}
            >
              {(setting.birthDate ?? healthBirthDate) === undefined
                ? 'Clear your max heart rate'
                : 'Back to the default from your age'}
            </button>
          )}
        </>
      )}
      {error !== undefined && (
        <p role="alert" className="setup-hint">
          {error}
        </p>
      )}
    </div>
  );
}
