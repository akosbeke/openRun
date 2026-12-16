import { splitMeasure } from '../../lib/format';
import { Measure } from '../Measure';

// A value that starts with a word, such as "about" or "no faster than", has it beside the label
export type Figure = { label?: string; value: string };

export const Figures = ({ figures }: { figures: readonly Figure[] }) => (
  <div className="figures">
    {figures.map(({ label, value }) => {
      const { prefix, parts } = splitMeasure(value);
      return (
        <div key={label ?? value} className="figure">
          <span className="figure-label">{[label, prefix].filter(Boolean).join(' ')}</span>{' '}
          <span className="figure-value">
            <Measure parts={parts} />
          </span>
        </div>
      );
    })}
  </div>
);
