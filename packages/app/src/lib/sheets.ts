// The sheets on screen, which the swipe back waits for
let open = 0;
let onChange: (() => void) | undefined;

export const isSheetOpen = (): boolean => open > 0;

// Counts a sheet as open until the returned function is called
export function showSheet(): () => void {
  open += 1;
  onChange?.();
  return () => {
    open -= 1;
    onChange?.();
  };
}

export function followSheets(listener: () => void): () => void {
  onChange = listener;
  return () => {
    onChange = undefined;
  };
}
