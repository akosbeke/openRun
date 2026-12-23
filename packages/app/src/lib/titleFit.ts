import { useLayoutEffect, useRef } from 'react';

// A title with a word wider than its line gets the class of the smaller size, as does one that
// needs more than maxLines at full size
export function useTitleFit(
  title: string,
  small: 'hero-title-small' | 'screen-title-small',
  maxLines = Infinity,
) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lineHeight = () => parseFloat(getComputedStyle(el).lineHeight);
    let width = 0;
    let fitted = 0;
    const fit = () => {
      width = el.clientWidth;
      el.classList.remove(small);
      // Rounded: descenders make the scroll height a little more than its lines
      const lines = Math.round(el.scrollHeight / lineHeight());
      el.classList.add('title-whole-words');
      const wide = el.scrollWidth > el.clientWidth;
      el.classList.remove('title-whole-words');
      el.classList.toggle(small, lines > maxLines || wide);
      fitted = lineHeight();
    };
    fit();
    // Until the web font is there, the title is measured in another one. Older browsers can't tell
    const fonts = document.fonts as FontFaceSet | undefined;
    fonts?.addEventListener('loadingdone', fit);
    // Fitting changes the height, so only a new width or text size counts
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            if (el.clientWidth !== width || lineHeight() !== fitted) fit();
          });
    observer?.observe(el);
    return () => {
      fonts?.removeEventListener('loadingdone', fit);
      observer?.disconnect();
    };
  }, [title, small, maxLines]);
  return ref;
}
