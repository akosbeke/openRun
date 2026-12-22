export type Ago =
  { readonly unit: 'now' } | { readonly unit: 'minute' | 'hour' | 'day'; readonly n: number };

// How long ago something was, in its largest whole unit; a time still to come is just now
export function ago(minutes: number): Ago {
  if (minutes < 1) return { unit: 'now' };
  if (minutes < 60) return { unit: 'minute', n: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: 'hour', n: hours };
  return { unit: 'day', n: Math.floor(hours / 24) };
}
