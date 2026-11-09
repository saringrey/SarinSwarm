import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    const { stdout } = await exec('git', ['-C', cwd, 'rev-parse', '--is-inside-work-tree'])
    return stdout.trim() === 'true'
  } catch {
    return false
  }
}

const worktreesOf = (cwd: string) => join(cwd, '.git', 'swarm-worktrees')

/**
 * A worktree on its own branch, so each agent edits a separate checkout and its
 * changes stay reviewable. Worktrees live under .git, out of the project tree.
 * Passing `existing` reuses a worktree this function made earlier, if it is still there.
 */
export async function createWorktree(cwd: string, name: string, existing?: string): Promise<{ path: string; branch: string }> {
  if (!isAbsolute(cwd) || !existsSync(cwd) || !(await isGitRepo(cwd))) throw new Error('Separate branches need the project to be a git repository.')
  const root = worktreesOf(cwd)
  if (existing && isAbsolute(existing) && !relative(root, existing).startsWith('..') && existsSync(existing)) {
    const { stdout } = await exec('git', ['-C', existing, 'rev-parse', '--abbrev-ref', 'HEAD'])
    return { path: existing, branch: stdout.trim() }
  }
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'agent'
  const suffix = Date.now().toString(36)
  const branch = `swarm/${safe}-${suffix}`
  await mkdir(root, { recursive: true })
  const path = join(root, `${safe}-${suffix}`)
  await exec('git', ['-C', cwd, 'worktree', 'add', '-b', branch, path, 'HEAD'])
  return { path, branch }
}

export async function removeWorktree(cwd: string, worktreePath: string): Promise<void> {
  try {
    await exec('git', ['-C', cwd, 'worktree', 'remove', '--force', worktreePath])
  } catch {
    await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** The checked-out branch and how many files differ from it, or null when the folder is not a repository. */
export async function repoStatus(cwd: string): Promise<{ branch: string; changed: number } | null> {
  if (!isAbsolute(cwd)) return null
  try {
    const { stdout } = await exec('git', ['-C', cwd, 'status', '--porcelain', '--branch'], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 })
    const [head = '', ...files] = stdout.split('\n').filter(Boolean)
    return { branch: head.replace(/^## (?:No commits yet on )?/, '').split('...')[0], changed: files.length }
  } catch {
    return null
  }
}
