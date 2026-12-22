import { useEffect } from 'react';
import type { FC } from 'react';
import { localToday } from '../../../lib/dates';
import { formatDate } from '../../../lib/format';
import { useLoggedFault } from '../../../lib/problemMessage';
import { startOptions } from '../../../lib/setup/start';
import { useText } from '../../../lib/text';
import { useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';

export const StartStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const options = startOptions(draft, localToday(new Date()), unit, useText());
  const faults = new Set(options.flatMap((o) => (!o.ok && o.fault !== undefined ? [o.fault] : [])));
  useLoggedFault(faults.size > 0 ? [...faults].join('; ') : undefined);
  const okDates = options.flatMap((o) => (o.ok ? [o.date] : []));
  const stale = draft.startDate !== undefined && !okDates.includes(draft.startDate);

  useEffect(() => {
    if (stale) update({ startDate: undefined });
  });

  return (
    <div className="setup-fields">
      <ChoiceGroup label="Start date" hideLabel>
        {options.map((o) => {
          const day = `${formatDate(o.date, 'weekday')} ${formatDate(o.date, 'short')}`;
          return (
            <ChoiceRow
              key={o.label}
              label={o.label}
              detail={
                o.ok
                  ? `${day} · ${o.weeks} ${o.weeks === 1 ? 'week' : 'weeks'}`
                  : `${day} · ${o.message}`
              }
              selected={!stale && draft.startDate === o.date}
              disabled={!o.ok}
              onSelect={() => update({ startDate: o.date })}
            />
          );
        })}
      </ChoiceGroup>
      {okDates.length === 0 && draft.kind === 'race' && (
        <p role="status" className="setup-hint">
          No start date fits this race. <a href="#/setup/race">Change the race date</a>
        </p>
      )}
    </div>
  );
};
