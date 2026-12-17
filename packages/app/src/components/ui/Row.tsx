import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';

type RowContent = {
  icon?: IconName;
  title: string;
  sub?: ReactNode;
  value?: string;
  end?: ReactNode;
};

type RowAction =
  | { href?: string; onClick?: () => void; disabled?: never }
  | { href?: never; onClick: () => void; disabled?: boolean };

export function Row({
  icon,
  title,
  sub,
  value,
  end,
  href,
  onClick,
  disabled = false,
}: RowContent & RowAction) {
  const opens = !disabled && (href !== undefined || onClick !== undefined);
  // The spaces keep the parts apart in the accessible name; flex layout hides them
  const content = (
    <>
      {icon !== undefined && (
        <span className="row-icon">
          <Icon name={icon} />
        </span>
      )}
      <span className="row-text">
        <span className="row-title">{title}</span>{' '}
        {sub !== undefined && <span className="row-sub">{sub}</span>}
      </span>{' '}
      {value !== undefined && <span className="row-value">{value}</span>}
      {end ??
        (opens && (
          <span className="row-chevron">
            <Icon name="chevron" size={20} />
          </span>
        ))}
    </>
  );
  if (href !== undefined)
    return (
      <a className="row" href={href} onClick={onClick}>
        {content}
      </a>
    );
  if (onClick !== undefined)
    return (
      <button type="button" className="row" onClick={onClick} disabled={disabled}>
        {content}
      </button>
    );
  return <div className="row">{content}</div>;
}
