import type { MouseEvent, ReactNode } from 'react';
import { cameFromHash, goBack, isPlainClick, placeOf } from '../lib/navigation';
import { parseHash } from '../lib/route';
import { useText } from '../lib/text';

// Goes back to the page this one was opened from, or to href with nothing before it. label is for
// the screen href names; another screen shows its own name. children: an icon to show in place of
// the text. data-back: so the focus of a later way back doesn't take it for a row
export function BackLink({
  href,
  label,
  className,
  children,
}: {
  href: string;
  className: string;
} & ({ label: string; children?: undefined } | { label?: string; children: ReactNode })) {
  const { shared } = useText();
  const from = cameFromHash();
  const target = from ?? href;
  const { route } = parseHash(target);
  const place = placeOf(route);
  const text =
    route.name === parseHash(href).route.name ? label : place ? shared.place[place] : shared.back;
  const onClick = (e: MouseEvent) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    goBack(href);
  };
  return children === undefined ? (
    <a data-back className={className} href={target} onClick={onClick}>
      {text}
    </a>
  ) : (
    <a
      data-back
      className={className}
      href={target}
      onClick={onClick}
      aria-label={place === undefined ? shared.back : shared.backTo[place]}
    >
      {children}
    </a>
  );
}
