import { unbroken } from '@plansays/text';
import type { Measure as MeasureParts } from '@plansays/text';
import { OWN_WORDS } from '../../lib/ownWords';
import { Measure } from '../Measure';

// A value that starts with a word, such as "about" or "no faster than", has it beside the label
export type Figure = { label?: string; value: MeasureParts };

const words = (parts: MeasureParts) => parts.map((p) => p.text);

export const Figures = ({ figures, columns }: { figures: readonly Figure[]; columns?: 2 | 3 }) => (
  <div className={columns === undefined ? 'figures' : `figures figures-${columns}`}>
    {figures.map(({ label, value }, i) => {
      const first = Math.max(
        0,
        value.findIndex((p) => p.num),
      );
      return (
        <div key={label ?? i} className="figure">
          <span className={`figure-label ${OWN_WORDS}`}>
            {unbroken(
              [...(label === undefined ? [] : [label]), ...words(value.slice(0, first))].join(' '),
            )}
          </span>{' '}
          <span className="figure-value">
            <Measure parts={value.slice(first)} />
          </span>
        </div>
      );
    })}
  </div>
);
