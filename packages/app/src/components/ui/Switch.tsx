import { useId } from 'react';
import { unbroken } from '@plansays/text';
import { OWN_WORDS } from '../../lib/ownWords';

// The sub line stands outside the label, so a tap on it changes nothing
export function SwitchRow({
  title,
  sub,
  describedBy,
  on,
  onChange,
}: {
  title: string;
  sub?: string | undefined;
  describedBy?: string; // the id of a text elsewhere, for a row without a sub line
  on: boolean;
  onChange: () => void;
}) {
  const id = useId();
  const subId = `${id}-sub`;
  return (
    <div className="row">
      <div className="row-text">
        <label className={`row-title ${OWN_WORDS}`} htmlFor={id}>
          {unbroken(title)}
        </label>
        {sub !== undefined && (
          <span className="row-sub" id={subId}>
            {unbroken(sub)}
          </span>
        )}
      </div>
      <input
        id={id}
        className="switch"
        type="checkbox"
        role="switch"
        aria-describedby={sub === undefined ? describedBy : subId}
        checked={on}
        onChange={() => onChange()}
      />
    </div>
  );
}
