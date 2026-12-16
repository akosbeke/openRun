import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Effort } from '@openrun/engine';
import { Icon } from './Icon';
import type { IconName } from './Icon';

// A title that needs more than two lines at full size gets the smaller one
function useTitleFit(title: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = 0;
    const fit = () => {
      width = el.clientWidth;
      el.classList.remove('hero-title-small');
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      // Rounded: descenders make the scroll height a little more than its lines
      const lines = Math.round(el.scrollHeight / lineHeight);
      el.classList.toggle('hero-title-small', lines > 2);
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    // Fitting changes the height, so only a new width counts
    const observer = new ResizeObserver(() => {
      if (el.clientWidth !== width) fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [title]);
  return ref;
}

// effort left out: a panel in the neutral colour
export function EffortPanel({
  effort,
  kicker,
  icon,
  title,
  sub,
  href,
  morph = false,
  children,
}: {
  effort?: Effort;
  kicker?: string;
  icon: IconName;
  title: string;
  sub?: string;
  href?: string;
  morph?: boolean;
  children?: ReactNode;
}) {
  const titleRef = useTitleFit(title);
  const filled = effort !== undefined;
  const className = `effort-panel${filled ? ' on-fill' : ''}${morph ? ' session-panel' : ''}`;
  const style = filled ? { background: `var(--fill-${effort})` } : undefined;
  const content = (
    <>
      <div className="hero-kicker">
        {kicker !== undefined && <span>{kicker}</span>}
        <Icon name={icon} />
      </div>
      <div className="hero-text">
        <h2 className="hero-title" ref={titleRef}>
          {title}
        </h2>
        {sub !== undefined && <p className="hero-sub">{sub}</p>}
      </div>
      {children}
    </>
  );
  return href === undefined ? (
    <div className={className} style={style}>
      {content}
    </div>
  ) : (
    <a className={className} style={style} href={href}>
      {content}
    </a>
  );
}
