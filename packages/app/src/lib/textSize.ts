// In probe pixels; 100 is the normal text size. Rows with a picture keep it one step of iOS longer
// (1.12 times). From 1.19 times Plan's day names break on a 375 pt wide phone
const LARGE = 110;
const STACKED_ROWS = 115;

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
    const size = Math.round(entry.contentRect.width);
    if (size >= LARGE) root.dataset['text'] = 'large';
    else delete root.dataset['text'];
    if (size >= STACKED_ROWS) root.dataset['rows'] = 'stacked';
    else delete root.dataset['rows'];
  });
  observer.observe(probe);
  return () => {
    observer.disconnect();
    probe.remove();
    delete root.dataset['text'];
    delete root.dataset['rows'];
  };
}
