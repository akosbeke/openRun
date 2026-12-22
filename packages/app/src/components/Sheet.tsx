import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FC, ReactNode } from 'react';
import { focusOn, focusTitle } from '../lib/pageFocus';
import { watchPullDown } from '../lib/pullDown';
import { showSheet } from '../lib/sheets';
import { useText } from '../lib/text';

// As long as the way out in sheet.css
const CLOSING_MS = 250;

type Pull = { px: number; phase: 'held' | 'closing' };

// onClose: undefined while the sheet cannot be closed
export const Sheet: FC<{
  title: string;
  onClose: (() => void) | undefined;
  children: ReactNode;
}> = ({ title, onClose, children }) => {
  const { shell } = useText();
  const ref = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState<Pull>();
  const closing = pull?.phase === 'closing';
  const locked = onClose === undefined;
  const dismiss = () => {
    if (!closing) onClose?.();
  };
  const latest = useRef({ onClose, dismiss });
  latest.current = { onClose, dismiss };

  useEffect(showSheet, []);

  useEffect(() => {
    const opener = document.activeElement;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') latest.current.dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) {
        focusOn(opener);
      } else if (document.activeElement === document.body) {
        // The next page or another sheet has not taken the focus
        focusTitle();
      }
    };
  }, []);

  useEffect(() => {
    if (locked) {
      setPull(undefined);
      return;
    }
    if (!ref.current) throw new Error('The sheet is not on the page');
    return watchPullDown(ref.current, {
      pull: (px) => setPull({ px, phase: 'held' }),
      letGo: (closes) =>
        setPull((held) => (closes && held ? { px: held.px, phase: 'closing' } : undefined)),
    });
  }, [locked]);

  // A timer, not the end of the transition, which does not come when nothing moves
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => {
      latest.current.onClose?.();
      setPull(undefined);
    }, CLOSING_MS);
    return () => clearTimeout(timer);
  }, [closing]);

  return (
    <div
      className="sheet-backdrop"
      data-pull={pull?.phase}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={pull && ({ '--pull': `${pull.px}px` } as CSSProperties)}
      >
        <button
          type="button"
          className="sheet-grabber"
          data-pull-handle
          aria-label={shell.dismiss}
          disabled={locked}
          onClick={dismiss}
        />
        {children}
      </div>
    </div>
  );
};
