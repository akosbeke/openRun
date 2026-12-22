import { useId, useState } from 'react';
import type { FC } from 'react';
import type { Distance, StandardDistance } from '@openrun/engine';
import { Hint } from '../../../components/ui/Hint';
import { isValidIsoDate } from '../../../lib/dates';
import type { SetupDraft } from '../../../lib/setup/draft';
import { parseTime } from '../../../lib/setup/time';
import { useText } from '../../../lib/text';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import { DistanceField } from '../DistanceField';
import { setAnswer } from '../StepProps';
import type { StepProps } from '../StepProps';

type Race = NonNullable<SetupDraft['race']>;
type CustomDistance = Exclude<Distance, string>;

const DISTANCES: readonly { id: StandardDistance; label: string }[] = [
  { id: '5k', label: '5K' },
  { id: '10k', label: '10K' },
  { id: 'half', label: 'Half' },
  { id: 'marathon', label: 'Marathon' },
];

const COURSES: readonly { id: NonNullable<Race['elevation']>; label: string }[] = [
  { id: 'flat', label: 'Flat' },
  { id: 'rolling', label: 'Rolling' },
  { id: 'hilly', label: 'Hilly' },
];

const customFromKm = (km: number | undefined): CustomDistance | undefined =>
  km !== undefined && km > 0 ? { customM: Math.round(km * 1000) } : undefined;

export const RaceStep: FC<StepProps> = ({ draft, update }) => {
  const { format } = useText();
  const race: Race = draft.race ?? {};
  const stored = race.distance;
  const [custom, setCustom] = useState(typeof stored === 'object');
  // Kept while a standard distance is chosen, so Custom brings it back
  const [customDistance, setCustomDistance] = useState(
    typeof stored === 'object' ? stored : undefined,
  );
  const [goal, setGoal] = useState(
    race.goalTimeS === undefined || race.goalTimeS === null ? '' : format.raceTime(race.goalTimeS),
  );
  const hintId = useId();
  const set = <K extends keyof Race>(key: K, value: Race[K] | undefined) =>
    update({ race: setAnswer(race, key, value) });

  return (
    <div className="setup-fields">
      <label className="setup-field">
        <span className="setup-label">
          Name <span className="setup-optional">(optional)</span>
        </span>
        <input
          className="setup-input"
          type="text"
          value={race.name ?? ''}
          onChange={(e) => set('name', e.target.value)}
        />
      </label>
      <label className="setup-field">
        <span className="setup-label">Date</span>
        <input
          className="setup-input setup-input-num"
          type="date"
          value={race.date ?? ''}
          onChange={(e) => set('date', isValidIsoDate(e.target.value) ? e.target.value : undefined)}
        />
      </label>
      <ChoiceGroup label="Distance" columns={5}>
        {DISTANCES.map(({ id, label }) => (
          <ChoiceRow
            key={id}
            variant="chip"
            label={label}
            selected={!custom && stored === id}
            onSelect={() => {
              setCustom(false);
              set('distance', id);
            }}
          />
        ))}
        <ChoiceRow
          variant="chip"
          label="Custom"
          selected={custom}
          onSelect={() => {
            setCustom(true);
            set('distance', customDistance);
          }}
        />
      </ChoiceGroup>
      {custom && (
        <DistanceField
          label={{ km: 'Distance in km', mi: 'Distance in miles' }}
          km={customDistance && customDistance.customM / 1000}
          onChange={(km) => {
            const distance = customFromKm(km);
            setCustomDistance(distance);
            set('distance', distance);
          }}
        />
      )}
      <ChoiceGroup label="Course" columns={3}>
        {COURSES.map(({ id, label }) => (
          <ChoiceRow
            key={id}
            variant="chip"
            label={label}
            selected={race.elevation === id}
            onSelect={() => set('elevation', id)}
          />
        ))}
      </ChoiceGroup>
      <div className="setup-field">
        <label className="setup-field">
          <span className="setup-label">
            Goal time <span className="setup-optional">(optional)</span>
          </span>
          <input
            className="setup-input setup-input-num"
            type="text"
            placeholder="50:00"
            aria-describedby={hintId}
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value);
              set(
                'goalTimeS',
                e.target.value.trim() === '' ? undefined : parseTime(e.target.value),
              );
            }}
          />
        </label>
        <span id={hintId} className="setup-hint">
          Your target for race day. Paces don't change.
        </span>
        <Hint>{race.goalTimeS === null && 'Write the time as 22:30 or 1:05:00.'}</Hint>
      </div>
    </div>
  );
};
