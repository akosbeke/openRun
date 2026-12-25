/// <reference types="node" />
import { execFileSync } from 'node:child_process';

// Undefined without git or a repository, as in the Docker build, and with a warning when git fails
// for another reason
export function git(cwd: string, ...args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      // The message is read below, so not in the user's language
      env: { ...process.env, LC_ALL: 'C' },
    }).trim();
  } catch (e) {
    const { code, stderr, message } = e as Error & { code?: string; stderr?: string };
    const reason = stderr?.trim() || message;
    if (code !== 'ENOENT' && !reason.includes('not a git repository')) {
      console.warn(`git ${args[0]} failed: ${reason.split('\n')[0]}`);
    }
    return undefined;
  }
}
