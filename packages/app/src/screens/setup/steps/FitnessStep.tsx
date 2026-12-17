import { useState } from 'react';
import type { FC } from 'react';
import { distanceMetres } from '@openrun/engine';
import { Button } from '../../../components/ui/Button';
import { isValidIsoDate, localToday } from '../../../lib/dates';
import type { DraftResult } from '../../../lib/setup/draft';
import { formatTime, parseTime } from '../../../lib/setup/time';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { DistanceField } from '../DistanceField';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';

type Option = { label: string; distanceM: number };

export const MAIN: readonly Option[] = [
  { label: '5K', distanceM: distanceMetres('5k') },
  { label: '10K', distanceM: distanceMetres('10k') },
  { label: 'Half', distanceM: distanceMetres('half') },
  { label: 'Marathon', distanceM: distanceMetres('marathon') },
];
const LONGER: readonly Option[] = MAIN.slice(2);

const TIME_HINT = 'Write the time as 52:00 or 1:45:30.';
const FUTURE_HINT = 'That date is in the future.';

// Incomplete input stays here; onChange gets a result only when all three parts are valid
export const ResultFields: FC<{
  name: string;
  options: readonly Option[];
  value: Partial<DraftResult> | undefined;
  onChange: (result: DraftResult | undefined) => void;
}> = ({ name, options, value, onChange }) => {
  const [distanceM, setDistanceM] = useState(value?.distanceM);
  const [time, setTime] = useState(value?.timeS === undefined ? '' : formatTime(value.timeS));
  const [date, setDate] = useState(value?.date ?? '');
  const today = localToday(new Date());

  const timeS = parseTime(time);
  const future = date > today;
  const emit = (d: number | undefined, t: string, day: string) => {
    const s = parseTime(t);
    onChange(
      d !== undefined && s !== null && isValidIsoDate(day) && day <= today
        ? { distanceM: d, timeS: s, date: day }
        : undefined,
    );
  };

  return (
    <>
      <ChoiceGroup label={`${name} distance`} columns={options.length}>
        {options.map((o) => (
          <ChoiceRow
            key={o.label}
            variant="chip"
            label={o.label}
            selected={distanceM === o.distanceM}
            onSelect={() => {
              setDistanceM(o.distanceM);
              emit(o.distanceM, time, date);
            }}
          />
        ))}
      </ChoiceGroup>
      <div className="setup-pair">
        <label className="setup-field">
          <span className="setup-label">{name === 'Result' ? 'Time' : `${name} time`}</span>
          <input
            className="setup-input setup-input-num"
            type="text"
            placeholder="52:00"
            value={time}
            onChange={(e) => {
              setTime(e.target.value);
              emit(distanceM, e.target.value, date);
            }}
          />
        </label>
        <label className="setup-field">
          <span className="setup-label">{name === 'Result' ? 'Date' : `${name} date`}</span>
          <input
            className="setup-input setup-input-num"
            type="date"
            max={today}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              emit(distanceM, time, e.target.value);
            }}
          />
        </label>
      </div>
      {time.trim() !== '' && timeS === null && (
        <p role="status" className="setup-hint">
          {TIME_HINT}
        </p>
      )}
      {future && (
        <p role="status" className="setup-hint">
          {FUTURE_HINT}
        </p>
      )}
    </>
  );
};

export const FitnessStep: FC<StepProps> = ({ draft, update }) => {
  const fitness = draft.fitness ?? {};
  const none = fitness.result === 'none';
  const [showLonger, setShowLonger] = useState(fitness.longer !== undefined);
  const set = <K extends keyof typeof fitness>(key: K, value: (typeof fitness)[K] | undefined) =>
    update({ fitness: setAnswer(fitness, key, value) });
  const main = none ? undefined : fitness.result;

  return (
    <div className="setup-fields">
      {!none && (
        <ResultFields
          name="Result"
          options={MAIN}
          value={main}
          onChange={(r) => set('result', r)}
        />
      )}
      <ChoiceGroup label="No result" hideLabel>
        <ChoiceRow
          label="No recent time"
          detail="We estimate from your ability and check it with a time trial early on."
          selected={none}
          onSelect={() => set('result', none ? undefined : 'none')}
        />
      </ChoiceGroup>
      {!none &&
        (showLonger ? (
          <div className="setup-fields">
            <div className="setup-row-between">
              <span className="setup-label">
                Longer race <span className="setup-optional">(optional)</span>
              </span>
              <Button
                kind="quiet"
                onClick={() => {
                  setShowLonger(false);
                  set('longer', undefined);
                }}
              >
                Remove
              </Button>
            </div>
            <ResultFields
              name="Longer race"
              options={LONGER}
              value={fitness.longer}
              onChange={(r) => set('longer', r)}
            />
          </div>
        ) : (
          <Button kind="quiet" onClick={() => setShowLonger(true)}>
            Add a longer race (optional)
          </Button>
        ))}
      <div className="setup-pair">
        <DistanceField
          label={{ km: 'Weekly km, last 4 wks', mi: 'Weekly miles, last 4 wks' }}
          km={fitness.weeklyVolumeKm}
          step="any"
          onChange={(km) => set('weeklyVolumeKm', km)}
        />
        <DistanceField
          label={{ km: 'Longest run, km', mi: 'Longest run, miles' }}
          km={fitness.longestRunKm}
          step="any"
          onChange={(km) => set('longestRunKm', km)}
        />
      </div>
    </div>
  );
};
