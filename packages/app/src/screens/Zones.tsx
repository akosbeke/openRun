import { useState } from 'react';
import {
  DEFAULT_REST_HR,
  MAX_HR_AGE_BASE,
  MAX_HR_RANGE,
  REST_HR_RANGE,
  resolveZones,
  setBirthDate,
  setMaxHr,
  setRestHr,
  setZoneLimits,
} from '@plansays/engine';
import type { HrSetting, IsoDate, ZoneLimits } from '@plansays/engine';
import { BackToActivity } from '../components/BackToActivity';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { useProblem } from '../lib/problemMessage';
import { useText } from '../lib/text';

// The control that caused an error, which stands under it
type ErrorPlace = 'birthDate' | 'typedMax' | 'max' | 'rest' | 'limits';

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
  const words = useText().settings.zones;
  const { maxHr, restHr: rest } = words;
  const [problem, setProblem] = useProblem();
  const [error, setError] = useState<{ at: ErrorPlace; unsaved: boolean }>();
  const zones = resolveZones(setting, healthBirthDate, today);
  const restHr = setting.restHr ?? DEFAULT_REST_HR;

  // Reports whether the edit was saved
  const change = (at: ErrorPlace, edit: () => HrSetting): boolean => {
    let next: HrSetting;
    try {
      next = edit();
    } catch (e) {
      setProblem(e, ({ settings }) => ({ general: settings.zones.notSaved }));
      setError({ at, unsaved: false });
      return false;
    }
    const saved = onSave(next);
    setError(saved ? undefined : { at, unsaved: true });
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
        {error.unsaved ? words.saveFailed : problem}
      </p>
    );

  return (
    <div className="activity">
      <PageHeader back={<BackToActivity date={date} />} title={words.title} />
      {zones === undefined ? (
        <div className="setup-fields">
          <p className="body">{words.intro}</p>
          <label className="setup-field">
            <span className="setup-label">{words.birthDate}</span>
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
          <span className="zones-or">{words.or}</span>
          <label className="setup-field">
            <span className="setup-label">{maxHr.label}</span>
            <input
              className="setup-input setup-input-num"
              type="text"
              inputMode="numeric"
              placeholder={words.unit}
              onBlur={(e) => typedMax(e.currentTarget.value)}
            />
          </label>
          {errorAt('typedMax')}
          <p className="setup-hint">{__SERVED__ ? words.useOnServer : words.use}</p>
        </div>
      ) : (
        <>
          <Panel title={maxHr.label} label={maxHr.label}>
            <div className="zones-max">
              <output className="zones-max-value" aria-label={maxHr.label}>
                {zones.maxHr}
              </output>
              <span className="zones-unit">{words.unit}</span>
              <div className="stepper">
                <button
                  type="button"
                  aria-label={maxHr.lower}
                  disabled={zones.maxHr <= MAX_HR_RANGE.min}
                  onClick={() => change('max', () => setMaxHr(setting, zones.maxHr - 1))}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label={maxHr.raise}
                  disabled={zones.maxHr >= MAX_HR_RANGE.max}
                  onClick={() => change('max', () => setMaxHr(setting, zones.maxHr + 1))}
                >
                  +
                </button>
              </div>
            </div>
            <p className="activity-note">
              {zones.maxHrFrom === 'set'
                ? words.setByYou
                : maxHr.fromAge(MAX_HR_AGE_BASE - zones.maxHr, setting.birthDate === undefined)}
            </p>
            {errorAt('max')}
          </Panel>
          <Panel title={rest.label} label={rest.label}>
            <div className="zones-max">
              <output className="zones-max-value" aria-label={rest.label}>
                {restHr}
              </output>
              <span className="zones-unit">{words.unit}</span>
              <div className="stepper">
                <button
                  type="button"
                  aria-label={rest.lower}
                  disabled={restHr <= REST_HR_RANGE.min}
                  onClick={() => change('rest', () => setRestHr(setting, restHr - 1))}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label={rest.raise}
                  disabled={restHr >= REST_HR_RANGE.max}
                  onClick={() => change('rest', () => setRestHr(setting, restHr + 1))}
                >
                  +
                </button>
              </div>
            </div>
            <p className="activity-note">
              {setting.restHr === undefined ? rest.notSet(DEFAULT_REST_HR) : words.setByYou}
            </p>
            {setting.restHr !== undefined && (
              <Button
                kind="quiet"
                onClick={() => change('rest', () => setRestHr(setting, undefined))}
              >
                {rest.backToDefault}
              </Button>
            )}
            {errorAt('rest')}
          </Panel>
          <Panel label={words.table}>
            {/* The roles stay when the styles lay its rows out in two lines, for large text */}
            <table className="table zones-table" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    {words.column.zone}
                  </th>
                  <th scope="col" role="columnheader">
                    {words.column.range}
                  </th>
                  <th scope="col" role="columnheader">
                    {words.column.upTo}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {words.ranges(zones.limits).map((range, i) => (
                  <tr key={i} role="row">
                    <th scope="row" role="rowheader">
                      <span
                        className="zones-tick"
                        style={{ background: `var(--effort-${i + 1})` }}
                      />
                      {words.name(i + 1)}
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
                          aria-label={words.limit(i + 1)}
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
          <p className="activity-note">{words.limitsNote}</p>
          {(setting.maxHr !== undefined || setting.limits !== undefined) && (
            <Button kind="quiet" onClick={() => change('max', () => setMaxHr(setting, undefined))}>
              {(setting.birthDate ?? healthBirthDate) === undefined ? maxHr.clear : maxHr.backToAge}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
