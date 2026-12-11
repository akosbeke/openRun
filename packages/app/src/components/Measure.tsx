import { Fragment } from 'react';
import type { MeasurePart } from '../lib/format';

export function Measure({ parts }: { parts: readonly MeasurePart[] }) {
  return parts.map((p, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className={p.num ? 'measure-num' : 'measure-unit'}>{p.text}</span>
    </Fragment>
  ));
}
