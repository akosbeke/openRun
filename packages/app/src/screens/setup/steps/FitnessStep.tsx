import { useState } from 'react';
import type { FC } from 'react';
import { distanceMetres } from '@openrun/engine';
import type { StandardDistance } from '@openrun/engine';
import type { ResultForm, Text } from '@openrun/text';
import { Button } from '../../../components/ui/Button';
import { Hint } from '../../../components/ui/Hint';
import { isValidIsoDate, localToday } from '../../../lib/dates';
import { RACE_DISTANCES } from '../../../lib/distances';
import type { DraftResult } from '../../../lib/setup/draft';
import { parseTime } from '../../../lib/setup/time';
import { useText } from '../../../lib/text';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { DistanceField } from '../DistanceField';
import { OptionalLabel } from '../OptionalLabel';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';

type Option = { label: string; distanceM: number };

export const raceOptions = (
  { shared }: Text,
  distances: readonly StandardDistance[] = RACE_DISTANCES,
): Option[] =>
  distances.map((d) => ({ label: shared.distanceLabel[d], distanceM: distanceMetres(d) }));

// Incomplete input stays here; onChange gets a result only when all three parts are valid
export const ResultFields: FC<{
  form: ResultForm;
  options: readonly Option[];
  value: Partial<DraftResult> | undefined;
  onChange: (result: DraftResult | undefined) => void;
}> = ({ form, options, value, onChange }) => {
  const { format, setup, shared } = useText();
  const field = shared.resultField[form];
  const [distanceM, setDistanceM] = useState(value?.distanceM);
  const [time, setTime] = useState(value?.timeS === undefined ? '' : format.raceTime(value.timeS));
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
      <ChoiceGroup label={field.distance} columns={options.length}>
        {options.map((o) => (
          <ChoiceRow
            key={o.distanceM}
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
          <span className="setup-label">{field.time}</span>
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
          <span className="setup-label">{field.date}</span>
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
      <Hint>{time.trim() !== '' && timeS === null && setup.fitness.timeHint}</Hint>
      <Hint>{future && setup.fitness.futureDate}</Hint>
    </>
  );
};

export const FitnessStep: FC<StepProps> = ({ draft, update }) => {
  const text = useText();
  const words = text.setup.fitness;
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
          form="result"
          options={raceOptions(text)}
          value={main}
          onChange={(r) => set('result', r)}
        />
      )}
      <ChoiceGroup label={words.noResult} hideLabel>
        <ChoiceRow
          {...words.noRecentTime}
          selected={none}
          onSelect={() => set('result', none ? undefined : 'none')}
        />
      </ChoiceGroup>
      {!none &&
        (showLonger ? (
          <div className="setup-fields">
            <div className="setup-row-between">
              <OptionalLabel value={words.longerRace} />
              <Button
                kind="quiet"
                onClick={() => {
                  setShowLonger(false);
                  set('longer', undefined);
                }}
              >
                {text.shared.remove}
              </Button>
            </div>
            <ResultFields
              form="longer"
              options={raceOptions(text, ['half', 'marathon'])}
              value={fitness.longer}
              onChange={(r) => set('longer', r)}
            />
          </div>
        ) : (
          <Button kind="quiet" onClick={() => setShowLonger(true)}>
            {words.addLongerRace}
          </Button>
        ))}
      <div className="setup-pair">
        <DistanceField
          label={words.weeklyDistance}
          km={fitness.weeklyVolumeKm}
          onChange={(km) => set('weeklyVolumeKm', km)}
        />
        <DistanceField
          label={words.longestRun}
          km={fitness.longestRunKm}
          onChange={(km) => set('longestRunKm', km)}
        />
      </div>
    </div>
  );
};
