const VERSION = /^(\d+)\.(\d+)\.(\d+)/;

// The x.y.z of a version, without what follows it; undefined for anything else
export const versionOf = (v: unknown): string | undefined =>
  typeof v === 'string' ? VERSION.exec(v)?.[0] : undefined;

// Whether v is an x.y.z version of at least minimum; anything else is not
export function isAtLeast(v: unknown, minimum: string): boolean {
  const a = typeof v === 'string' ? VERSION.exec(v) : null;
  const b = VERSION.exec(minimum);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++) {
    const d = Number(a[i]) - Number(b[i]);
    if (d !== 0) return d > 0;
  }
  return true;
}
