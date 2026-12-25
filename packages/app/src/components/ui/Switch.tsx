import { useId } from 'react';
import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { OWN_WORDS } from '../../lib/ownWords';
import { unbrokenNode } from '../../lib/unbroken';

// The sub line stands outside the label, so a tap on it changes nothing
// live: a screen reader announces the sub line when it appears, so its element is always there
// on: undefined where it can't be turned on, which leaves the switch out
export function SwitchRow({
  title,
  sub,
  live = false,
  describedBy,
  on,
  onChange,
}: {
  title: string;
  sub?: ReactNode;
  live?: boolean;
  describedBy?: string; // the id of a text elsewhere, for a row without a sub line
  on: boolean | undefined;
  onChange: () => void;
}) {
  const id = useId();
  const subId = `${id}-sub`;
  const hasSub = sub !== undefined;
  return (
    <div className="row">
      <div className="row-text">
        {on === undefined ? (
          <span className={`row-title ${OWN_WORDS}`}>{unbroken(title)}</span>
        ) : (
          <label className={`row-title ${OWN_WORDS}`} htmlFor={id}>
            {unbroken(title)}
          </label>
        )}
        {(hasSub || live) && (
          <span
            className={hasSub ? 'row-sub' : 'row-no-sub'}
            id={subId}
            role={live ? 'status' : undefined}
          >
            {unbrokenNode(sub)}
          </span>
        )}
      </div>
      {on !== undefined && (
        <input
          id={id}
          className="switch"
          type="checkbox"
          role="switch"
          aria-describedby={hasSub ? subId : describedBy}
          checked={on}
          onChange={() => onChange()}
        />
      )}
    </div>
  );
}
