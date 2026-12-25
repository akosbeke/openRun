// By path: the Vite config can't resolve the workspace alias
import { versionLabel } from '../../training/src/version.ts';
import { git } from './git.ts';

type GitState = { commit: string; tags: string[] };
type BuildEnv = { COMMIT?: string; CF_PAGES_BRANCH?: string; CF_PAGES_COMMIT_SHA?: string };

export function appVersion(version: string, env: BuildEnv, git: GitState | undefined): string {
  // Cloudflare Pages builds releases from this branch, maybe without the tags
  if (env.CF_PAGES_BRANCH === 'release') return version;
  const tagged = git?.tags.includes(`v${version}`);
  return versionLabel(
    version,
    env.COMMIT || env.CF_PAGES_COMMIT_SHA || (tagged ? undefined : git?.commit),
  );
}

export function gitState(cwd: string): GitState | undefined {
  const commit = git(cwd, 'rev-parse', 'HEAD');
  const tags = git(cwd, 'tag', '--points-at', 'HEAD');
  if (commit === undefined || tags === undefined) return undefined;
  return { commit, tags: tags.split('\n').filter(Boolean) };
}
