import { Fragment } from 'react';
import type { Measure as MeasureParts } from '@plansays/text';

export function Measure({ parts }: { parts: MeasureParts }) {
  return parts.map((p, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className={p.num ? 'measure-num' : 'measure-unit'}>{p.text}</span>
    </Fragment>
  ));
}
