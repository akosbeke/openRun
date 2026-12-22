import { useEffect } from 'react';
import type { FC } from 'react';
import { RichText } from '../../../components/RichText';
import { localToday } from '../../../lib/dates';
import { useLoggedFault } from '../../../lib/problemMessage';
import { setupHash } from '../../../lib/route';
import { startOptions } from '../../../lib/setup/start';
import { useText } from '../../../lib/text';
import { useUnit } from '../../../lib/unit';
import { ChoiceGroup, ChoiceRow } from '../ChoiceRow';
import type { StepProps } from '../StepProps';

export const StartStep: FC<StepProps> = ({ draft, update }) => {
  const unit = useUnit();
  const text = useText();
  const words = text.setup.start;
  const options = startOptions(draft, localToday(new Date()), unit, text);
  const faults = new Set(options.flatMap((o) => (!o.ok && o.fault !== undefined ? [o.fault] : [])));
  useLoggedFault(faults.size > 0 ? [...faults].join('; ') : undefined);
  const okDates = options.flatMap((o) => (o.ok ? [o.date] : []));
  const stale = draft.startDate !== undefined && !okDates.includes(draft.startDate);

  useEffect(() => {
    if (stale) update({ startDate: undefined });
  });

  return (
    <div className="setup-fields">
      <ChoiceGroup label={words.date} hideLabel>
        {options.map((o) => {
          const day = text.format.date(o.date, 'weekdayShort');
          return (
            <ChoiceRow
              key={o.choice}
              label={words.choice[o.choice]}
              detail={`${day} · ${o.ok ? words.planLength(o.weeks) : o.message}`}
              selected={!stale && draft.startDate === o.date}
              disabled={!o.ok}
              onSelect={() => update({ startDate: o.date })}
            />
          );
        })}
      </ChoiceGroup>
      {okDates.length === 0 && draft.kind === 'race' && (
        <p role="status" className="setup-hint">
          <RichText
            value={words.noStartFits}
            marks={{ link: (label) => <a href={setupHash('race')}>{label}</a> }}
          />
        </p>
      )}
    </div>
  );
};
