import { useEffect } from 'react';
import type { FC } from 'react';
import { localToday } from '../../../lib/dates';
import { formatDate } from '../../../lib/format';
import { startOptions } from '../../../lib/setup/start';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';
import type { SetupDraft } from '../../../lib/setup/draft';

export const StartStep: FC<StepProps> = ({ draft, update }) => {
  const options = startOptions(draft, localToday(new Date()));
  const okDates = options.flatMap((o) => (o.ok ? [o.date] : []));
  const stale = draft.startDate !== undefined && !okDates.includes(draft.startDate);

  useEffect(() => {
    // An unset answer has no key in storage; the type has no way to say it
    if (stale) update({ startDate: undefined } as unknown as Partial<SetupDraft>);
  });

  return (
    <div className="setup-fields">
      <ChoiceGroup label="Start date">
        {options.map((o) => {
          const day = `${formatDate(o.date, 'weekday')} ${formatDate(o.date, 'short')}`;
          return (
            <ChoiceRow
              key={o.label}
              variant="line"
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
