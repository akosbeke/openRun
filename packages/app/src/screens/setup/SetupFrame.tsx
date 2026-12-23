import type { FC, ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { IconButton } from '../../components/ui/Button';
import { onFirstClick } from '../../lib/navigation';
import { OWN_WORDS } from '../../lib/ownWords';
import { useText } from '../../lib/text';

export type FrameProps = {
  eyebrow: string;
  title: string;
  ownWords?: boolean; // the title is Plan Says Run's own, nothing the runner typed
  why?: string | undefined;
  position: number;
  total: number;
  onBack?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
};

export const SetupFrame: FC<FrameProps & { footer: ReactNode; children?: ReactNode }> = ({
  eyebrow,
  title,
  ownWords = false,
  why,
  position,
  total,
  onBack,
  onClose,
  footer,
  children,
}) => {
  const { setup, shared } = useText();
  return (
    <div className="setup">
      <div className="setup-bar">
        {onBack && <IconButton icon="back" label={shared.back} onClick={onFirstClick(onBack)} />}
        {total > 1 && (
          <div
            className="setup-progress"
            role="progressbar"
            aria-label={setup.progress(position, total)}
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={position}
          >
            <div style={{ width: `${(position / total) * 100}%` }} />
          </div>
        )}
        {onClose && <IconButton icon="close" label={shared.close} onClick={onClose} />}
      </div>
      <div className="setup-head">
        <p className="setup-eyebrow">{eyebrow}</p>
        <h1 className={ownWords ? `page-title ${OWN_WORDS}` : 'page-title'}>{unbroken(title)}</h1>
        {why !== undefined && <p className="setup-why">{unbroken(why)}</p>}
      </div>
      <div className="setup-body">{children}</div>
      <div className="setup-footer">{footer}</div>
    </div>
  );
};
