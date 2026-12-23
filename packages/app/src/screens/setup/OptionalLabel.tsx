import type { FC } from 'react';
import type { Rich } from '@plansays/text';
import { RichText } from '../../components/RichText';

// The label of a field that can stay empty
export const OptionalLabel: FC<{ value: Rich<'optional'> }> = ({ value }) => (
  <span className="setup-label">
    <RichText
      value={value}
      marks={{ optional: (text) => <span className="setup-optional">{text}</span> }}
    />
  </span>
);
