import { Fragment } from 'react';
import type { ReactNode } from 'react';
import type { Rich } from '@plansays/text';

// marks: how to draw each mark of the sentence. Nothing is put between the parts, so it reads as one
export const RichText = <Mark extends string>({
  value,
  marks,
}: {
  value: Rich<Mark>;
  marks: Readonly<Record<NoInfer<Mark>, (text: string) => ReactNode>>;
}): ReactNode =>
  value.map((part, i) => (
    <Fragment key={i}>{typeof part === 'string' ? part : marks[part.mark](part.text)}</Fragment>
  ));
