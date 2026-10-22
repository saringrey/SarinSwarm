import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFile, chmod, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import type { SwarmRun } from '../shared/bridge'

const execute = promisify(execFile)
const MAX_CONTENT = 2 * 1024 * 1024, MAX_TOTAL = 32 * 1024 * 1024
interface FileState { hash: string; mode: number; content?: string }
interface Baseline { runId: string; cwd: string; createdAt: number; files: Record<string, FileState>; index: string }
export interface ReviewFile { path: string; status: 'added' | 'modified' | 'deleted'; revision: string; diff: string; taskIds: string[]; overlap: boolean; canRollback: boolean; limitation?: string }
export interface ChangeReviewReport { runId: string; cwd: string; baselineAt: number | null; revision: string; files: ReviewFile[]; tasks: { id: string; title: string; targetId: string; tests: string[]; evidence: string[]; limitations: string[] }[]; limitations: string[] }
export interface ReviewAction { runId: string; cwd: string; revision: string; paths: string[]; action: 'accept' | 'rollback' }

const digest = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')
async function indexState(cwd: string): Promise<string> { return (await execute('git', ['-C', cwd, 'ls-files', '--stage', '-z', '--', '.'], { timeout: 10000, maxBuffer: 2 * 1024 * 1024 })).stdout }
function indexEntries(index: string, path: string): string[] { return index.split('\0').filter(entry => entry.slice(entry.indexOf('\t')+1) === path) }
function runKey(id: string): string {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) throw new Error('Invalid run identifier.')
  return id
}
function safePath(cwd: string, path: string): string {
  if (!path || isAbsolute(path) || path.includes('\0') || path.split(/[\\/]/).some(part => part === '..' || part === '.git')) throw new Error('Review paths must stay inside the project.')
  const absolute = join(cwd, path)
  if (relative(cwd, absolute).startsWith('..'+sep)) throw new Error('Review path is outside the project.')
  return absolute
}
async function state(cwd: string, path: string): Promise<FileState | undefined> {
  const absolute = safePath(cwd, path)
  try {
    const info = await lstat(absolute), resolved = await realpath(absolute)
    if (!info.isFile() || relative(cwd, resolved).startsWith('..'+sep) || info.isSymbolicLink()) throw new Error(`Review refuses symbolic links and non-files: ${path}`)
    if (info.size > MAX_CONTENT) return { hash: digest(`oversized:${info.size}:${info.mtimeMs}`), mode: info.mode & 0o777 }
    const content = await readFile(absolute)
    return { hash: digest(content), mode: info.mode & 0o777, content: content.toString('base64') }
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error }
}
async function inventory(cwd: string): Promise<Record<string, FileState>> {
  // Explicit pathspec matters when a project is nested in a much larger repository.
  const { stdout } = await execute('git', ['-C', cwd, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], { timeout: 10000, maxBuffer: 2 * 1024 * 1024 })
  const paths = [...new Set(stdout.split('\0').filter(Boolean))].sort()
  if (paths.length > 5000) throw new Error('Review is limited to 5,000 project files; narrow the project folder.')
  const files: Record<string, FileState> = Object.create(null)
  let bytes = 0
  for (const path of paths) {
    const file = await state(cwd, path)
    if (!file) continue
    bytes += file.content?.length ?? 0
    if (bytes > MAX_TOTAL) throw new Error('Review baseline exceeds 32 MB; narrow the project folder or ignore generated files.')
    files[path] = file
  }
  return files
}
async function fileDiff(path: string, before?: FileState, after?: FileState): Promise<string> {
  if ((before && before.content === undefined) || (after && after.content === undefined)) return 'File exceeds the 2 MB review limit.'
  const modeChange = before && after && before.mode !== after.mode ? `File mode: ${before.mode.toString(8)} → ${after.mode.toString(8)}\n` : ''
  const temp = await mkdtemp(join(tmpdir(), 'swarm-review-'))
  try {
    const old = join(temp, 'before'), next = join(temp, 'after')
    await writeFile(old, before ? Buffer.from(before.content!, 'base64') : Buffer.alloc(0), { mode: 0o600 })
    await writeFile(next, after ? Buffer.from(after.content!, 'base64') : Buffer.alloc(0), { mode: 0o600 })
    let output = ''
    try { output = (await execute('git', ['diff', '--no-index', '--no-ext-diff', '--', old, next], { timeout: 5000, maxBuffer: MAX_CONTENT })).stdout }
    catch (error) { const failure = error as { code?: number | string; stdout?: string }; if (failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return modeChange+'Diff exceeds the 2 MB preview limit.'; if (failure.code !== 1 || typeof failure.stdout !== 'string') throw error; output = failure.stdout }
    return modeChange+output.replaceAll(old, `a/${path}`).replaceAll(next, `b/${path}`)
  } finally { await rm(temp, { recursive: true, force: true }) }
}

async function stageReviewed(report: ChangeReviewReport, selected: ReviewFile[], baseline: Baseline): Promise<void> {
  const gitRoot = (await execute('git', ['-C', report.cwd, 'rev-parse', '--show-toplevel'], { timeout: 10000 })).stdout.trim()
  const rawIndexPath = (await execute('git', ['-C', gitRoot, 'rev-parse', '--git-path', 'index'], { timeout: 10000 })).stdout.trim()
  const indexPath = isAbsolute(rawIndexPath) ? rawIndexPath : join(gitRoot, rawIndexPath)
  const temporary = await mkdtemp(join(tmpdir(), 'swarm-stage-'))
  try {
    const updates: { path: string; mode?: string; hash?: string }[] = []
    for (const file of selected) {
      const current = await state(report.cwd, file.path), before = Object.hasOwn(baseline.files, file.path) ? baseline.files[file.path] : undefined
      if (digest(JSON.stringify([before?.hash, before?.mode, current?.hash, current?.mode])) !== file.revision) throw new Error('A selected file changed after review capture. Refresh before staging.')
      if (current && current.content === undefined) throw new Error('A selected file exceeds the 2 MB guarded staging limit.')
      const path = relative(gitRoot, safePath(report.cwd, file.path)).split(sep).join('/')
      if (!current) { updates.push({ path }); continue }
      const frozen = join(temporary, 'content')
      await writeFile(frozen, Buffer.from(current.content!, 'base64'), { mode: 0o600 })
      const hash = (await execute('git', ['-C', gitRoot, 'hash-object', '-w', '--no-filters', '--', frozen], { timeout: 10000 })).stdout.trim()
      updates.push({ path, hash, mode: current.mode & 0o111 ? '100755' : '100644' })
    }
    const lockPath = indexPath+'.lock', lock = await open(lockPath, 'wx', 0o600)
    let promoted = false
    try {
      const index = await indexState(report.cwd)
      if (digest(JSON.stringify([index, report.files.map(file => [file.path, file.revision])])) !== report.revision) throw new Error('The Git index changed after review. Refresh before staging.')
      const readIndex = async (): Promise<Buffer | undefined> => { try { return await readFile(indexPath) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error } }
      const original = await readIndex(), prepared = join(temporary, 'index')
      if (original) await writeFile(prepared, original, { mode: 0o600 })
      const env = { ...process.env, GIT_INDEX_FILE: prepared }
      for (const update of updates) {
        // cacheinfo consumes a literal filename; wildcard pathspecs are never evaluated.
        if (update.hash) await execute('git', ['-C', gitRoot, '--literal-pathspecs', 'update-index', '--add', '--cacheinfo', update.mode!, update.hash, update.path], { env, timeout: 10000 })
        else await execute('git', ['-C', gitRoot, '--literal-pathspecs', 'update-index', '--force-remove', '--', update.path], { env, timeout: 10000 })
      }
      const current = await readIndex()
      if (original ? !current || !original.equals(current) : current !== undefined) throw new Error('The Git index changed during staging. No reviewed entries were promoted.')
      await lock.writeFile(await readFile(prepared)); await lock.sync(); await lock.close()
      await rename(lockPath, indexPath); promoted = true
    } finally { await lock.close().catch(() => undefined); if (!promoted) await rm(lockPath, { force: true }) }
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

export class ChangeReview {
  private queue: Promise<unknown> = Promise.resolve()
  constructor(private directory: string) {}
  private baselinePath(id: string): string { return join(this.directory, runKey(id)+'.json') }
  async noteBaselineFailure(cwd: string, runId: string, error: unknown): Promise<void> {
    const root = await realpath(cwd), reason = error instanceof Error ? error.message : String(error)
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    await writeFile(join(this.directory, runKey(runId)+'.failure.json'), JSON.stringify({ cwd: root, reason: reason.slice(0, 1600) }), { mode: 0o600 })
  }
  async begin(cwd: string, runId: string): Promise<void> {
    const root = await realpath(cwd), files = await inventory(root)
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    const index = await indexState(root)
    await writeFile(this.baselinePath(runId), JSON.stringify({ runId, cwd: root, createdAt: Date.now(), files, index } satisfies Baseline), { mode: 0o600, flag: 'wx' })
  }
  private async baseline(cwd: string, runId: string): Promise<Baseline | null> {
    try {
      const raw = await readFile(this.baselinePath(runId), 'utf8')
      if (raw.length > MAX_TOTAL * 2) throw new Error('Review baseline is too large.')
      const baseline = JSON.parse(raw) as Baseline
      if (baseline.runId !== runId || baseline.cwd !== cwd || !baseline.files || typeof baseline.files !== 'object' || typeof baseline.index !== 'string') throw new Error('The review baseline is unavailable for this project. Start a new run to capture one.')
      return baseline
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
  }
  async capture(cwd: string, run: SwarmRun): Promise<ChangeReviewReport> {
    const root = await realpath(cwd)
    const tasks = run.tasks.map(task => ({ id: task.id, title: task.title, targetId: task.targetId, tests: task.result?.tests ?? [], evidence: task.result?.evidence ?? [], limitations: task.result?.limitations ?? [] }))
    const unavailable = (reason: string): ChangeReviewReport => ({ runId: run.id, cwd: root, baselineAt: null, revision: digest(reason), files: [], tasks, limitations: [reason, 'Task evidence remains available. Staging and rollback are disabled without a safe pre-run baseline.'] })
    let baseline: Baseline | null, current: Record<string, FileState>, index: string
    try {
      baseline = await this.baseline(root, run.id)
      if (!baseline) {
        let reason = 'No pre-run baseline was saved for this run.'
        try { const failure = JSON.parse(await readFile(join(this.directory, runKey(run.id)+'.failure.json'), 'utf8')); if (failure.cwd === root && typeof failure.reason === 'string') reason = 'Change review unavailable: '+failure.reason.slice(0, 1600) } catch { }
        return unavailable(reason)
      }
      current = await inventory(root); index = await indexState(root)
    } catch (error) { return unavailable('Change review unavailable: '+(error instanceof Error ? error.message : String(error)).slice(0, 1600)) }
    const initial = baseline.files
    const terminal = ['completed', 'failed', 'cancelled'].includes(run.status)
    const files: ReviewFile[] = []
    const reported = (path: string): string[] => run.tasks.filter(task => task.result?.files.some(file => {
      const normalized = isAbsolute(file) ? relative(root, file) : file.replace(/^\.\//, '')
      return normalized === path
    })).map(task => task.id)
    for (const path of [...new Set([...Object.keys(initial), ...Object.keys(current)])].sort()) {
      const before = Object.hasOwn(initial, path) ? initial[path] : undefined, after = current[path]
      if (baseline && before?.hash === after?.hash && before?.mode === after?.mode) continue
      const taskIds = reported(path)
      const owners = run.tasks.filter(task => !['reviewer', 'scout', 'planner'].includes(task.role) && (!task.resources?.length || task.resources.some(scope => {
        const owned = isAbsolute(scope) ? relative(root, scope) : scope.replace(/^\.\//, '').replace(/\/$/, '')
        return owned === '.' || owned === path || path.startsWith(owned+'/')
      }))).map(task => task.id)
      const overlap = taskIds.length > 1 || owners.length > 1
      const limitation = !baseline ? 'No pre-run baseline: attribution and rollback are unavailable.' : !terminal ? 'Stop the run before rolling back files.' : overlap ? 'Multiple tasks claim this file; review their overlapping edits together.' : taskIds.length !== 1 || owners.length !== 1 || owners[0] !== taskIds[0] ? 'No unique task both owns and reports this file; rollback is disabled.' : indexEntries(baseline.index, path).some(entry => !/^\d+ [a-f0-9]+ 0\t/.test(entry)) ? 'This file had unresolved index conflicts before the run.' : (before && before.content === undefined) || (after && after.content === undefined) ? 'File exceeds the rollback size limit.' : undefined
      files.push({ path, status: !before ? 'added' : !after ? 'deleted' : 'modified', revision: digest(JSON.stringify([before?.hash, before?.mode, after?.hash, after?.mode])), diff: baseline ? await fileDiff(path, before, after) : 'Start a new run to capture a baseline before making changes.', taskIds, overlap, canRollback: !limitation, ...(limitation ? { limitation } : {}) })
    }
    return { runId: run.id, cwd: root, baselineAt: baseline.createdAt, revision: digest(JSON.stringify([index, files.map(file => [file.path, file.revision])])), files, tasks, limitations: ['Task attribution and test evidence come from agent reports; they are not independent verification.', 'Staging stores the reviewed bytes as-is; repository clean filters are not run.', 'Rollback restores selected whole files to their pre-run contents; inspect shared-file edits first. Changes made after this review are rejected.'] }
  }
  async apply(request: ReviewAction, run: SwarmRun): Promise<ChangeReviewReport> {
    const operation = this.queue.then(async () => {
      if (request.runId !== run.id || !['accept', 'rollback'].includes(request.action) || !Array.isArray(request.paths) || !request.paths.length || request.paths.length > 500) throw new Error('Choose files from the current review.')
      const report = await this.capture(request.cwd, run)
      if (request.revision !== report.revision) throw new Error('Files changed since this review. Refresh before continuing.')
      if (report.baselineAt === null) throw new Error('Staging and rollback require a safe pre-run baseline.')
      const selected = [...new Set(request.paths)].map(path => { const file = report.files.find(file => file.path === path); if (!file) throw new Error('A selected file is no longer in this review.'); return file })
      const baseline = await this.baseline(report.cwd, run.id)
      if (!['completed', 'failed', 'cancelled'].includes(run.status)) throw new Error('Stop the run before staging or rolling back changes.')
      await mkdir(this.directory, { recursive: true, mode: 0o700 })
      await appendFile(join(this.directory, 'actions.jsonl'), JSON.stringify({ at: Date.now(), phase: 'requested', runId: run.id, cwd: report.cwd, action: request.action, paths: selected.map(file => file.path), revision: request.revision })+'\n', { mode: 0o600 })
      if (request.action === 'accept') {
        if (!baseline) throw new Error('Staging requires a pre-run baseline.')
        await stageReviewed(report, selected, baseline)
      }
      if (request.action === 'rollback') {
        if (!baseline || selected.some(file => !file.canRollback)) throw new Error('One or more files cannot safely be rolled back.')
        const gitRoot = (await execute('git', ['-C', report.cwd, 'rev-parse', '--show-toplevel'], { timeout: 10000 })).stdout.trim()
        for (const file of selected) {
          const destination = safePath(report.cwd, file.path), before = Object.hasOwn(baseline.files, file.path) ? baseline.files[file.path] : undefined
          // Recheck each path immediately before mutation and refuse symlink parents.
          let ancestor = dirname(destination)
          while (true) {
            try { const resolved = await realpath(ancestor); if (resolved !== report.cwd && !resolved.startsWith(report.cwd+sep)) throw new Error('Review refuses a parent outside the project.'); break }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || ancestor === report.cwd) throw error; ancestor = dirname(ancestor) }
          }
          if (before) await mkdir(dirname(destination), { recursive: true })
          const parent = await realpath(dirname(destination))
          if (parent !== report.cwd && !parent.startsWith(report.cwd+sep)) throw new Error('Review refuses a parent outside the project.')
          const current = await state(report.cwd, file.path)
          const guard = digest(JSON.stringify([before?.hash, before?.mode, current?.hash, current?.mode]))
          if (guard !== file.revision) throw new Error('A selected file changed during rollback. Refresh the review.')
          if (!before) await rm(destination)
          else {
            const temporary = join(parent, `.swarm-restore-${randomUUID()}`)
            try { await writeFile(temporary, Buffer.from(before.content!, 'base64'), { mode: before.mode, flag: 'wx' }); await chmod(temporary, before.mode); await rename(temporary, destination) }
            finally { await rm(temporary, { force: true }) }
          }
          const entry = indexEntries(baseline.index, file.path)[0]
          const repositoryPath = relative(gitRoot, destination).split(sep).join('/')
          if (entry) {
            const [mode, hash] = entry.slice(0, entry.indexOf('\t')).split(' ')
            await execute('git', ['-C', gitRoot, 'update-index', '--add', '--cacheinfo', mode, hash, repositoryPath], { timeout: 10000 })
          } else await execute('git', ['-C', gitRoot, '--literal-pathspecs', 'update-index', '--force-remove', '--', repositoryPath], { timeout: 10000 })
        }
      }
      await mkdir(this.directory, { recursive: true, mode: 0o700 })
      await appendFile(join(this.directory, 'actions.jsonl'), JSON.stringify({ at: Date.now(), phase: 'completed', runId: run.id, cwd: report.cwd, action: request.action, paths: selected.map(file => file.path), revision: request.revision })+'\n', { mode: 0o600 })
      return this.capture(report.cwd, run)
    })
    this.queue = operation.catch(() => undefined)
    return operation
  }
}
