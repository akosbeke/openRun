// Goes up when what phone and server exchange changes, never for a release
export const SYNC_VERSION = '0.5.0';

// The product version, with the commit of a build between releases
export function versionLabel(version: string, commit: string | undefined): string {
  return commit && /^[0-9a-f]{8,40}$/.test(commit) ? `${version}+${commit.slice(0, 8)}` : version;
}
