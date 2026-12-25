import { readFileSync } from 'node:fs';
import { versionLabel } from '@plansays/training';

/** The product version from a package file, as shown to people. */
export function readVersion(file: string | URL, commit: string | undefined): string {
  const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown };
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`${String(file)} has no x.y.z version`);
  }
  return versionLabel(version, commit);
}
