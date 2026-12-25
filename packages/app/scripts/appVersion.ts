import { execFileSync } from 'node:child_process';
// By path: the Vite config can't resolve the workspace alias
import { versionLabel } from '../../training/src/version.ts';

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

// Undefined without git or a repository, as in the Docker build
export function gitState(cwd: string): GitState | undefined {
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  try {
    return {
      commit: git('rev-parse', 'HEAD'),
      tags: git('tag', '--points-at', 'HEAD').split('\n').filter(Boolean),
    };
  } catch {
    return undefined;
  }
}
