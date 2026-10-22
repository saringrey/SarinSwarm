import { execFile } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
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

export async function createWorktree(cwd: string, name: string): Promise<string> {
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'agent'
  const worktreesDir = join(cwd, '.git', 'swarm-worktrees')
  await mkdir(worktreesDir, { recursive: true })
  const path = join(worktreesDir, safe + '-' + Date.now().toString(36))
  await exec('git', ['-C', cwd, 'worktree', 'add', '--detach', path, 'HEAD'])
  return path
}

export async function removeWorktree(cwd: string, worktreePath: string): Promise<void> {
  try {
    await exec('git', ['-C', cwd, 'worktree', 'remove', '--force', worktreePath])
  } catch {
    await rm(worktreePath, { recursive: true, force: true }).catch(() => undefined)
  }
}
