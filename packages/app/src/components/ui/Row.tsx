import type { ReactNode, Ref } from 'react';
import { unbroken } from '@plansays/text';
import { OWN_WORDS } from '../../lib/ownWords';
import { unbrokenNode } from '../../lib/unbroken';
import { Icon } from './Icon';
import type { IconName } from './Icon';

type RowContent = {
  icon?: IconName;
  title: string;
  ownWords?: boolean; // the title is Plan Says Run's own, nothing the runner typed
  sub?: ReactNode;
  value?: ReactNode;
  end?: ReactNode;
};

type RowAction =
  | {
      href?: string;
      onClick?: () => void;
      external?: boolean;
      disabled?: never;
      current?: never;
      ref?: never;
    }
  | {
      href?: never;
      onClick: () => void;
      external?: never;
      disabled?: boolean;
      current?: boolean;
      ref?: Ref<HTMLButtonElement>;
    };

// external: a link to another site, which opens beside the app
// current: the one in use, among rows to choose from
export function Row({
  icon,
  title,
  ownWords = false,
  sub,
  value,
  end,
  href,
  onClick,
  disabled = false,
  current = false,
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
        <span className={ownWords ? `row-title ${OWN_WORDS}` : 'row-title'}>{unbroken(title)}</span>{' '}
        {sub !== undefined && <span className="row-sub">{unbrokenNode(sub)}</span>}
      </span>{' '}
      {value !== undefined && <span className="row-value">{unbrokenNode(value)}</span>}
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
      <button
        ref={ref}
        type="button"
        className="row"
        aria-current={current || undefined}
        onClick={onClick}
        disabled={disabled}
      >
        {content}
      </button>
    );
  return <div className="row">{content}</div>;
}
