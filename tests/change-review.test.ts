import { afterEach, describe, expect, test } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { ChangeReview } from '../src/main/change-review'
import type { SwarmRun } from '../src/shared/bridge'

const exec = promisify(execFile), directories: string[] = []
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
async function fixture(): Promise<{ root: string; project: string; review: ChangeReview }> {
  const root = await mkdtemp(join(tmpdir(), 'swarm-review-test-')); directories.push(root)
  const project = join(root, 'project'); await mkdir(project)
  await exec('git', ['-C', root, 'init'])
  await exec('git', ['-C', root, 'config', 'user.name', 'Review Test'])
  await exec('git', ['-C', root, 'config', 'user.email', 'review@example.invalid'])
  await writeFile(join(project, 'owned.txt'), 'original\n')
  await writeFile(join(root, 'outside.txt'), 'outside\n')
  await exec('git', ['-C', root, 'add', '--', 'project/owned.txt', 'outside.txt'])
  await exec('git', ['-C', root, 'commit', '-m', 'fixture'])
  return { root, project, review: new ChangeReview(join(root, 'reviews')) }
}
const run = (): SwarmRun => ({ id: 'run-1', prompt: 'repair file', startedAt: 1, status: 'completed', summary: '', targets: [], tasks: [{ id: 'task-1', title: 'Repair', targetId: 'agent-1', role: 'builder', prompt: 'repair', dependsOn: [], resources: ['owned.txt', 'new.txt'], status: 'completed', attempts: 1, output: '', result: { outcome: 'completed', files: ['owned.txt', 'new.txt'], tests: ['npm test passed'], evidence: ['Observed repaired output'], limitations: [], remainingWork: [] } }] })

describe('project-scoped change review', () => {
  test('shows actual diffs, reported test evidence, and scoped selective staging without commits', async () => {
    const { root, project, review } = await fixture(), reportRun = run()
    await review.begin(project, reportRun.id)
    await writeFile(join(project, 'owned.txt'), 'changed\n')
    await writeFile(join(root, 'outside.txt'), 'unrelated outside edit\n')
    const report = await review.capture(project, reportRun)
    expect(report.files.map(file => file.path)).toEqual(['owned.txt'])
    expect(report.files[0].diff).toContain('-original\n+changed')
    expect(report.tasks[0].tests).toEqual(['npm test passed'])
    await review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt'], revision: report.revision, action: 'accept' }, reportRun)
    expect((await exec('git', ['-C', root, 'diff', '--cached', '--name-only'])).stdout.trim()).toBe('project/owned.txt')
    expect((await exec('git', ['-C', root, 'log', '--oneline'])).stdout.trim().split('\n')).toHaveLength(1)
    expect(await readFile(join(root, 'outside.txt'), 'utf8')).toBe('unrelated outside edit\n')
  })
  test('rolls back only selected owned files, preserving preexisting edits and unrelated paths', async () => {
    const { project, review } = await fixture(), reportRun = run()
    await writeFile(join(project, 'owned.txt'), 'user edit before run\n')
    await review.begin(project, reportRun.id)
    await writeFile(join(project, 'owned.txt'), 'agent edit\n')
    await writeFile(join(project, 'new.txt'), 'new agent file\n')
    await writeFile(join(project, 'unrelated.txt'), 'unrelated\n')
    const report = await review.capture(project, reportRun)
    await review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt', 'new.txt'], revision: report.revision, action: 'rollback' }, reportRun)
    expect(await readFile(join(project, 'owned.txt'), 'utf8')).toBe('user edit before run\n')
    await expect(readFile(join(project, 'new.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(join(project, 'unrelated.txt'), 'utf8')).toBe('unrelated\n')
  })
  test('rollback restores the pre-run index as well as working contents after staging', async () => {
    const { project, review } = await fixture(), reportRun = run()
    await writeFile(join(project, 'owned.txt'), 'previous staged user edit\n')
    await exec('git', ['-C', project, 'add', '--', 'owned.txt'])
    await writeFile(join(project, 'owned.txt'), 'previous unstaged user edit\n')
    await review.begin(project, reportRun.id)
    await writeFile(join(project, 'owned.txt'), 'agent edit\n')
    const changed = await review.capture(project, reportRun)
    const staged = await review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt'], revision: changed.revision, action: 'accept' }, reportRun)
    await review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt'], revision: staged.revision, action: 'rollback' }, reportRun)
    expect(await readFile(join(project, 'owned.txt'), 'utf8')).toBe('previous unstaged user edit\n')
    expect((await exec('git', ['-C', project, 'show', ':project/owned.txt'])).stdout).toBe('previous staged user edit\n')
    expect((await exec('git', ['-C', project, 'diff', '--cached', '--name-only'])).stdout.trim()).toBe('project/owned.txt')
    const log = await readFile(join(project, '..', 'reviews', 'actions.jsonl'), 'utf8')
    expect(log.trim().split('\n').map(line => JSON.parse(line).phase)).toEqual(['requested', 'completed', 'requested', 'completed'])
  })
  test('rejects stale review revisions, index changes, active runs, and overlapping ownership', async () => {
    const { project, review } = await fixture(), reportRun = run()
    await review.begin(project, reportRun.id); await writeFile(join(project, 'owned.txt'), 'agent\n')
    const report = await review.capture(project, reportRun)
    await writeFile(join(project, 'owned.txt'), 'later user edit\n')
    await expect(review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt'], revision: report.revision, action: 'rollback' }, reportRun)).rejects.toThrow('Files changed')
    expect(await readFile(join(project, 'owned.txt'), 'utf8')).toBe('later user edit\n')
    const current = await review.capture(project, reportRun)
    await exec('git', ['-C', project, 'add', '--', 'owned.txt'])
    await expect(review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt'], revision: current.revision, action: 'rollback' }, reportRun)).rejects.toThrow('Files changed')
    reportRun.tasks.push({ ...reportRun.tasks[0], id: 'task-2' })
    expect((await review.capture(project, reportRun)).files[0]).toMatchObject({ overlap: true, canRollback: false })
    reportRun.status = 'running'
    expect((await review.capture(project, reportRun)).files[0].canRollback).toBe(false)
  })
  test('refuses symlinks and path traversal and never invents a missing baseline', async () => {
    const { root, project, review } = await fixture(), reportRun = run()
    const missing = await review.capture(project, reportRun)
    expect(missing.baselineAt).toBeNull(); expect(missing.files.every(file => !file.canRollback)).toBe(true)
    await symlink(join(root, 'outside.txt'), join(project, 'link.txt'))
    await expect(review.begin(project, reportRun.id)).rejects.toThrow('symbolic links')
    await rm(join(project, 'link.txt'))
    await expect(review.begin(project, '../escape')).rejects.toThrow('Invalid run identifier')
    await review.begin(project, reportRun.id)
    await expect(review.begin(project, reportRun.id)).rejects.toMatchObject({ code: 'EEXIST' })
  })
  test('restores a deleted owned file even when its containing folder was removed', async () => {
    const { project, review } = await fixture(), reportRun = run()
    await mkdir(join(project, 'nested'))
    await writeFile(join(project, 'nested', 'file.txt'), 'preserved\n')
    reportRun.tasks[0].resources = ['nested']; reportRun.tasks[0].result!.files = ['nested/file.txt']
    await review.begin(project, reportRun.id)
    await rm(join(project, 'nested'), { recursive: true })
    const report = await review.capture(project, reportRun)
    await review.apply({ cwd: project, runId: reportRun.id, paths: ['nested/file.txt'], revision: report.revision, action: 'rollback' }, reportRun)
    expect(await readFile(join(project, 'nested', 'file.txt'), 'utf8')).toBe('preserved\n')
  })
  test('reports a nonfatal missing baseline for non-Git projects and refuses mutations', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'swarm-nongit-')); directories.push(directory)
    const project = join(directory, 'project'); await mkdir(project)
    const review = new ChangeReview(join(directory, 'reviews')), reportRun = run()
    await expect(review.begin(project, reportRun.id)).rejects.toThrow()
    await review.noteBaselineFailure(project, reportRun.id, new Error('The selected project is not a Git repository.'))
    const report = await review.capture(project, reportRun)
    expect(report.baselineAt).toBeNull(); expect(report.limitations[0]).toContain('not a Git repository')
    expect(report.tasks[0].tests).toEqual(['npm test passed'])
    await expect(review.apply({ cwd: project, runId: reportRun.id, paths: ['owned.txt'], revision: report.revision, action: 'accept' }, reportRun)).rejects.toThrow('safe pre-run baseline')
  })
})
