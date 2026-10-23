import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter } from 'node:path'

/**
 * An app opened from Finder or the Dock inherits launchd's PATH
 * (/usr/bin:/bin:/usr/sbin:/sbin), not the one your shell builds, so CLIs
 * installed by Homebrew, npm or a version manager are invisible to the
 * scanner. Ask the user's login shell once and add the directories it knows
 * about. The existing PATH keeps priority, so an explicit PATH (a test fixture,
 * a launcher's own) is never overridden by whatever the shell happens to have.
 */
const MARKER = '__SWARM_PATH__'

export function readShellPath(shell = process.env.SHELL || (existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh')): Promise<string | undefined> {
  if (process.platform === 'win32') return Promise.resolve(undefined)
  return new Promise(resolve => {
    // Interactive and login, so both .zprofile and .zshrc contribute; the
    // markers fence the value off from anything those files print.
    execFile(shell, ['-ilc', `printf '${MARKER}%s${MARKER}' "$PATH"`], { timeout: 5000, env: { ...process.env, TERM: 'dumb' } }, (error, stdout) => {
      const match = !error || stdout ? new RegExp(`${MARKER}(.*?)${MARKER}`).exec(String(stdout)) : null
      resolve(match?.[1] || undefined)
    })
  })
}

export function mergePath(current: string | undefined, shell: string | undefined): string {
  const entries = [...(current ?? '').split(delimiter), ...(shell ?? '').split(delimiter)].filter(Boolean)
  return [...new Set(entries)].join(delimiter)
}

let pending: Promise<void> | undefined
/** Resolves once process.env.PATH includes the login shell's PATH. Safe to call repeatedly. */
export function adoptShellPath(): Promise<void> {
  pending ??= readShellPath().then(shell => { if (shell) process.env.PATH = mergePath(process.env.PATH, shell) })
  return pending
}
