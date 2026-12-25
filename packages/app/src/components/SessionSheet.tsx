import type { FC } from 'react';
import { conditionsOn, logFor, paceTargetsAtSeaLevel, shortenLimits } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, Session } from '@plansays/engine';
import type { StartTime } from '@plansays/training';
import { startTime } from '../lib/format';
import { useText } from '../lib/text';
import { moveDays } from './MoveSheet';
import type { Movable } from './MoveSheet';
import { SheetForm } from './SheetForm';
import type { IconName } from './ui/Icon';
import { Row } from './ui/Row';

// Without onSelect the sub line says why the option is off
type Option = {
  id: 'move' | 'shorten' | 'heat' | 'startTime';
  icon: IconName;
  title: string;
  sub: string;
  onSelect?: () => void;
};

type HeatOff = 'logged' | 'past' | 'noPaces';

// Why Hot day is off for a run; a run that is already hot keeps it on, so the runner can clear it
function heatOff(plan: Plan, run: RunSession, today: IsoDate): HeatOff | undefined {
  if (logFor(plan, run.id) !== undefined) return 'logged';
  if (run.date < today) return 'past';
  if (!paceTargetsAtSeaLevel(run) && conditionsOn(plan, run.date).heat === undefined) {
    return 'noPaces';
  }
  return undefined;
}

// time: the start time that is set
export const SessionSheet: FC<{
  plan: Plan;
  session: Session;
  today: IsoDate;
  pendingIds: readonly string[];
  // The plan's last day in its chain
  until?: IsoDate;
  onMove: () => void;
  onShorten: () => void;
  onHeat: () => void;
  time?: StartTime;
  onStartTime: () => void;
  onClose: () => void;
}> = ({
  plan,
  session,
  today,
  pendingIds,
  until,
  onMove,
  onShorten,
  onHeat,
  time,
  onStartTime,
  onClose,
}) => {
  const text = useText();
  const { adjust } = text;
  const words = adjust.sessionOption;
  // A treadmill run waiting for its speeds is done
  const recorded = pendingIds.includes(session.id);
  const move = (movable: Movable): Option => ({
    id: 'move',
    icon: 'swap',
    title: words.move.title,
    ...(moveDays(plan, movable, today, pendingIds, until).length > 0
      ? { sub: words.move.sub, onSelect: onMove }
      : { sub: recorded ? adjust.sessionRecorded : words.move.noFreeDay }),
  });
  const shorten = (run: RunSession): Option => ({
    id: 'shorten',
    icon: 'bars',
    title: words.shorten.title,
    ...(shortenLimits(plan, run.id, today, pendingIds) !== undefined
      ? { sub: words.shorten.sub, onSelect: onShorten }
      : {
          sub: recorded
            ? adjust.sessionRecorded
            : run.templateId === 'time-trial-5k'
              ? words.shorten.timeTrial
              : words.shorten.shortest,
        }),
  });
  const heat = (run: RunSession): Option => {
    const off = heatOff(plan, run, today);
    return {
      id: 'heat',
      icon: 'sliders',
      title: words.heat.title,
      ...(recorded
        ? { sub: adjust.sessionRecorded }
        : off === undefined
          ? { sub: words.heat.sub, onSelect: onHeat }
          : { sub: words.heat.off[off] }),
    };
  };
  const options: Option[] = [
    ...(session.kind === 'run' || session.kind === 'strength' ? [move(session)] : []),
    ...(session.kind === 'run' ? [shorten(session), heat(session)] : []),
    {
      id: 'startTime',
      icon: 'today',
      title: words.startTime.title,
      sub: time === undefined ? words.startTime.notSet : startTime(time, text),
      onSelect: onStartTime,
    },
  ];

  return (
    <SheetForm title={adjust.sessionTitle} onClose={onClose} actions={null}>
      <ul className="rows">
        {options.map(({ id, icon, title, sub, onSelect }) => (
          <li key={id}>
            <Row
              icon={icon}
              title={title}
              ownWords
              sub={sub}
              disabled={onSelect === undefined}
              onClick={() => onSelect?.()}
            />
          </li>
        ))}
      </ul>
    </SheetForm>
  );
};
