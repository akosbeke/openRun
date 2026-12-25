/// <reference types="node" />
import { execFileSync } from 'node:child_process';

// Undefined without git or a repository, as in the Docker build
export function git(cwd: string, ...args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}
