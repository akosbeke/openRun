import type { CSSProperties, ReactNode } from 'react';
import type { Effort } from '@plansays/engine';
import { unbroken } from '@plansays/text';
import { OWN_WORDS } from '../../lib/ownWords';
import { useTitleFit } from '../../lib/titleFit';
import { Icon } from './Icon';
import type { IconName } from './Icon';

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
  ownWords?: boolean; // the title is Plan Says Run's own, nothing the runner typed
  sub?: string | undefined;
  page?: boolean;
}) {
  const titleRef = useTitleFit(title, 'hero-title-small', 2);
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
  kicker?: string | undefined;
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
