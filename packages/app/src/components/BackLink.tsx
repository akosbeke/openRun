import type { MouseEvent, ReactNode } from 'react';
import { cameFromHash, isPlainClick, placeName, replaceHash } from '../lib/navigation';
import { parseHash } from '../lib/route';

// Goes back to the page this one was opened from, or to href with nothing before it. label is for
// the screen href names; another screen shows its own name. children: an icon to show in place of
// the text, which then names the link
export function BackLink({
  href,
  label,
  className = 'workout-back',
  children,
}: {
  href: string;
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  const from = cameFromHash();
  const target = from ?? href;
  const { route } = parseHash(target);
  const place = placeName(route);
  const text = route.name === parseHash(href).route.name ? label : (place ?? 'Back');
  const onClick = (e: MouseEvent) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    if (from === undefined) replaceHash(href);
    else window.history.back();
  };
  return children === undefined ? (
    <a className={className} href={target} onClick={onClick}>
      {text}
    </a>
  ) : (
    <a
      className={className}
      href={target}
      onClick={onClick}
      aria-label={place === undefined ? 'Back' : `Back to ${place}`}
    >
      {children}
    </a>
  );
}
