import { useMemo } from 'react';
import type { FC } from 'react';
import { periodVolume, shiftPeriod } from '@openrun/engine';
import type { IsoDate, VolumePeriod, VolumeRun } from '@openrun/engine';
import { bucketLabel, periodTitle, volumeLabel } from '../lib/progressText';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { IconButton } from './ui/Button';
import { Figures } from './ui/Figures';
import { Panel } from './ui/Panel';
import { Segmented } from './ui/Segmented';

export interface ProgressView {
  readonly period: VolumePeriod;
  readonly anchor: IsoDate;
}

const PERIODS: readonly { value: VolumePeriod; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
  { value: 'all', label: 'All' },
];

const MAX_BAR = 68;
const MIN_BAR = 5;
// Over this many bars the numbers over them would touch, and the gaps shrink
const MAX_NUMBERED = 7;
// Over this many bars only every second one has a label
const MAX_LABELLED = 16;

interface Props {
  runs: readonly VolumeRun[];
  view: ProgressView;
  today: IsoDate;
  onView: (view: ProgressView) => void;
}

export const VolumeSection: FC<Props> = ({ runs, view, today, onView }) => {
  const unit = useUnit();
  const text = useText();
  const { period, anchor } = view;
  const volume = useMemo(
    () => periodVolume(runs, period, anchor, today),
    [runs, period, anchor, today],
  );
  const contains = (date: IsoDate) => date >= volume.start && date <= volume.end;
  const firstRun = useMemo(
    () =>
      runs.reduce<IsoDate | undefined>(
        (first, r) => (first === undefined || r.date < first ? r.date : first),
        undefined,
      ),
    [runs],
  );
  const canGoBack = firstRun !== undefined && !contains(firstRun);
  const canGoForward = !contains(today);
  const count = volume.buckets.length;
  const dense = count > MAX_NUMBERED;
  const max = Math.max(...volume.buckets.map((b) => b.distanceM));
  const columns = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` };
  const stepper = (
    shown: Exclude<VolumePeriod, 'all'>,
    icon: 'back' | 'chevron',
    label: string,
    step: 1 | -1,
    disabled: boolean,
  ) => (
    <IconButton
      icon={icon}
      label={label}
      disabled={disabled}
      onClick={() => onView({ period, anchor: shiftPeriod(shown, anchor, step) })}
    />
  );

  return (
    <>
      <Segmented
        label="Period"
        options={PERIODS}
        value={period}
        onChange={(next) => onView({ period: next, anchor })}
      />
      <Panel label="Volume">
        <div className="volume-stepper">
          {period !== 'all' && stepper(period, 'back', 'Previous period', -1, !canGoBack)}
          <span className="volume-title" aria-live="polite">
            {periodTitle(period, volume, text)}
          </span>
          {period !== 'all' && stepper(period, 'chevron', 'Next period', 1, !canGoForward)}
        </div>
        <Figures
          columns={3}
          figures={[
            { label: 'Distance', value: text.format.volumeParts(volume.distanceM, unit) },
            { label: 'Time', value: text.format.totalTimeParts(volume.movingS) },
            { label: 'Runs', value: [{ text: String(volume.runs), num: true }] },
          ]}
        />
        <div className={dense ? 'volume-chart-wrap volume-dense' : 'volume-chart-wrap'}>
          <div
            className="volume-chart"
            role="img"
            aria-label={volumeLabel(period, volume, unit, text)}
            style={columns}
          >
            {volume.buckets.map((b) => (
              <div key={b.start} className="volume-column">
                {!dense && b.distanceM > 0 && (
                  <span className="volume-value">
                    {text.format.volumeNumber(b.distanceM, unit)}
                  </span>
                )}
                {b.distanceM > 0 ? (
                  <div
                    className="volume-bar"
                    data-bar={b.start}
                    style={{
                      height: Math.max(MIN_BAR, Math.round((b.distanceM / max) * MAX_BAR)),
                    }}
                  />
                ) : (
                  <div className="volume-stub" data-bar={b.start} />
                )}
              </div>
            ))}
          </div>
          <div className="volume-labels" style={columns} aria-hidden="true">
            {volume.buckets.map((b, i) => (
              <span key={b.start} className="volume-label">
                {count > MAX_LABELLED && (count - 1 - i) % 2 === 1
                  ? ''
                  : bucketLabel(period, b, count, text)}
              </span>
            ))}
          </div>
        </div>
      </Panel>
    </>
  );
};
