import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorktree, repoStatus } from '../src/main/git-worktree'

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
      if (!first) throw new Error('Expected a worktree for the fixture repository')
      expect(first.branch).toMatch(/^swarm\/agent-1-/)
      expect(existsSync(join(first.path, 'README.md'))).toBe(true)
      expect(first.path.startsWith(join(dir, '.git', 'swarm-worktrees'))).toBe(true)
      const again = await createWorktree(dir, 'agent-1', first.path)
      expect(again).toEqual(first)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('allows a plain project folder to launch without a worktree', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-plain-'))
    try { await expect(createWorktree(dir, 'agent-1')).resolves.toBeNull() }
    finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('keeps a worktree error visible when a repository has no commit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-unborn-'))
    try {
      execFileSync('git', ['-C', dir, 'init', '-q'])
      await expect(createWorktree(dir, 'agent-1')).rejects.toThrow(/worktree add/)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('never reuses a path outside its own worktree folder', async () => {
    const dir = repo()
    try {
      const made = await createWorktree(dir, 'agent-2', '/tmp')
      expect(made?.path).toMatch(/swarm-worktrees/)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})

describe('project status for the sidebar', () => {
  it('reports the branch and how many files changed', async () => {
    const dir = repo()
    try {
      execFileSync('git', ['-C', dir, 'checkout', '-qb', 'feature/moon'])
      expect(await repoStatus(dir)).toEqual({ branch: 'feature/moon', changed: 0 })
      writeFileSync(join(dir, 'README.md'), 'changed'); writeFileSync(join(dir, 'new.txt'), 'new')
      expect(await repoStatus(dir)).toEqual({ branch: 'feature/moon', changed: 2 })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('is null outside a repository', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swarm-plain-'))
    try { expect(await repoStatus(dir)).toBeNull() } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
