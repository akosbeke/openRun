import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { Effort } from '@openrun/engine';
import { unbroken } from '@openrun/text';
import { OWN_WORDS } from '../../lib/ownWords';
import { Icon } from './Icon';
import type { IconName } from './Icon';

// A title that needs more than two lines at full size gets the smaller one, as does a title with a
// word wider than its line
function useTitleFit(title: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lineHeight = () => parseFloat(getComputedStyle(el).lineHeight);
    let width = 0;
    let fitted = 0;
    const fit = () => {
      width = el.clientWidth;
      el.classList.remove('hero-title-small');
      // Rounded: descenders make the scroll height a little more than its lines
      const lines = Math.round(el.scrollHeight / lineHeight());
      el.classList.add('hero-title-whole-words');
      const wide = el.scrollWidth > el.clientWidth;
      el.classList.remove('hero-title-whole-words');
      el.classList.toggle('hero-title-small', lines > 2 || wide);
      fitted = lineHeight();
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    // Fitting changes the height, so only a new width or text size counts
    const observer = new ResizeObserver(() => {
      if (el.clientWidth !== width || lineHeight() !== fitted) fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [title]);
  return ref;
}

// The class and colour of a panel filled with its effort's colour; without an effort it is neutral
export function fillProps(
  className: string,
  effort: Effort | undefined,
): { className: string; style?: CSSProperties } {
  return effort === undefined
    ? { className }
    : { className: `${className} on-fill`, style: { background: `var(--fill-${effort})` } };
}

// The words of a filled panel. glyph: drawn before the kicker; page: the panel is the top of its
// page, so the title is the page's
export function HeroHead({
  kicker,
  glyph,
  icon,
  title,
  ownWords = false,
  sub,
  page = false,
}: {
  kicker?: string | undefined;
  glyph?: ReactNode;
  icon?: IconName | undefined;
  title: string;
  ownWords?: boolean; // the title is openRun's own, nothing the runner typed
  sub?: string | undefined;
  page?: boolean;
}) {
  const titleRef = useTitleFit(title);
  const Title = page ? 'h1' : 'h2';
  return (
    <>
      <div className="hero-kicker" data-mark={icon}>
        {kicker !== undefined && (
          <span className="hero-kicker-text">
            {glyph}
            {kicker}
          </span>
        )}
        {icon !== undefined && <Icon name={icon} />}
      </div>
      <div className="hero-text">
        <Title className={ownWords ? `hero-title ${OWN_WORDS}` : 'hero-title'} ref={titleRef}>
          {unbroken(title)}
        </Title>
        {sub !== undefined && <p className="hero-sub">{unbroken(sub)}</p>}
      </div>
    </>
  );
}

// effort left out: a panel in the neutral colour; session: the id of the session whose page the
// panel grows into
export function EffortPanel({
  effort,
  kicker,
  glyph,
  icon,
  title,
  ownWords = false,
  sub,
  href,
  session,
  children,
}: {
  effort?: Effort;
  kicker?: string;
  glyph?: ReactNode;
  icon: IconName;
  title: string;
  ownWords?: boolean;
  sub?: string;
  href?: string;
  session?: string;
  children?: ReactNode;
}) {
  const fill = fillProps('effort-panel', effort);
  const content = (
    <>
      <HeroHead
        kicker={kicker}
        glyph={glyph}
        icon={icon}
        title={title}
        ownWords={ownWords}
        sub={sub}
      />
      {children}
    </>
  );
  return href === undefined ? (
    <div {...fill} data-session={session}>
      {content}
    </div>
  ) : (
    <a {...fill} href={href} data-session={session}>
      {content}
    </a>
  );
}
