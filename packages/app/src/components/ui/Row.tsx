import type { ReactNode, Ref } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';

type RowContent = {
  icon?: IconName;
  title: string;
  sub?: ReactNode;
  value?: string | undefined;
  end?: ReactNode;
};

type RowAction =
  | { href?: string; onClick?: () => void; external?: boolean; disabled?: never; ref?: never }
  | {
      href?: never;
      onClick: () => void;
      external?: never;
      disabled?: boolean;
      ref?: Ref<HTMLButtonElement>;
    };

// external: a link to another site, which opens beside the app
export function Row({
  icon,
  title,
  sub,
  value,
  end,
  href,
  onClick,
  disabled = false,
  external = false,
  ref,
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
      <a
        className="row"
        href={href}
        onClick={onClick}
        {...(external && { target: '_blank', rel: 'noreferrer' })}
      >
        {content}
      </a>
    );
  if (onClick !== undefined)
    return (
      <button ref={ref} type="button" className="row" onClick={onClick} disabled={disabled}>
        {content}
      </button>
    );
  return <div className="row">{content}</div>;
}
