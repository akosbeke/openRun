// In probe pixels; 100 is the normal text size
const LARGE = 110;

// Marks the page for the layouts of large text. Ends with the returned function
export function watchTextSize(): () => void {
  const root = document.documentElement;
  // As wide as 100 px of the design: the styles know the normal text size, and nothing else tells
  // when the size changes
  const probe = document.createElement('div');
  probe.style.cssText = 'position: fixed; visibility: hidden; width: calc(100 * var(--u))';
  document.body.append(probe);
  const observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    if (Math.round(entry.contentRect.width) >= LARGE) root.dataset['text'] = 'large';
    else delete root.dataset['text'];
  });
  observer.observe(probe);
  return () => {
    observer.disconnect();
    probe.remove();
    delete root.dataset['text'];
  };
}
