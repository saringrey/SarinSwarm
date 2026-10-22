import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorktree } from '../src/main/git-worktree'

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'swarm-tree-'))
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' })
  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test')
  writeFileSync(join(dir, 'README.md'), 'hello'); git('add', '.'); git('commit', '-qm', 'init')
  return dir
}

describe('a separate branch per agent', () => {
  it('creates a worktree on its own swarm/ branch, then reuses it', async () => {
    const dir = repo()
    try {
      const first = await createWorktree(dir, 'agent-1')
      expect(first.branch).toMatch(/^swarm\/agent-1-/)
      expect(existsSync(join(first.path, 'README.md'))).toBe(true)
      expect(first.path.startsWith(join(dir, '.git', 'swarm-worktrees'))).toBe(true)
      const again = await createWorktree(dir, 'agent-1', first.path)
      expect(again).toEqual(first)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('refuses a folder that is not a git repository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-plain-'))
    try { await expect(createWorktree(dir, 'agent-1')).rejects.toThrow(/git repository/) }
    finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('never reuses a path outside its own worktree folder', async () => {
    const dir = repo()
    try {
      const made = await createWorktree(dir, 'agent-2', '/tmp')
      expect(made.path).not.toBe('/tmp')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
