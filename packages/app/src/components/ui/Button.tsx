import type { MouseEvent, ReactNode, Ref } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';

type OnClick = (event: MouseEvent<HTMLElement>) => void;

export function Button({
  kind = 'primary',
  onClick,
  href,
  disabled = false,
  children,
}: {
  kind?: 'primary' | 'quiet';
  onClick?: OnClick;
  href?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const className = `button button-${kind}`;
  // A link cannot be disabled, so a disabled one is a button
  return href !== undefined && !disabled ? (
    <a className={className} href={href} onClick={onClick}>
      {children}
    </a>
  ) : (
    <button type="button" className={className} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  href,
  onClick,
  disabled,
  ref,
}: {
  icon: IconName;
  label: string;
  onClick?: OnClick | undefined;
} & (
  | { href?: undefined; disabled?: boolean; ref?: Ref<HTMLButtonElement> }
  | { href: string; disabled?: never; ref?: never }
)) {
  return href === undefined ? (
    <button
      ref={ref}
      type="button"
      className="icon-button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
    </button>
  ) : (
    <a className="icon-button" aria-label={label} href={href} onClick={onClick}>
      <Icon name={icon} />
    </a>
  );
}
