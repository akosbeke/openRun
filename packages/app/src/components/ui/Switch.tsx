import { useId } from 'react';

// The whole row is the label, so the switch takes only the title as its name
export function SwitchRow({
  title,
  sub,
  on,
  onChange,
}: {
  title: string;
  sub?: string | undefined;
  on: boolean;
  onChange: () => void;
}) {
  const id = useId();
  const subId = `${id}-sub`;
  return (
    <label className="row">
      <span className="row-text">
        <span className="row-title" id={id}>
          {title}
        </span>
        {sub !== undefined && (
          <span className="row-sub" id={subId}>
            {sub}
          </span>
        )}
      </span>
      <input
        className="switch"
        type="checkbox"
        role="switch"
        aria-labelledby={id}
        aria-describedby={sub === undefined ? undefined : subId}
        checked={on}
        onChange={() => onChange()}
      />
    </label>
  );
}
